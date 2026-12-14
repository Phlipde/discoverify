// Best-effort signals for AI-generated music. None of these is reliable on its
// own; see readme "Filters" section.
const fetch = require('node-fetch');
const logger = require('./logger');

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Heuristic: an artist with no genre tags on Spotify that released a lot of
 * albums/singles in the last 12 months. Mass-uploaded AI catalogues often look
 * like this, but so do some prolific real artists, so the default action for
 * this signal is "flag for review", not "block".
 */
function countRecentReleases(albums, now = Date.now()) {
  return (albums || []).filter((a) => {
    const date = Date.parse(a.release_date);
    return !Number.isNaN(date) && now - date <= 365 * DAY_MS;
  }).length;
}

function isHeuristicSuspicious(genres, releasesLastYear, threshold) {
  return (genres || []).length === 0 && releasesLastYear >= threshold;
}

/**
 * Deezer labels fully AI-generated albums in its apps. Whether that label is
 * exposed in the public API is NOT confirmed, so this check looks for any
 * AI-looking boolean field on the track and album JSON. Run
 * `yarn probe:deezer <ISRC>` against a track you know Deezer labels as AI to see
 * what the API really returns, then tighten AI_FIELD_PATTERN.
 */
const AI_FIELD_PATTERN = /(^|_)(ai|ai_generated|is_ai|ai_content|generated_by_ai)($|_)/i;

function findAiFlag(obj) {
  if (!obj || typeof obj !== 'object') return false;
  return Object.entries(obj).some(
    ([key, value]) =>
      AI_FIELD_PATTERN.test(key) && (value === true || value === 1 || value === '1')
  );
}

async function deezerJson(url) {
  const res = await fetch(url, { timeout: 10000 });
  if (!res.ok) return null;
  const json = await res.json();
  return json && !json.error ? json : null;
}

async function deezerTrackByIsrc(isrc) {
  if (!isrc) return { track: null, album: null };
  const track = await deezerJson(
    `https://api.deezer.com/track/isrc:${encodeURIComponent(isrc)}`
  );
  if (!track) return { track: null, album: null };
  const album =
    track.album && track.album.id
      ? await deezerJson(`https://api.deezer.com/album/${track.album.id}`)
      : null;
  return { track, album };
}

/** @returns {Promise<boolean|null>} true/false, or null when Deezer had no match or failed */
async function checkDeezer(isrc) {
  try {
    const { track, album } = await deezerTrackByIsrc(isrc);
    if (!track) return null;
    return findAiFlag(track) || findAiFlag(album);
  } catch (err) {
    logger.warn({ event: 'deezer_check_failed', isrc, err: err.message }, 'Deezer check failed');
    return null;
  }
}

module.exports = {
  checkDeezer,
  countRecentReleases,
  deezerTrackByIsrc,
  findAiFlag,
  isHeuristicSuspicious,
};
