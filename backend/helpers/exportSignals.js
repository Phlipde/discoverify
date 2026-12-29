// Listening history from the Spotify data download (spotifyExport.getSignals)
// as optional input for the daily mix. Everything here fails soft: without an
// import, or when anything goes wrong, the mix simply has no history.
const logger = require('./logger');

const norm = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

function load(userKey, getSignals) {
  try {
    const fn = getSignals || require('./spotifyExport').getSignals; // eslint-disable-line global-require
    const sig = fn(userKey, { limit: 50 });
    return sig && sig.stats && sig.stats.plays ? sig : null;
  } catch (e) {
    logger.warn({ event: 'export_signals_failed', err: e.message }, 'Could not read the imported listening history');
    return null;
  }
}

const idsOf = (list) => (list || []).map((x) => x && x.trackId).filter(Boolean);

/**
 * @returns {{topTracks: string[], rediscover: string[], skippedArtists: Set<string>} | null}
 *  Spotify track ids by decayed play count, forgotten favourites, and names
 *  (normalised) of artists you skip almost every time.
 */
function forMix(userKey, getSignals) {
  const sig = load(userKey, getSignals);
  if (!sig) return null;
  return {
    topTracks: idsOf(sig.topTracks),
    rediscover: idsOf(sig.rediscover),
    skippedArtists: new Set((sig.skippedArtists || []).map((a) => norm(a.artist)).filter(Boolean)),
  };
}

/** Drop songs of artists the history says you skip. @returns {{kept, dropped}} */
function dropSkipped(tracks, skipped) {
  if (!skipped || !skipped.size) return { kept: tracks, dropped: [] };
  const kept = [];
  const dropped = [];
  tracks.forEach((t) => {
    if ((t.artists || []).some((a) => skipped.has(norm(a.name)))) {
      dropped.push({ track: t, reason: 'artist you mostly skip (your listening history)' });
    } else kept.push(t);
  });
  return { kept, dropped };
}

module.exports = { forMix, dropSkipped, norm };
