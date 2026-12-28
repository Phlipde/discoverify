/* eslint-disable no-restricted-syntax, no-await-in-loop */
// Candidate tracks for the playlist. Spotify shut off /v1/recommendations for
// new apps (Nov 2024), so we use:
//   1. ReccoBeats (https://reccobeats.com): no key, takes Spotify IDs and the
//      same audio-feature targets the old endpoint used.
//   2. Last.fm track.getSimilar as a fallback when LASTFM_API_KEY is set and
//      ReccoBeats returns too little. Last.fm only gives names, so each hit is
//      looked up with Spotify search.
// Every candidate is then loaded from Spotify (GET /tracks/{id}) so the
// filters see album names, artist ids and ISRCs.
const { limitedFetch: fetch, withFeature } = require('./spotifyLimiter');
const logger = require('./logger');
const settings = require('./settings');
const { fromSimilarSources } = require('./similarSources');
const { deepCutIds, clampShare } = require('./deepCuts');
const { balancedOrder } = require('./diversity');

const RECCOBEATS_URL = 'https://api.reccobeats.com/v1/track/recommendation';
const LASTFM_URL = 'https://ws.audioscrobbler.com/2.0/';
const MIN_CANDIDATES = 40;
const MAX_CANDIDATES = 80;

async function getJson(url, headers = {}, attempt = 0) {
  const res = await fetch(url, { headers, timeout: 15000 });
  // Spotify's 429s are handled by the shared limiter. For the other hosts a
  // short Retry-After is waited out, a long one is not.
  const retryAfter = Number(res.headers.get('retry-after')) || 2;
  if (res.status === 429 && attempt < 3 && retryAfter <= 10 && !url.startsWith('https://api.spotify.com/')) {
    await new Promise((r) => setTimeout(r, retryAfter * 1000));
    return getJson(url, headers, attempt + 1);
  }
  let body = null;
  try {
    body = await res.json();
  } catch (e) {
    body = null;
  }
  return { ok: res.ok, status: res.status, body };
}

function spotify(url, accessToken) {
  return getJson(url, { Authorization: `Bearer ${accessToken}` });
}

function spotifyIdFromHref(href) {
  const m = /open\.spotify\.com\/(?:track|artist)\/([A-Za-z0-9]+)/.exec(
    href || ''
  );
  return m ? m[1] : null;
}

function midpoint(range, scale = 100) {
  if (!Array.isArray(range) || range.length !== 2) return null;
  return (Number(range[0]) + Number(range[1])) / 2 / scale;
}

// Old playlist options are [min, max] in 0-100; ReccoBeats wants one target.
// A slider left at (or near) its full default range means "don't care". The
// old code still sent its midpoint (0.5 energy, 0.5 valence, ...) as a target,
// which pulled every recommendation towards the average song and away from the
// seeds' actual taste. Only a slider the user narrowed counts as a target.
function isOpenRange(range, openWidth = 80) {
  return !Array.isArray(range) || range.length !== 2 || Number(range[1]) - Number(range[0]) >= openWidth;
}

function featureTargets(options = {}) {
  const t = {};
  for (const f of [
    'acousticness',
    'danceability',
    'energy',
    'instrumentalness',
    'valence',
  ]) {
    if (isOpenRange(options[f])) continue;
    const v = midpoint(options[f]);
    if (v !== null && !Number.isNaN(v)) t[f] = Math.min(1, Math.max(0, v));
  }
  const pop = isOpenRange(options.popularity, 50) ? null : midpoint(options.popularity, 1);
  if (pop !== null && !Number.isNaN(pop)) t.popularity = Math.round(pop);
  return t;
}

function reccoBeatsUrl(seeds, targets, size, negativeSeeds = []) {
  const params = new URLSearchParams({ size: String(size) });
  params.set('seeds', seeds.join(','));
  if (negativeSeeds.length) {
    params.set('negativeSeeds', negativeSeeds.slice(0, 5).join(','));
  }
  for (const [k, v] of Object.entries(targets)) params.set(k, String(v));
  return `${RECCOBEATS_URL}?${params.toString()}`;
}

