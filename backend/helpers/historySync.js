// Keeps the imported listening history (helpers/spotifyExport.js) up to date by
// reading Spotify's recently-played list (the last 50 songs) once an hour.
// 50 songs are about three hours of music, so an hourly read loses nothing in
// normal use; reading every 20 minutes would triple the requests for no gain
// and Spotify has banned this app for 21 hours before.
//
// recently-played has no skip flag, so these plays count as plays only. Skips come
// through a careful estimate from the gaps between plays
// (spotifyExport.estimateSkips), and a single estimated skip counts for little.
const { limitedFetch: fetch } = require('./spotifyLimiter');
const limiter = require('./spotifyLimiter');
const spotifyExport = require('./spotifyExport');
const logger = require('./logger');

const URL = 'https://api.spotify.com/v1/me/player/recently-played?limit=50';

const enabled = (user) => !(user && user.features && user.features.historySync === false);

/** Maps Spotify's items to the shape spotifyExport.addPolled wants. */
function toPlays(body) {
  return ((body && body.items) || []).map((i) => {
    const t = i && i.track;
    if (!t || !t.id || t.type === 'episode' || !i.played_at) return null;
    return {
      playedAt: i.played_at,
      id: t.id,
      name: t.name,
      artist: t.artists && t.artists[0] && t.artists[0].name,
      album: t.album && t.album.name,
      durationMs: t.duration_ms,
    };
  }).filter(Boolean);
}

/**
 * One request for one user. Never throws.
 * @returns {Promise<{ok: boolean, added?: number, full?: boolean, error?: string}>}
 */
async function pollUser(userKey, accessToken, { now = Date.now() } = {}) {
  try {
    const st = spotifyExport.pollState(userKey);
    const res = await fetch(st.afterMs ? `${URL}&after=${st.afterMs}` : URL, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) {
      const error = res.status === 429 ? 'Spotify has paused this app' : `Spotify answered ${res.status}`;
      spotifyExport.savePollState(userKey, { added: 0, error, now });
      return { ok: false, error };
    }
    const plays = toPlays(await res.json());
    const { added, newest } = spotifyExport.addPolled(userKey, plays);
    spotifyExport.savePollState(userKey, { afterMs: newest || undefined, added, now });
    if (added) spotifyExport.updateSkipEstimates(userKey); // no request, only the stored plays
    // 50 new songs since the last read: older ones may have dropped off the list
    const full = plays.length >= 50 && st.afterMs > 0;
    if (full) logger.warn({ event: 'history_sync_full' }, 'History sync got a full page, some plays may be missing');
    return { ok: true, added, full };
  } catch (e) {
    try { spotifyExport.savePollState(userKey, { added: 0, error: e.message, now }); } catch (_) { /* none */ }
    logger.warn({ event: 'history_sync_failed', err: e.message }, 'History sync failed');
    return { ok: false, error: e.message };
  }
}

/**
 * The hourly job: for every user with the switch on, one request. Goes through
 * the shared pacing and stops at once while Spotify has paused the app.
 * @param {object[]} users
 * @param {{getToken?: Function}} [deps]
 */
async function runAll(users, deps = {}) {
  const getToken = deps.getToken || ((u) => require('./spotifyHelper').getNewAccessToken(u.refreshToken)); // eslint-disable-line global-require
  const out = { users: 0, added: 0, failed: 0, skipped: false };
  if (limiter.status().limited) { out.skipped = true; return out; }
  for (const user of users) {
    if (!enabled(user)) continue;
    if (limiter.status().limited) { out.skipped = true; break; }
    try {
      const token = await getToken(user);
      if (!token) { out.failed += 1; continue; }
      const r = await limiter.runBackground(() => limiter.withFeature('historySync', () => pollUser(user.userId, token)));
      out.users += 1;
      if (r.ok) out.added += r.added; else out.failed += 1;
    } catch (e) {
      out.failed += 1;
      logger.warn({ event: 'history_sync_user_failed', err: e.message }, 'History sync failed for a user');
    }
  }
  if (out.users) logger.info({ event: 'history_sync_done', ...out }, `History sync: ${out.added} new plays`);
  return out;
}

module.exports = { pollUser, runAll, toPlays, enabled };
