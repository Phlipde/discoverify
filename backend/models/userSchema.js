const { makeModel } = require('../helpers/db');
const { DEFAULT_BLOCKED_GENRES } = require('../helpers/trackFilter');
const { emptyTaste } = require('../helpers/taste');

// Fields: userId (encrypted Spotify user id), refreshToken, playlistId,
// lastUpdated, playlistOptions, filters, flaggedArtists, recentTracks,
// recentlyBlocked.
const defaults = () => ({
  playlistOptions: {
    seeds: ['ST', 'ST', 'MT', 'MT', 'MT'],
    acousticness: [10, 90],
    danceability: [10, 90],
    energy: [10, 90],
    instrumentalness: [10, 90],
    popularity: [50, 100],
    valence: [10, 90],
  },
  filters: {
    // [{ id, name }]
    blockedArtists: [],
    blockedGenres: [...DEFAULT_BLOCKED_GENRES],
    // "always keep" rules, the counterpart of the never-lists (helpers/rules.js):
    // a song with one of these artists/genres is kept despite softer rules.
    // artistCountries = artist home country (MusicBrainz) that counts as "yours".
    allow: { artists: [], genres: [], artistCountries: [] },
    blockAudiobookPatterns: true,
    // 0 = no limit
    maxDurationMinutes: 0,
    // Only keep songs in these languages (ISO 639-1 codes). Detection is best
    // effort, see helpers/language.js.
    language: {
      enabled: false,
      // always keep these; with `exclusive` also "only these"
      allowed: [],
      exclusive: false,
      // languages to always leave out (works with or without `allowed`)
      blocked: [],
      // what to do with songs whose language could not be found out
      unknown: 'keep',
      useLyrics: true,
      useMusicBrainz: true,
      maxLookups: 40,
    },
    // Label country from the ISRC prefix (the label's, not the artist's!).
    // blocked = leave out, allowed = always keep, exclusive = only the allowed ones.
    country: { enabled: false, blocked: [], allowed: [], exclusive: false },
    // Leave out Indian music / push Turkish music back; see helpers/regions.js
    regions: { indian: 'off', turkish: 'off' },
    // Leave out songs far from what you listen to (profile from your top,
    // saved and recent artists), see helpers/tasteFit.js
    tasteFit: {
      enabled: true,
      strictness: 'normal',
      surprise: 10,
      extraCountries: [],
      removedCountries: [],
      extraGenres: [],
      removedGenres: [],
    },
    ai: {
      heuristics: false,
      // 'flag' = only list the artist for review, 'block' = also keep it out
      heuristicAction: 'flag',
      heuristicReleaseThreshold: 12,
    },
  },
  // Artists the AI heuristic thinks are suspicious: [{ id, name, reason, flaggedAt }]
  flaggedArtists: [],
  // What went into the last playlist, and what the filters kept out
  recentTracks: [],
  recentlyBlocked: [],
  lastRun: null,
  // where the seeds come from: { type: 'top' | 'playlist', playlistId }
  seedSource: { type: 'top', playlistId: null },
  // 0 = artists you know, 100 = only new artists
  discovery: 50,
  features: {
    // never suggest a track twice
    noRepeat: true,
    // learn from plays and likes of the last playlist
    learning: true,
    // 'daily' | 'weekly' | 'off'
    archive: 'daily',
    // new releases of artists you like get a slot in the main playlist
    releaseRadar: true,
    // mood playlists (Focus, Gym, ...) on a button press; off by default
    moods: false,
    // lesser-known album tracks of artists you like; share = % of the playlist (10-60)
    deepCuts: { enabled: false, share: 30 },
    // Gemini suggests extra songs (needs the server's GEMINI_API_KEY); count 10-50
    geminiCurator: { enabled: false, count: 30 },
    // Gemini as last-step editor of the daily list; wishes = free text (max 500 chars)
    aiEditor: { enabled: false, wishes: '' },
    // keep the listening history up to date from recently-played (hourly)
    historySync: true,
  },
  // thumbs from the app: { trackId: { r: 1|-1, at, name, artists } }
  ratings: {},
  // "more like this" playlist: { playlistId, seed, builtAt, count }
  bonus: { playlistId: null },
  // mood playlists: { [moodId]: { playlistId, builtAt, count } }
  moods: {},
  // weekly mail with the week's discoveries: { enabled, address, day (0 = Sunday), lastSentAt }
  mail: { enabled: false, address: '', day: 0, lastSentAt: null },
  // ListenBrainz: token is stored encrypted (helpers/secretBox) and never sent out
  listenbrainz: { username: '', token: '', useAsSeed: false },
  taste: emptyTaste(),
  // Spotify feedback playlists: { upId, downId, lastSyncAt, last: {up, down, newUp, newDown}, done: { trackId: 1|-1 } }
  feedback: { upId: null, downId: null, lastSyncAt: null, last: null, done: {} },
  archive: { playlistId: null, lastArchivedAt: null, lastCount: 0 },
  // [{ id, name, playlistId, playlistOptions, recentTracks, recentlyBlocked, lastRun }]
  extraPlaylists: [],
});

const User = makeModel({
  table: 'users',
  keyField: 'userId',
  defaults,
  dateFields: ['lastUpdated', 'flaggedAt', 'lastSentAt'],
});

User.defaultsFn = defaults;
module.exports = User;
