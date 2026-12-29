/* eslint-disable no-restricted-syntax, no-await-in-loop */
// "Does this song fit what I actually listen to?" Blocking single countries or
// languages does not scale, so this works the other way round: the profile of
// the user's own top, saved and recently played artists (home countries and
// genre tags from MusicBrainz, see artistGenres.js) says what is normal, and
// candidates far outside it are left out. Songs whose artist has no data are
// never dropped. A small share of far-out songs still passes on purpose
// ("surprise"), chosen by a hash of song and day so previews match real runs.
const crypto = require('node:crypto');
const TasteProfile = require('../models/tasteProfileSchema');
const { ensureGenres } = require('./artistGenres');

const THRESHOLDS = { loose: 0.1, normal: 0.3, strict: 0.55 };
const REF_COUNTRY = 0.06; // a country that is >= 6% of your listening counts as fully "yours"
const REF_TAG = 0.04; // a tag on >= 4% of your artists likewise
const MIN_PROFILE = 8; // artists with data needed before the profile is trusted
const MIN_KEEP = 40; // never leave fewer candidates than this (best-fitting outsiders come back)
const PROFILE_TTL_MS = 24 * 3600 * 1000;
const PROFILE_LOOKUPS = 60;
const MAX_PROFILE_ARTISTS = 250;
const NOISE_TAGS = new Set(['seen live', 'favorites', 'favourite', 'favorite', 'favourites', 'under 2000 listeners']);

const DEFAULTS = {
  enabled: true,
  strictness: 'normal',
  surprise: 10,
  extraCountries: [],
  removedCountries: [],
  extraGenres: [],
  removedGenres: [],
};

const codes = (l) => [...new Set((Array.isArray(l) ? l : String(l || '').split(/[\s,;]+/)).map((c) => String(c).trim().toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c)))];
const words = (l) => [...new Set((Array.isArray(l) ? l : []).map((g) => String(g).trim().toLowerCase()).filter(Boolean))].slice(0, 40);

function sanitize(input, current = {}) {
  const s = { ...DEFAULTS, ...current, ...(input || {}) };
  return {
    enabled: s.enabled !== false,
    strictness: THRESHOLDS[s.strictness] ? s.strictness : 'normal',
    surprise: Number.isFinite(Number(s.surprise)) ? Math.max(0, Math.min(50, Math.round(Number(s.surprise)))) : DEFAULTS.surprise,
    extraCountries: codes(s.extraCountries),
    removedCountries: codes(s.removedCountries),
    extraGenres: words(s.extraGenres),
    removedGenres: words(s.removedGenres),
  };
}

const usableTags = (genres) => (genres || []).filter((g) => !NOISE_TAGS.has(g)).slice(0, 8);

/**
 * @param {{id:string,w:number}[]} artists  profile artists with weights
 * @param {Map<string,object>} docs  artist cache documents by artist id
 */
function summarize(artists, docs) {
  const countries = {};
  const tags = {};
  let withCountry = 0;
  let withTags = 0;
  let known = 0;
  for (const a of artists) {
    const d = docs.get(a.id);
    if (!d || !d.genresFetchedAt || d.genresMatched === false) continue;
    known += 1;
    if (d.country) { countries[d.country] = (countries[d.country] || 0) + a.w; withCountry += a.w; }
    const t = usableTags(d.genres);
    if (t.length) {
      withTags += a.w;
      new Set(t).forEach((g) => { tags[g] = (tags[g] || 0) + a.w; });
    }
  }
  const norm = (o, total) => Object.fromEntries(
    Object.entries(o).map(([k, v]) => [k, v / total]).sort((a, b) => b[1] - a[1])
  );
  return {
    artists: artists.length,
    known,
    countries: withCountry ? norm(countries, withCountry) : {},
    tags: withTags ? norm(tags, withTags) : {},
    trusted: known >= MIN_PROFILE,
  };
}

/** Summary with the user's corrections applied (what scoring uses). */
function effective(summary, settings) {
  const s = sanitize(settings);
  const countries = { ...summary.countries };
  const tags = { ...summary.tags };
  s.removedCountries.forEach((c) => delete countries[c]);
  s.removedGenres.forEach((g) => delete tags[g]);
  s.extraCountries.forEach((c) => { countries[c] = Math.max(countries[c] || 0, REF_COUNTRY); });
  s.extraGenres.forEach((g) => { tags[g] = Math.max(tags[g] || 0, REF_TAG); });
  return { ...summary, countries, tags };
}

/** @returns {{fit:number|null, parts:object}} fit 0..1, null = no data to judge */
function scoreArtist(doc, profile) {
  if (!profile.trusted || !doc || !doc.genresFetchedAt || doc.genresMatched === false) return { fit: null, parts: {} };
  const parts = {};
  if (doc.country && Object.keys(profile.countries).length) {
    parts.country = { code: doc.country, share: profile.countries[doc.country] || 0 };
    parts.country.score = Math.min(1, parts.country.share / REF_COUNTRY);
  }
  const tags = usableTags(doc.genres);
  if (tags.length && Object.keys(profile.tags).length) {
    const best = tags.map((g) => [g, Math.min(1, (profile.tags[g] || 0) / REF_TAG)]).sort((a, b) => b[1] - a[1])[0];
    parts.genre = { tags: tags.slice(0, 3), best: best[0], score: 0.4 + 0.6 * best[1] };
  }
  const scores = Object.values(parts).map((p) => p.score);
  return { fit: scores.length ? Math.min(...scores) : null, parts };
}

function surprises(trackId, day, percent) {
  if (!percent) return false;
  const h = crypto.createHash('sha1').update(`${trackId}|${day}`).digest().readUInt16BE(0);
  return (h % 100) < percent;
}

