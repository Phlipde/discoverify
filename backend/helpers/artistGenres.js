/* eslint-disable no-restricted-syntax, no-await-in-loop */
// Artist genres. Spotify stopped sending `genres` on artists, so they come from
// MusicBrainz now: no key, free, one request per second. One artist search
// gives the tags and the home country. Answers are cached per artist in
// artist_cache (90 days when found, 14 days when MusicBrainz does not know the
// artist), and every run only looks up a limited number of new artists, so a
// big candidate list is covered over a few days instead of in one slow run.
// Songs of artists without data are NOT held back: they pass genre filters,
// and the Filters page says how many artists have no data.
const fetch = require('node-fetch');
const logger = require('./logger');

const UA = 'Discoverify (self-hosted; github.com/Phlipde/discoverify)';
const DAY_MS = 24 * 60 * 60 * 1000;
const FOUND_DAYS = 90;
const UNKNOWN_DAYS = 14;
const MB_DELAY_MS = Number(process.env.MB_DELAY_MS || 1100);
const MAX_PER_RUN = () => Math.max(0, Number(process.env.GENRE_LOOKUPS_PER_RUN || 150));
const MAX_TAGS = 12;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastMb = 0;
let pausedUntil = 0;

/** One shared pace for every MusicBrainz request of this app. */
async function mbThrottle() {
  const wait = lastMb + MB_DELAY_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastMb = Date.now();
}

const norm = (s) =>
  String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');

function tagNames(list) {
  return (Array.isArray(list) ? list : [])
    .filter((t) => t && t.name && Number(t.count) !== 0)
    .sort((a, b) => (Number(b.count) || 0) - (Number(a.count) || 0));
}

/** Tag names of one MusicBrainz artist object, most voted first, lowercased. */
function genresOf(artist) {
  const names = [...tagNames(artist.genres), ...tagNames(artist.tags)].map((t) =>
    String(t.name).toLowerCase().trim()
  );
  return [...new Set(names)].slice(0, MAX_TAGS);
}

/** The search hit that is the wanted artist, or null (name must match). */
function pickArtist(list, name) {
  const wanted = norm(name);
  const weight = (a) => tagNames(a.tags).reduce((n, t) => n + (Number(t.count) || 0), 0);
  return (
    (list || [])
      .filter((a) => Number(a.score) >= 90 && norm(a.name) === wanted)
      .sort((a, b) => Number(b.score) - Number(a.score) || weight(b) - weight(a))[0] || null
  );
}

async function mbGet(url) {
  await mbThrottle();
  const res = await fetch(url, { headers: { 'User-Agent': UA }, timeout: 15000 });
  if (res.status === 429 || res.status === 503) {
    pausedUntil = Date.now() + 10 * 60 * 1000;
    return { failed: true };
  }
  if (!res.ok) return { failed: true };
  return { body: await res.json() };
}

/**
 * @returns {Promise<{failed:true}|{matched:boolean, genres:string[], country:string|null}>}
 */
async function fetchArtistGenres(name) {
  try {
    const q = new URLSearchParams({ query: `artist:"${String(name).replace(/"/g, '')}"`, fmt: 'json', limit: '5' });
    const r = await mbGet(`https://musicbrainz.org/ws/2/artist/?${q}`);
    if (r.failed) return { failed: true };
    const hit = pickArtist(r.body.artists, name);
    if (!hit) return { matched: false, genres: [], country: null };
    let genres = genresOf(hit);
    // search answers without any tag field: ask for the artist itself
    if (hit.tags === undefined && hit.genres === undefined && hit.id) {
      const full = await mbGet(`https://musicbrainz.org/ws/2/artist/${hit.id}?inc=genres+tags&fmt=json`);
      if (full.failed) return { failed: true };
      genres = genresOf(full.body);
    }
    return { matched: true, genres, country: hit.country || null };
  } catch (err) {
    logger.warn({ event: 'artist_genres_failed', err: err.message }, 'MusicBrainz genre lookup failed');
    return { failed: true };
  }
}

function ageDays(date) {
  return date ? (Date.now() - new Date(date).getTime()) / DAY_MS : Infinity;
}

/** True when the cached facts of this artist need a new lookup. */
function needsLookup(doc) {
  if (!doc.genresFetchedAt) return true;
  if (doc.genresMatched === false) return ageDays(doc.genresFetchedAt) > UNKNOWN_DAYS;
  // genres from the time Spotify still sent them stay valid until they expire
  return ageDays(doc.genresFetchedAt) > FOUND_DAYS;
}

/**
 * Fills doc.genres for the artists that need it, up to the per-run limit.
 * @param {Map<string,object>} artists id -> {id, name}
 * @param {(artist) => Promise<object>} getDoc returns the cache document
 * @param {Set<object>} dirty documents to save afterwards
 * @returns {Promise<{total:number, looked:number, pending:number, paused:boolean}>}
 */
async function ensureGenres(artists, getDoc, dirty, limit = MAX_PER_RUN()) {
  let looked = 0;
  let pending = 0;
  for (const artist of artists.values()) {
    const doc = await getDoc(artist);
    if (!needsLookup(doc)) continue;
    if (looked >= limit || Date.now() < pausedUntil || !artist.name) {
      pending += 1;
      continue;
    }
    looked += 1;
    const r = await fetchArtistGenres(artist.name);
    if (r.failed) {
      pending += 1;
      continue;
    }
    doc.genres = r.genres;
    doc.genresMatched = r.matched;
    doc.genreSource = 'musicbrainz';
    doc.genresFetchedAt = new Date();
    if (r.matched) {
      // the same answer also tells the home country (used by language + regions)
      doc.country = r.country;
      doc.countryCheckedAt = new Date();
    }
    dirty.add(doc);
  }
  return { total: artists.size, looked, pending, paused: Date.now() < pausedUntil };
}

/** Numbers for the Filters page: how many known artists have genre data. */
function summarizeCache(docs) {
  const s = { artists: docs.length, withGenres: 0, noTags: 0, notFound: 0, unchecked: 0 };
  for (const d of docs) {
    if (!d.genresFetchedAt) s.unchecked += 1;
    else if (d.genresMatched === false) s.notFound += 1;
    else if ((d.genres || []).length) s.withGenres += 1;
    else s.noTags += 1;
  }
  return { ...s, source: 'MusicBrainz' };
}

module.exports = {
  ensureGenres,
  fetchArtistGenres,
  genresOf,
  mbThrottle,
  needsLookup,
  pickArtist,
  summarizeCache,
  UA,
};
