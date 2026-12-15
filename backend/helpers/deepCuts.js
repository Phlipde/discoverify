/* eslint-disable no-await-in-loop, no-restricted-syntax */
// Deep cuts: lesser-known album tracks from artists you like. Spotify removed
// track popularity and artist top tracks, so "deep" is found structurally:
// only full albums (no singles, compilations, live or deluxe repeats), and only
// tracks from track 4 onwards, since the first three are usually the singles.
const { limitedFetch: fetch, withFeature } = require('./spotifyLimiter');
const logger = require('./logger');
const taste = require('./taste');
const history = require('./historyStore');

const MAX_ARTISTS = 8;
const MIN_TRACK_NUMBER = 4;
const ALBUM_TTL_MS = 7 * 24 * 3600 * 1000; // an artist's studio albums rarely change
const ALBUM_CACHE_MAX = 300;
const LIVE_RE = /\b(live|unplugged|remix(es|ed)?|karaoke|instrumentals?|demos?|greatest hits|best of|anthology|collection|sessions?)\b/i;

const albumCache = new Map(); // artistId -> { at, albums }

function clampShare(v) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return 30;
  return Math.max(10, Math.min(60, n));
}

async function getJson(url, accessToken) {
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) {
      logger.warn({ event: 'deepcuts_http', status: res.status }, 'Deep cuts request failed');
      return null;
    }
    return await res.json();
  } catch (err) {
    logger.warn({ event: 'deepcuts_failed', err: err.message }, 'Deep cuts request failed');
    return null;
  }
}

/** Studio albums of an artist (cached, one request per artist per TTL). */
async function albumsOf(artistId, accessToken, now = Date.now()) {
  const hit = albumCache.get(artistId);
  if (hit && now - hit.at < ALBUM_TTL_MS) return hit.albums;
  const body = await getJson(
    `https://api.spotify.com/v1/artists/${artistId}/albums?include_groups=album&limit=10`,
    accessToken
  );
  if (!body) return [];
  const albums = (body.items || [])
    .filter(
      (a) =>
        a && a.id &&
        (!a.album_type || a.album_type === 'album') &&
        !LIVE_RE.test(a.name || '') &&
        (a.total_tracks === undefined || a.total_tracks >= 6)
    )
    .map((a) => ({ id: a.id, name: a.name, total: a.total_tracks }));
  if (albumCache.size >= ALBUM_CACHE_MAX) albumCache.delete(albumCache.keys().next().value);
  albumCache.set(artistId, { at: now, albums });
  return albums;
}

// An album's track list does not change: keep it for the same week as the
// album list, so deep cuts cost requests only for albums not seen yet.
const trackCache = new Map();
async function albumTracks(albumId, accessToken, now = Date.now()) {
  const hit = trackCache.get(albumId);
  if (hit && now - hit.at < ALBUM_TTL_MS) return hit.body;
  const body = await getJson(`https://api.spotify.com/v1/albums/${albumId}/tracks?limit=50`, accessToken);
  if (body) {
    if (trackCache.size >= ALBUM_CACHE_MAX) trackCache.delete(trackCache.keys().next().value);
    trackCache.set(albumId, { at: now, body });
  }
  return body;
}

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * @param {object} user  needs taste and userId
 * @param {{artists?: string[], tracks?: string[]}} seeds  top artists / tracks
 * @param {number} want  how many track ids to return
 * @returns {Promise<string[]>} Spotify track ids
 */
async function deepCutIdsImpl(user, seeds, accessToken, want) {
  try {
    if (!want || want < 1) return [];
    const liked = taste.favouriteArtists(user && user.taste, MAX_ARTISTS);
    const artists = shuffle([...new Set([...liked, ...((seeds && seeds.artists) || [])])]).slice(0, MAX_ARTISTS);
    const known = new Set((seeds && seeds.tracks) || []);
    const picks = []; // one deep cut per album
    const perAlbum = [];
    const budget = Math.min(want, 20);
    for (const artistId of artists) {
      if (perAlbum.length >= budget) break;
      const albums = await albumsOf(artistId, accessToken);
      if (!albums.length) continue;
      const album = albums[Math.floor(Math.random() * albums.length)];
      perAlbum.push({ artistId, album });
    }
    for (const { artistId, album } of shuffle(perAlbum)) {
      if (picks.length >= budget) break;
      const body = await albumTracks(album.id, accessToken);
      const items = ((body && body.items) || []).filter(
        (t) =>
          t && t.id &&
          t.track_number >= MIN_TRACK_NUMBER &&
          !known.has(t.id) &&
          (t.artists || []).some((a) => a.id === artistId)
      );
      if (!items.length) continue;
      // favour the middle/back of the album, away from singles and outro skits
      const last = Math.max(...items.map((t) => t.track_number));
      const body2 = items.filter((t) => t.track_number < last || items.length === 1);
      const pool = body2.length ? body2 : items;
      picks.push(shuffle(pool)[0].id);
    }
    if (!picks.length) return [];
    const seen = user && user.userId ? history.seenBefore(user.userId, picks) : new Set();
    return picks.filter((id) => !seen.has(id)).slice(0, want);
  } catch (err) {
    logger.warn({ event: 'deepcuts_failed', err: err.message }, 'Deep cuts failed');
    return [];
  }
}

const deepCutIds = (...args) => withFeature('deepCuts', () => deepCutIdsImpl(...args));

module.exports = { deepCutIds, albumsOf, clampShare, MIN_TRACK_NUMBER, _cache: albumCache };