function why(parts) {
  const bits = [];
  if (parts.country && parts.country.score < 1) bits.push(`artist from ${parts.country.code}, ${Math.round(parts.country.share * 100)}% of your listening`);
  if (parts.genre && parts.genre.score < 1) bits.push(`tags ${parts.genre.tags.join(', ')} not among yours`);
  return bits.join('; ') || 'far from your usual artists';
}

/**
 * @param {object[]} tracks
 * @param {Map<string,object>} docs  candidate artist docs
 * @returns {{kept: object[], blocked: {track: object, reason: string}[], stats: object}}
 */
function apply(tracks, docs, profile, rawSettings, now = Date.now()) {
  const s = sanitize(rawSettings);
  const stats = { checked: 0, unknown: 0, outside: 0, surprises: 0, refilled: 0 };
  if (!s.enabled || !profile || !profile.trusted) return { kept: tracks, blocked: [], stats: { ...stats, off: true } };
  const day = new Date(now).toISOString().slice(0, 10);
  const thr = THRESHOLDS[s.strictness];
  const kept = [];
  const out = [];
  for (const t of tracks) {
    // a song with several artists fits if one of them does
    const scored = (t.artists || []).map((a) => scoreArtist(docs.get(a.id), profile)).filter((x) => x.fit !== null);
    stats.checked += 1;
    if (!scored.length) { stats.unknown += 1; kept.push(t); continue; }
    const best = scored.sort((a, b) => b.fit - a.fit)[0];
    if (best.fit >= thr) { kept.push(t); continue; }
    if (surprises(t.id, day, s.surprise)) { stats.surprises += 1; kept.push(t); continue; }
    out.push({ track: t, fit: best.fit, parts: best.parts });
  }
  out.sort((a, b) => b.fit - a.fit);
  const need = Math.max(0, MIN_KEEP - kept.length);
  const back = out.splice(0, Math.min(need, out.length));
  stats.refilled = back.length;
  // refilled songs keep their place at the end: the best-fitting outsiders
  back.forEach((b) => kept.push(b.track));
  stats.outside = out.length;
  return {
    kept,
    blocked: out.map((o) => ({ track: o.track, reason: `outside your taste (${why(o.parts)})` })),
    stats,
  };
}

// ---- profile building (Spotify reads + MusicBrainz lookups, cached) ----

async function gatherArtists(user, accessToken, mixHelpers, now = Date.now()) {
  const w = new Map();
  const add = (id, name, weight) => {
    if (!id || !name) return;
    const e = w.get(id) || { id, name, w: 0 };
    e.w += weight;
    w.set(id, e);
  };
  const top = await mixHelpers.topTracks(user, accessToken, now);
  top.forEach((t) => add(t.artistId, t.artistName, 2));
  const recent = await mixHelpers.recentlyPlayed(user, accessToken, now);
  recent.forEach((t) => add(t.artistId, t.artistName, 1));
  const playlists = [
    ...(((user.features || {}).dailyMix || {}).playlists || []),
    ...(user.seedSource && user.seedSource.type === 'playlist' && user.seedSource.playlistId ? [user.seedSource.playlistId] : []),
  ].slice(0, 4);
  for (const pid of [...new Set(playlists)]) {
    (await mixHelpers.playlistTracks(pid, accessToken, now)).slice(0, 300).forEach((t) => {
      const a = (t.artists || [])[0];
      if (a) add(a.id, a.name, 1);
    });
  }
  return [...w.values()].sort((a, b) => b.w - a.w).slice(0, MAX_PROFILE_ARTISTS);
}

/**
 * Loads (and when due rebuilds) the profile of one user.
 * @param {{getDoc:(artist)=>Promise<object>, loadDocs:(ids)=>Promise<Map>, dirty:Set}} cacheApi
 * @returns {Promise<object|null>} summary, or null when nothing is known yet
 */
async function ensureProfile(user, accessToken, cacheApi, mixHelpers = require('./dailyMix'), now = Date.now()) {
  const key = String(user.userId || '');
  if (!key) return null;
  let rec = (await TasteProfile.find({ userKey: key }))[0];
  const fresh = rec && rec.builtAt && now - new Date(rec.builtAt).getTime() < PROFILE_TTL_MS;
  if (!fresh && accessToken) {
    let artists = [];
    try {
      artists = await gatherArtists(user, accessToken, mixHelpers, now);
    } catch (e) {
      artists = [];
    }
    if (artists.length) {
      if (!rec) rec = new TasteProfile({ userKey: key });
      rec.artists = artists;
      rec.builtAt = new Date(now);
    }
  }
  if (!rec || !(rec.artists || []).length) return null;
  const artistMap = new Map(rec.artists.map((a) => [a.id, { id: a.id, name: a.name }]));
  const docs = await cacheApi.loadDocs([...artistMap.keys()]);
  const dirty = new Set();
  await ensureGenres(artistMap, async (a) => {
    let d = docs.get(a.id);
    if (!d) { d = await cacheApi.create(a); docs.set(a.id, d); }
    return d;
  }, dirty, PROFILE_LOOKUPS);
  await Promise.all([...dirty].map((d) => d.save().catch(() => null)));
  rec.summary = summarize(rec.artists, docs);
  await rec.save().catch(() => null);
  return rec.summary;
}

async function loadSummary(userKey) {
  const rec = (await TasteProfile.find({ userKey: String(userKey) }))[0];
  return rec && rec.summary ? { ...rec.summary, builtAt: rec.builtAt } : null;
}

module.exports = { apply, effective, ensureProfile, loadSummary, sanitize, scoreArtist, summarize, DEFAULTS, THRESHOLDS };
