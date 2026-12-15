// Archive: the main playlist's tracks are appended to a "Discover Daily
// Archiv" playlist, so nothing good gets lost when the daily playlist is
// replaced. features.archive is 'daily' (every run), 'weekly' (Sundays,
// whole week at once) or 'off'.
const { limitedFetch: fetch } = require('./spotifyLimiter');
const history = require('./historyStore');
const logger = require('./logger');

const ARCHIVE_NAME = 'Discover Daily Archiv';
const WEEK = 7 * 24 * 3600 * 1000;

function weekday(date, timeZone) {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    timeZone: timeZone || process.env.TZ || 'Europe/Berlin',
  }).format(date);
}

function localDay(date, timeZone) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timeZone || process.env.TZ || 'Europe/Berlin',
  }).format(date);
}

function mode(user) {
  const m = user.features && user.features.archive;
  return m === 'weekly' || m === 'off' ? m : 'daily';
}

/** True when the archive should run now and hasn't run today yet. */
function isDue(user, now = new Date()) {
  const m = mode(user);
  if (m === 'off') return false;
  if (m === 'weekly' && weekday(now) !== 'Sun') return false;
  const last = user.archive && user.archive.lastArchivedAt;
  return !last || localDay(new Date(last)) !== localDay(now);
}

/** Tracks not archived yet, at most one week back. */
function pending(user, now = Date.now()) {
  const last = (user.archive && user.archive.lastArchivedAt) || 0;
  const from = Math.max(now - WEEK, last + 1);
  return history.since(user.userId, 'main', from);
}

async function addItems(playlistId, uris, accessToken) {
  for (let i = 0; i < uris.length; i += 100) {
    const res = await fetch(
      `https://api.spotify.com/v1/playlists/${playlistId}/items`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ uris: uris.slice(i, i + 100) }),
      }
    );
    if (!res.ok) {
      throw new Error(`Archive add failed: HTTP ${res.status}`);
    }
  }
}

/**
 * @param {object} helper  SpotifyHelper (getPlaylist, createNamedPlaylist)
 * @returns {Promise<number>} tracks added
 */
async function run(user, userId, accessToken, helper, now = Date.now()) {
  const rows = pending(user, now);
  user.archive = { ...(user.archive || {}) };

  let playlist = await helper.getPlaylist(userId, user.archive.playlistId, accessToken);
  if (!playlist) {
    playlist = await helper.createNamedPlaylist(
      ARCHIVE_NAME,
      'Alle Songs, die Discover Daily dir vorgeschlagen hat.',
      accessToken
    );
    user.archive.playlistId = playlist.id;
  }

  if (rows.length) {
    await addItems(playlist.id, rows.map((r) => r.uri), accessToken);
  }
  user.archive.lastArchivedAt = now;
  user.archive.lastCount = rows.length;
  logger.info({ event: 'archive_done', count: rows.length }, 'Archive updated');
  return rows.length;
}

module.exports = { ARCHIVE_NAME, mode, isDue, pending, run, weekday };
