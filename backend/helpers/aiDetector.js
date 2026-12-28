// Best-effort signals for AI-generated music. None of these is reliable on its
// own; see readme "Filters" section.
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Heuristic: an artist with no genre tags (MusicBrainz) that released a lot of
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

module.exports = {
  countRecentReleases,
  isHeuristicSuspicious,
};
