/* eslint-disable no-restricted-syntax */
const { checkLanguage, languageAllowed } = require('./language');
const { checkCountry, countryAllowed } = require('./country');
const rules = require('./rules');
// Pure filtering rules for candidate tracks. No network calls in here, so
// everything can be unit tested (see backend/test/trackFilter.test.js).

const DEFAULT_BLOCKED_GENRES = [
  'hörspiel',
  'hörbuch',
  'kinderhörspiel',
  'audiobook',
  'audio drama',
  'spoken word',
  'lesung',
];

// Album names that almost only ever belong to audiobooks / radio plays.
const AUDIOBOOK_ALBUM_PATTERNS = [
  /h[oö]rbuch/i,
  /h[oö]rspiel/i,
  /audiobook/i,
  /ungek[uü]rzt/i,
  /unabridged/i,
  /\blesung\b/i,
];

// Track names like "Kapitel 12", "Kapitel 3.2 - ...", "Chapter 4", "Folge 7",
// "Teil 41 - Die drei ...", "Track 07". "Part 2" is left out on purpose:
// plenty of real songs are called "... Part 2".
const AUDIOBOOK_TITLE_PATTERNS = [
  /\bkapitel\s*\d+/i,
  /\bchapter\s*\d+/i,
  /\bfolge\s*\d+/i,
  /\bteil\s*\d+(\.\d+)?\s*[-–:]/i,
  /^track\s*\d+$/i,
];

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .trim();
}

function genreMatches(genres, blockedGenres) {
  const normalizedGenres = (genres || []).map(normalize);
  for (const blocked of blockedGenres || []) {
    const needle = normalize(blocked);
    if (needle && normalizedGenres.some((g) => g.includes(needle))) {
      return blocked;
    }
  }
  return null;
}

function looksLikeAudiobook(track) {
  const albumName = track.album && track.album.name;
  if (albumName && AUDIOBOOK_ALBUM_PATTERNS.some((re) => re.test(albumName))) {
    return `album name "${albumName}"`;
  }
  if (AUDIOBOOK_TITLE_PATTERNS.some((re) => re.test(track.name || ''))) {
    return `track name "${track.name}"`;
  }
  return null;
}

/**
 * Decide whether a track may go into the playlist.
 *
 * @param {object} track    Spotify track object (id, name, artists, album, duration_ms)
 * @param {object} filters  user.filters
 * @param {object} context  { artistGenres: Map<artistId, string[]>, aiArtistIds: Set<artistId> }
 * @returns {{ blocked: boolean, reason?: string }}
 */
function checkTrack(track, filters, context = {}) {
  const f = rules.normalize(filters);
  const artists = track.artists || [];
  const blockedArtistIds = new Set(
    (f.blockedArtists || []).map((a) => a.id)
  );
  // an "always" artist is kept despite every softer rule (see rules.js)
  const artistKept = rules.artistAllowed(track, f.allow);

  for (const artist of artists) {
    if (blockedArtistIds.has(artist.id)) {
      return { blocked: true, reason: `blocked artist ${artist.name}` };
    }
    if (!artistKept && context.aiArtistIds && context.aiArtistIds.has(artist.id)) {
      return { blocked: true, reason: `AI-flagged artist ${artist.name}` };
    }
  }

  // an "always" genre on one of the artists keeps the song, too
  let genreKept = false;
  if (context.artistGenres) {
    genreKept = artists.some((a) => rules.allowedGenreHit(context.artistGenres.get(a.id), f.allow.genres));
  }

  if (!artistKept && f.blockedGenres && f.blockedGenres.length && context.artistGenres) {
    for (const artist of artists) {
      const genres = context.artistGenres.get(artist.id);
      const hit = genreMatches(genres, f.blockedGenres);
      if (hit && !rules.genreOverruled(hit, genres, f.allow.genres)) {
        return {
          blocked: true,
          reason: `genre "${hit}" (artist ${artist.name})`,
        };
      }
    }
  }

  if (f.blockAudiobookPatterns !== false) {
    const hit = looksLikeAudiobook(track);
    if (hit) return { blocked: true, reason: `audiobook pattern: ${hit}` };
  }

  const kept = artistKept || genreKept;
  let exempt = kept;

  if (!kept && f.country) {
    const why = checkCountry(track, f.country);
    if (why) return { blocked: true, reason: why };
    if (countryAllowed(track, f.country)) exempt = true;
  }

  if (!kept && f.language && context.languages) {
    const info = context.languages.get(track.id);
    const why = checkLanguage(info, f.language);
    if (why) return { blocked: true, reason: why };
    if (languageAllowed(info, f.language)) exempt = true;
  }

  if (f.maxDurationMinutes && track.duration_ms) {
    if (track.duration_ms > f.maxDurationMinutes * 60 * 1000) {
      return {
        blocked: true,
        reason: `longer than ${f.maxDurationMinutes} min`,
      };
    }
  }

  return { blocked: false, exempt };
}

module.exports = {
  DEFAULT_BLOCKED_GENRES,
  checkTrack,
  genreMatches,
  looksLikeAudiobook,
  normalize,
};
