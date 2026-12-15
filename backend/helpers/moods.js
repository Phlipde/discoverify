// One-off mood playlists (Focus, Gym, ...): the normal seeds and filters, but
// with a mood's slider preset instead of the user's own sound settings.
// Written to a separate "Discover Daily Mood: <Label>" playlist per mood that
// is created once and replaced on every press.
const logger = require('./logger');
const history = require('./historyStore');

// Ranges are 0-100. recommendations.featureTargets() only sends a slider that
// is narrower than the default 10-90 window (it then aims at the midpoint), so
// every preset range here is deliberately narrow (width 60 or less).
const MOODS = {
  focus: {
    id: 'focus',
    label: 'Focus',
    description: 'Calm, mostly instrumental music that stays out of the way while you work.',
    playlistOptions: {
      energy: [25, 55],
      instrumentalness: [60, 100],
      valence: [25, 55],
      danceability: [20, 55],
      acousticness: [30, 80],
    },
  },
  gym: {
    id: 'gym',
    label: 'Gym',
    description: 'High energy, driving beats and a positive mood to push through the last rep.',
    playlistOptions: {
      energy: [75, 100],
      danceability: [65, 95],
      valence: [55, 95],
      acousticness: [0, 25],
      instrumentalness: [0, 30],
    },
  },
  chill: {
    id: 'chill',
    label: 'Chill',
    description: 'Laid-back and warm: low energy, acoustic textures, easy listening.',
    playlistOptions: {
      energy: [10, 45],
      acousticness: [55, 100],
      danceability: [30, 65],
      valence: [30, 65],
      instrumentalness: [0, 50],
    },
  },
  party: {
    id: 'party',
    label: 'Party',
    description: 'Danceable, loud and cheerful songs for a good night.',
    playlistOptions: {
      danceability: [70, 100],
      energy: [65, 100],
      valence: [60, 100],
      acousticness: [0, 30],
      instrumentalness: [0, 20],
    },
  },
  sleep: {
    id: 'sleep',
    label: 'Sleep',
    description: 'Very quiet, slow and gentle: soft acoustic and instrumental pieces to wind down.',
    playlistOptions: {
      energy: [0, 25],
      valence: [0, 35],
      acousticness: [70, 100],
      instrumentalness: [60, 100],
      danceability: [0, 40],
    },
  },
};

const MOOD_IDS = Object.keys(MOODS);
const SIZE = 30;

/** Public view of the moods (for the UI). */
function listMoods() {
  return MOOD_IDS.map((id) => ({
    id,
    label: MOODS[id].label,
    description: MOODS[id].description,
    playlistOptions: MOODS[id].playlistOptions,
  }));
}

function playlistName(mood) {
  return `Discover Daily Mood: ${mood.label}`;
}

/** The user's options with the mood's sliders on top (seeds and popularity stay). */
function moodOptions(user, mood) {
  return { ...user.playlistOptions, ...mood.playlistOptions };
}

/**
 * Builds (or rebuilds) one mood playlist.
 * @param {object} user   user model instance
 * @param {string} userId decrypted Spotify user id
 * @param {string} moodId key of MOODS
 * @param {string} accessToken
 * @param {function(string)} setProgress
 * @param {object} [opts] { dryRun: true skips all writes (Spotify, history, user) }
 * @returns {Promise<{mood, playlistId, builtAt, count, tracks, url}>}
 */
async function buildMood(user, userId, moodId, accessToken, setProgress = () => {}, opts = {}) {
  const mood = MOODS[moodId];
  if (!mood) throw new Error('Unknown mood');
  // required here, not on top: spotifyHelper is big and loads lots of modules
  const SpotifyHelper = require('./spotifyHelper');

  const options = moodOptions(user, mood);
  const profileKey = `mood:${moodId}`;
  // a stand-in profile: own options, the user's seed source and discovery
  const target = {
    playlistOptions: options,
    seedSource: user.seedSource,
    discovery: user.discovery,
  };

  setProgress('Seeds werden ermittelt');
  const seeds = await SpotifyHelper.seedsFor(user, options, accessToken, target);

  const stored = (user.moods || {})[moodId] || {};
  setProgress('Playlist wird geladen');
  let playlist = opts.dryRun ? null : await SpotifyHelper.getPlaylist(userId, stored.playlistId, accessToken);
  const inPlaylist = playlist ? SpotifyHelper.getPlaylistTrackIds(playlist) : new Set();

  setProgress(`${mood.label}: Empfehlungen werden gesucht und gefiltert`);
  const uris = await SpotifyHelper.getTracks(
    user,
    userId,
    inPlaylist,
    seeds,
    accessToken,
    { key: profileKey, name: playlistName(mood), target },
    new Set(),
    true // dry run inside getTracks: history is recorded below, once the playlist is written
  );
  const tracks = target.recentTracks || [];
  const result = {
    mood: moodId,
    count: uris.length,
    tracks,
    builtAt: Date.now(),
    playlistId: stored.playlistId || null,
    url: null,
  };
  if (opts.dryRun) return result;
  if (!uris.length) throw new Error('No matching songs found. Try again later.');

  setProgress('Playlist wird geschrieben');
  if (!playlist) {
    playlist = await SpotifyHelper.createNamedPlaylist(
      playlistName(mood),
      `${mood.description} Built by Discoverify.`,
      accessToken
    );
  }
  await SpotifyHelper.updatePlaylistTracks(playlist.id, uris, accessToken);
  history.record(
    user.userId,
    profileKey,
    tracks.map((t) => ({ ...t, uri: `spotify:track:${t.id}` }))
  );

  user.moods = {
    ...(user.moods || {}),
    [moodId]: { playlistId: playlist.id, builtAt: result.builtAt, count: uris.length },
  };
  await user.save();
  logger.info({ event: 'mood_built', userId, mood: moodId, count: uris.length }, `Built mood playlist "${mood.label}"`);
  return {
    ...result,
    playlistId: playlist.id,
    url: `https://open.spotify.com/playlist/${playlist.id}`,
  };
}

module.exports = { MOODS, MOOD_IDS, SIZE, listMoods, playlistName, moodOptions, buildMood };