/**
 * One mixed 5-seed request returns songs near the *average* of the seeds,
 * which sounds random when the seeds differ. So ask per seed as well and rank
 * by how many seed lists a song appears in (the combined list counts too).
 * @returns {Promise<string[]>} Spotify track ids, most-agreed first
 */
async function fromReccoBeatsVoted(seedTrackIds, options, negativeSeeds = []) {
  const combined = await fromReccoBeats(seedTrackIds, options, negativeSeeds);
  if (seedTrackIds.length < 2) return combined;
  const targets = featureTargets(options);
  const seedLists = [];
  for (const seed of seedTrackIds) {
    try {
      const one = await getJson(reccoBeatsUrl([seed], targets, 40));
      if (one.ok) {
        seedLists.push(
          ((one.body && one.body.content) || [])
            .map((t) => {
              rememberLight(t);
              return spotifyIdFromHref(t.href);
            })
            .filter(Boolean)
        );
      }
    } catch (err) {
      logger.warn({ event: 'reccobeats_failed', err: err.message }, 'ReccoBeats seed request failed');
    }
  }
  // every seed gets its turn instead of "most lists agree" taking the densest cluster
  return balancedOrder(seedLists, combined);
}

/** @returns {Promise<string[]>} Spotify track ids */
async function fromReccoBeats(seedTrackIds, options, negativeSeeds = []) {
  if (!seedTrackIds.length) return [];
  const targets = featureTargets(options);
  const parse = (body) =>
    ((body && body.content) || [])
      .map((t) => {
        rememberLight(t);
        return spotifyIdFromHref(t.href);
      })
      .filter(Boolean);

  try {
    if (negativeSeeds.length) {
      const withNeg = await getJson(
        reccoBeatsUrl(seedTrackIds, targets, 100, negativeSeeds)
      );
      if (withNeg.ok) return parse(withNeg.body);
    }
    const all = await getJson(reccoBeatsUrl(seedTrackIds, targets, 100));
    if (all.ok) return parse(all.body);

    // ReccoBeats rejects the request when it doesn't know a seed; retry one
    // seed at a time so the known ones still count.
    const ids = [];
    for (const seed of seedTrackIds) {
      const one = await getJson(reccoBeatsUrl([seed], targets, 40));
      if (one.ok) ids.push(...parse(one.body));
    }
    return ids;
  } catch (err) {
    logger.warn(
      { event: 'reccobeats_failed', err: err.message },
      'ReccoBeats request failed'
    );
    return [];
  }
}

// ---- Light tracks from ReccoBeats --------------------------------------------
// ReccoBeats already tells us title, artists, ISRC and length of every
// recommendation. Spotify's batch endpoint is gone, so loading the full track
// costs one request each; the playlist only needs the full object (album name,
// cover) for the ~30 songs that are actually chosen. Everything else is
// filtered on these light objects. If an item lacks title or artist links we
// simply fall back to the Spotify request for that song.
let lastCandidateStats = null;
const LIGHT_MAX = 2000;
const lightTracks = new Map(); // spotify id -> light track

// What rememberLight would make of an item (for the admin debug page).
function lightTrackOf(item) {
  rememberLight(item);
  const id = spotifyIdFromHref(item && item.href);
  return (id && lightTracks.get(id)) || null;
}

function rememberLight(item) {
  const id = spotifyIdFromHref(item && item.href);
  if (!id || typeof item.trackTitle !== 'string' || !item.trackTitle) return;
  const artists = (item.artists || [])
    .map((a) => ({ id: spotifyIdFromHref(a && a.href), name: a && a.name }))
    .filter((a) => a.id && a.name);
  if (!artists.length) return;
  if (lightTracks.size >= LIGHT_MAX) lightTracks.delete(lightTracks.keys().next().value);
  lightTracks.set(id, {
    id,
    uri: `spotify:track:${id}`,
    name: item.trackTitle,
    artists,
    duration_ms: typeof item.durationMs === 'number' ? item.durationMs : undefined,
    external_ids: item.isrc ? { isrc: item.isrc } : undefined,
    lite: true,
  });
}

