// Release radar: new releases (last 4 weeks) from artists you liked through
// Discoverify get a slot at the top of the main playlist.
const { limitedFetch: fetch, withFeature } = require('./spotifyLimiter');
const logger = require('./logger');
const { favouriteArtists } = require('./taste');

const WINDOW_DAYS = 28;
const MAX_TRACKS = 5;

function releasedAt(album) {
  const d = album && album.release_date;
  if (!d) return null;
  // precision can be year, month or day
  const parts = String(d).split('-');
  if (parts.length < 2) return null;
  return new Date(`${parts[0]}-${parts[1]}-${parts[2] || '01'}T00:00:00Z`).getTime();
}

// Releases of an artist change about weekly, so one lookup per artist and
// album serves a whole week of daily runs and previews (~15 requests/week
// instead of ~15 per run).
const CACHE_TTL_MS = 7 * 24 * 3600 * 1000;
const CACHE_MAX = 400;
const cache = new Map(); // url -> { at, body }

async function get(url, accessToken, now = Date.now()) {
  const hit = cache.get(url);
  if (hit && now - hit.at < CACHE_TTL_MS) return hit.body;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) return null;
  const body = await res.json();
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(url, { at: now, body });
  return body;
}

/** @returns {Promise<string[]>} track ids, newest release first */
async function radarTrackIdsImpl(taste, accessToken, now = Date.now()) {
  const artists = favouriteArtists(taste, 10);
  const since = now - WINDOW_DAYS * 24 * 3600 * 1000;
  const releases = [];
  for (const id of artists) {
    try {
      const body = await get(
        `https://api.spotify.com/v1/artists/${id}/albums?include_groups=album,single&limit=10`,
        accessToken
      );
      ((body && body.items) || []).forEach((album) => {
        const at = releasedAt(album);
        if (at && at >= since && at <= now) releases.push({ id: album.id, at });
      });
    } catch (e) {
      logger.warn({ event: 'radar_artist_failed', err: e.message }, 'Release lookup failed');
    }
  }
  const unique = [...new Map(releases.map((r) => [r.id, r])).values()].sort((a, b) => b.at - a.at);
  const ids = [];
  for (const album of unique) {
    if (ids.length >= MAX_TRACKS) break;
    try {
      const body = await get(
        `https://api.spotify.com/v1/albums/${album.id}/tracks?limit=1`,
        accessToken
      );
      const first = body && body.items && body.items[0];
      if (first && first.id && !ids.includes(first.id)) ids.push(first.id);
    } catch (e) {
      // skip this release
    }
  }
  return ids;
}

const radarTrackIds = (...args) => withFeature('releaseRadar', () => radarTrackIdsImpl(...args));

module.exports = { _cache: cache, radarTrackIds, releasedAt, WINDOW_DAYS };
