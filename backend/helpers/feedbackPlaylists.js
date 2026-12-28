/* eslint-disable no-restricted-syntax, no-await-in-loop */
// Feedback straight from Spotify: two private playlists, "Mehr davon" and
// "Nie wieder". A song you move or add there counts like a thumb in the app
// (see taste.applyRating): up raises its artists, down hides the song for good
// and lowers its artists. Each song is processed once, so a thumb you change
// later in the app is not overwritten by what still sits in a playlist.
// A song in both playlists counts as "Nie wieder".
// Cost: one page read per playlist and sync (a third only for >100 songs), and
// two playlist creations the first time.
const logger = require('./logger');

const NAMES = { up: 'Mehr davon', down: 'Nie wieder' };
const DESCRIPTIONS = {
  up: 'Discoverify learns from this: songs you add here give their artists more weight.',
  down: 'Discoverify learns from this: songs you add here never come back, their artists show up less.',
};
const MAX_PAGES = 3; // 300 songs per playlist
const KEEP_DONE = 2000;

function publicState(fb) {
  const f = fb || {};
  return {
    upId: f.upId || null,
    downId: f.downId || null,
    lastSyncAt: f.lastSyncAt || null,
    last: f.last || null,
  };
}

/** Tracks of a playlist with their artists. null when the playlist is gone. */
async function readTracks(helper, playlistId, accessToken) {
  const out = [];
  let page = await helper.getGenericFetch(
    `https://api.spotify.com/v1/playlists/${playlistId}/items?limit=100`,
    accessToken
  );
  if (page && page.error && [403, 404].includes(Number(page.error.status))) return null;
  for (let i = 0; i < MAX_PAGES && page && Array.isArray(page.items); i += 1) {
    page.items.forEach((x) => {
      const t = x && (x.item || x.track);
      if (t && t.id && (!t.type || t.type === 'track')) {
        out.push({
          id: t.id,
          name: t.name || '',
          artists: (t.artists || []).map((a) => ({ id: a.id, name: a.name })).filter((a) => a.id),
        });
      }
    });
    page = page.next ? await helper.getGenericFetch(page.next, accessToken) : null;
  }
  return out;
}

async function ensure(helper, fb, kind, accessToken) {
  const key = `${kind}Id`;
  if (fb[key]) return fb[key];
  const pl = await helper.createNamedPlaylist(NAMES[kind], DESCRIPTIONS[kind], accessToken);
  fb[key] = pl.id;
  logger.info({ event: 'feedback_playlist_created', kind }, `Created feedback playlist "${NAMES[kind]}"`);
  return pl.id;
}

/**
 * Reads both playlists and applies new songs as thumbs. Mutates the user
 * (taste, ratings, feedback); the caller saves.
 * @returns {{up: number, down: number, newUp: number, newDown: number}}
 */
async function sync(user, accessToken, helper, UserController) {
  const fb = { upId: null, downId: null, lastSyncAt: null, last: null, done: {}, ...(user.feedback || {}) };
  fb.done = { ...(fb.done || {}) };
  const lists = {};
  for (const kind of ['up', 'down']) {
    await ensure(helper, fb, kind, accessToken);
    let tracks = await readTracks(helper, fb[`${kind}Id`], accessToken);
    if (tracks === null) {
      // deleted in Spotify: start a fresh one next to the old state
      fb[`${kind}Id`] = null;
      await ensure(helper, fb, kind, accessToken);
      tracks = [];
    }
    lists[kind] = tracks;
  }

  const downIds = new Set(lists.down.map((t) => t.id));
  const stats = { up: lists.up.length, down: lists.down.length, newUp: 0, newDown: 0 };
  const apply = (track, r) => {
    if (fb.done[track.id] === r) return;
    // a song moved from one list to the other counts for the list it is in now
    UserController.applyRatingTo(user, track, r);
    delete fb.done[track.id];
    fb.done[track.id] = r;
    if (r === 1) stats.newUp += 1;
    else stats.newDown += 1;
  };
  lists.down.forEach((t) => apply(t, -1));
  lists.up.filter((t) => !downIds.has(t.id)).forEach((t) => apply(t, 1));

  const keep = Object.entries(fb.done).slice(-KEEP_DONE);
  fb.done = Object.fromEntries(keep);
  fb.lastSyncAt = new Date().toISOString();
  fb.last = stats;
  user.feedback = fb;
  logger.info({ event: 'feedback_synced', ...stats }, 'Synced Spotify feedback playlists');
  return stats;
}

module.exports = { sync, publicState, readTracks, NAMES };