function quote(s) {
  return String(s).replace(/"/g, '');
}

async function searchTrack(name, artist, accessToken) {
  const q = encodeURIComponent(`track:"${quote(name)}" artist:"${quote(artist)}"`);
  const res = await spotify(
    `https://api.spotify.com/v1/search?type=track&limit=1&q=${q}`,
    accessToken
  );
  const item = res.ok && res.body && res.body.tracks && res.body.tracks.items[0];
  return item ? item.id : null;
}

/** @returns {Promise<string[]>} Spotify track ids */
async function fromLastFm(seedTracks, accessToken, want) {
  const key = settings.get('LASTFM_API_KEY');
  if (!key || !seedTracks.length) return [];
  const hits = [];
  try {
    for (const seed of seedTracks) {
      const params = new URLSearchParams({
        method: 'track.getsimilar',
        artist: seed.artist,
        track: seed.name,
        api_key: key,
        format: 'json',
        autocorrect: '1',
        limit: '30',
      });
      const res = await getJson(`${LASTFM_URL}?${params.toString()}`);
      const list =
        (res.ok && res.body && res.body.similartracks && res.body.similartracks.track) || [];
      list.forEach((t) =>
        hits.push({ name: t.name, artist: t.artist && t.artist.name, match: Number(t.match) || 0 })
      );
    }
  } catch (err) {
    logger.warn({ event: 'lastfm_failed', err: err.message }, 'Last.fm request failed');
  }

  hits.sort((a, b) => b.match - a.match);
  const ids = [];
  const seen = new Set();
  for (const h of hits) {
    if (ids.length >= want) break;
    const k = `${h.artist}|${h.name}`.toLowerCase();
    if (!h.artist || seen.has(k)) continue;
    seen.add(k);
    const id = await searchTrack(h.name, h.artist, accessToken);
    if (id) ids.push(id);
  }
  return ids;
}

// Artist seeds: Spotify removed artist top tracks, so search the artist's
// tracks and take a few.
async function tracksForArtists(artistIds, accessToken) {
  const ids = [];
  for (const artistId of artistIds) {
    const artist = await spotify(
      `https://api.spotify.com/v1/artists/${artistId}`,
      accessToken
    );
    if (!artist.ok || !artist.body) continue;
    const q = encodeURIComponent(`artist:"${quote(artist.body.name)}"`);
    const res = await spotify(
      `https://api.spotify.com/v1/search?type=track&limit=5&q=${q}`,
      accessToken
    );
    const items = (res.ok && res.body && res.body.tracks && res.body.tracks.items) || [];
    const mine = items.filter((t) => (t.artists || []).some((a) => a.id === artistId));
    if (mine.length) ids.push(mine[Math.floor(Math.random() * mine.length)].id);
  }
  return ids;
}

// Spotify removed the batch track endpoint, so every candidate is one request.
// A preview, a comparison and the daily run all load mostly the same tracks,
// so keep them for a while instead of asking again.
const TRACK_TTL_MS = 6 * 3600 * 1000;
const TRACK_CACHE_MAX = 3000;
const trackCache = new Map(); // id -> { at, track }

/** Stores a full track object (e.g. from a playlist page) so it needs no lookup. */
function primeTrack(track, now = Date.now()) {
  if (!track || !track.id) return;
  if (trackCache.size >= TRACK_CACHE_MAX) trackCache.delete(trackCache.keys().next().value);
  trackCache.set(track.id, { at: now, track });
}

async function loadTracksImpl(ids, accessToken, now = Date.now()) {
  const tracks = [];
  for (const id of ids) {
    const hit = trackCache.get(id);
    if (hit && now - hit.at < TRACK_TTL_MS) {
      tracks.push(hit.track);
      continue;
    }
    const res = await spotify(`https://api.spotify.com/v1/tracks/${id}`, accessToken);
    if (res.ok && res.body && res.body.id) {
      if (trackCache.size >= TRACK_CACHE_MAX) trackCache.delete(trackCache.keys().next().value);
      trackCache.set(id, { at: now, track: res.body });
      tracks.push(res.body);
    }
  }
  return tracks;
}

/**
 * @param {object} options  user.playlistOptions
 * @param {{tracks: string[], artists: string[]}} seeds  Spotify ids
 * @param {{negativeSeeds?: string[]}} [extra]  tracks to steer away from
 * @returns {Promise<object[]>} full Spotify track objects, best first
 */
async function getCandidates(options, seeds, accessToken, extra = {}) {
  // alternate track and artist seeds so artist seeds aren't cut off when the
  // track seeds already fill all five slots
  const artistTracks = await tracksForArtists(seeds.artists, accessToken);
  const seedTracks = [];
  for (let i = 0; seedTracks.length < 5 && (i < seeds.tracks.length || i < artistTracks.length); i += 1) {
    [seeds.tracks[i], artistTracks[i]].forEach((id) => {
      if (id && seedTracks.length < 5 && !seedTracks.includes(id)) seedTracks.push(id);
    });
  }

  let ids = await fromReccoBeatsVoted(seedTracks, options, extra.negativeSeeds || []);
  const source = { reccobeats: ids.length, lastfm: 0 };
  if (extra.explain) {
    // dry run: remember where each candidate came from
    extra.explain.seedIds = seedTracks;
    ids.forEach((id) => extra.explain.set(id, { source: 'reccobeats' }));
  }

  if (ids.length < MIN_CANDIDATES && settings.get('LASTFM_API_KEY')) {
    const seedInfo = (await loadTracks(seedTracks, accessToken)).map((t) => ({
      name: t.name,
      artist: t.artists && t.artists[0] && t.artists[0].name,
    }));
    const lastfmIds = await fromLastFm(seedInfo, accessToken, MAX_CANDIDATES - ids.length);
    source.lastfm = lastfmIds.length;
    if (extra.explain) {
      lastfmIds.forEach((id) => {
        if (!extra.explain.has(id)) extra.explain.set(id, { source: 'lastfm' });
      });
    }
    ids = ids.concat(lastfmIds);
  }

  // ListenBrainz (per-user setting) as an extra source when still too few
  if (ids.length < MIN_CANDIDATES && extra.user) {
    const lbIds = await fromSimilarSources(extra.user, seedTracks, accessToken, MAX_CANDIDATES - ids.length, {
      only: ['listenbrainz'],
    });
    if (extra.explain) {
      lbIds.forEach((id) => {
        if (!extra.explain.has(id)) extra.explain.set(id, { source: 'listenbrainz' });
      });
    }
    ids = ids.concat(lbIds);
  }

  // deep cuts: album tracks of liked artists, in front so the cut keeps them
  const dc = extra.user && extra.user.features && extra.user.features.deepCuts;
  if (dc && dc.enabled) {
    const want = Math.ceil((clampShare(dc.share) / 100) * 30);
    const deep = await deepCutIds(extra.user, seeds, accessToken, want);
    if (extra.explain) deep.forEach((id) => extra.explain.set(id, { source: 'deepcut' }));
    ids = deep.concat(ids);
  }

  // daily mix: rotating multi-source blend, in front so the cut keeps it
  const dm = extra.dailyMix && extra.user && extra.user.features && extra.user.features.dailyMix;
  if (dm && dm.enabled) {
    const mix = await require('./dailyMix').build(
      extra.user, options, accessToken, { fromReccoBeatsVoted, primeTrack }, { negativeSeeds: extra.negativeSeeds }
    );
    if (extra.explain) mix.ids.forEach((id) => extra.explain.set(id, { source: `mix-${mix.source.get(id)}` }));
    if (extra.mixSources) mix.source.forEach((src, id) => extra.mixSources.set(id, src));
    source.mix = mix.ids.length;
    ids = mix.ids.concat(ids);
  }

  const seedSet = new Set(seedTracks);
  ids = [...new Set(ids)].filter((id) => !seedSet.has(id));
  // a comparison needs the same order for both runs
  // keep the agreement order (best-fitting first); the old full shuffle threw
  // that signal away. Only the Last.fm tail stays in arrival order.
  ids = ids.slice(0, MAX_CANDIDATES);

  // Gemini curator (opt-in per user): extra picks on top of the other sources
  const gc = extra.user && extra.user.features && extra.user.features.geminiCurator;
  if (gc && gc.enabled) {
    const picked = await require('./geminiCurator').curate(extra.user, accessToken, gc.count);
    const have = new Set(ids);
    const fresh = picked.filter((id) => !have.has(id) && !seedSet.has(id));
    if (extra.explain) fresh.forEach((id) => extra.explain.set(id, { source: 'gemini' }));
    source.gemini = fresh.length;
    ids = ids.concat(fresh);
  }

  const tracks = extra.lazy
    ? await loadTracksLazy(ids, accessToken)
    : await loadTracks(ids, accessToken);

  // Prefer tracks inside the user's popularity range when Spotify still
  // reports popularity; keep the rest as backfill.
  const pop = options && options.popularity;
  if (Array.isArray(pop) && tracks.some((t) => typeof t.popularity === 'number')) {
    const inRange = (t) =>
      typeof t.popularity !== 'number' || (t.popularity >= pop[0] && t.popularity <= pop[1]);
    tracks.sort((a, b) => Number(inRange(b)) - Number(inRange(a)));
  }

  lastCandidateStats = { at: Date.now(), ...source, total: tracks.length, light: tracks.filter((t) => t.lite).length, lazy: !!extra.lazy };
  logger.info(
    { event: 'candidates_loaded', ...source, total: tracks.length, light: tracks.filter((t) => t.lite).length },
    `Loaded ${tracks.length} candidate tracks (${tracks.filter((t) => t.lite).length} from ReccoBeats data, no Spotify request)`
  );
  return tracks;
}

/**
 * Like loadTracks, but songs ReccoBeats described come back as light objects
 * (`lite: true`, no album or cover); call hydrateTracks on the ones you keep.
 */
async function loadTracksLazy(ids, accessToken) {
  const out = new Array(ids.length);
  const missing = [];
  ids.forEach((id, i) => {
    if (lightTracks.has(id)) out[i] = lightTracks.get(id);
    else missing.push(id);
  });
  if (missing.length) {
    const full = new Map((await loadTracks(missing, accessToken)).map((t) => [t.id, t]));
    ids.forEach((id, i) => {
      if (!out[i] && full.has(id)) out[i] = full.get(id);
    });
  }
  return out.filter(Boolean);
}

/** Full Spotify objects for the light tracks in the list (others pass through). */
async function hydrateTracks(tracks, accessToken) {
  const need = tracks.filter((t) => t && t.lite).map((t) => t.id);
  if (!need.length) return tracks;
  const full = new Map((await loadTracks(need, accessToken)).map((t) => [t.id, t]));
  return tracks.map((t) => (t && t.lite ? full.get(t.id) || null : t)).filter(Boolean);
}

const loadTracks = (...args) => withFeature('candidates', () => loadTracksImpl(...args));

module.exports = {
  featureTargets,
  fromLastFm,
  fromReccoBeats,
  fromReccoBeatsVoted,
  isOpenRange,
  getCandidates,
  loadTracks,
  loadTracksLazy,
  primeTrack,
  hydrateTracks,
  rememberLight,
  lightTrackOf,
  lastCandidates: () => lastCandidateStats,
  reccoBeatsUrl,
  tracksForArtists,
  searchTrack,
  spotifyIdFromHref,
};
