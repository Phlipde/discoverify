// Data behind the song card: track basics from what we already know (current
// playlist, blocked list, history) topped up from Spotify, plus audio features.
const { getFeatures } = require('./audioFeatures');
const { loadTracks } = require('./recommendations');
const { profilesOf } = require('./profiles');
const historyStore = require('./historyStore');
const logger = require('./logger');

function known(user, trackId) {
  let found = null;
  for (const p of profilesOf(user, 'Discover Daily')) {
    const hit = [...(p.target.recentTracks || []), ...(p.target.recentlyBlocked || [])]
      .find((t) => t && t.id === trackId);
    if (hit) { found = { ...hit, profile: p.name, current: (p.target.recentTracks || []).some((t) => t && t.id === trackId), lastRun: p.target.lastRun }; break; }
  }
  return found;
}

function fromSpotify(t) {
  const imgs = (t.album && t.album.images) || [];
  const year = t.album && /^\d{4}/.test(t.album.release_date || '') ? Number(t.album.release_date.slice(0, 4)) : undefined;
  return {
    id: t.id,
    name: t.name,
    album: t.album ? t.album.name : undefined,
    image: (imgs[0] && imgs[0].url) || undefined,
    artists: (t.artists || []).map((a) => ({ id: a.id, name: a.name })),
    year,
    durationMs: typeof t.duration_ms === 'number' ? t.duration_ms : undefined,
  };
}

const day = (ms) => new Date(ms).toISOString().slice(0, 10);

async function songInfo(user, trackId, accessToken) {
  const local = known(user, trackId);
  const hist = historyStore.find(user.userId, trackId);
  let remote = null;
  try {
    const [t] = await loadTracks([trackId], accessToken);
    if (t) remote = fromSpotify(t);
  } catch (e) {
    logger.warn({ event: 'song_info_track', err: e.message }, 'Song card: Spotify track lookup failed');
  }
  const base = { id: trackId, ...(hist || {}), ...(local || {}) };
  // local data wins for name/artists/cover; Spotify fills the gaps (year, duration)
  const merged = { ...(remote || {}), ...Object.fromEntries(Object.entries(base).filter(([, v]) => v !== undefined)) };

  const why = [];
  if (local && local.current) why.push(`In your current ${local.profile || 'Discover Daily'} playlist`);
  if (local && !local.current) why.push('Left out of the last update');
  if (local && local.lastRun && local.current) why.push(`Part of the update from ${day(local.lastRun.at)}`);
  const row = historyStore.recent(user.userId, 5000).find((r) => r.id === trackId);
  if (row) why.push(`First suggested on ${day(row.suggestedAt)}`);
  const score = merged.artists && user.taste && user.taste.artistScores
    ? merged.artists.map((a) => user.taste.artistScores[a.id]).find((s) => typeof s === 'number')
    : undefined;
  if (typeof score === 'number') why.push(`Artist learning score: ${score > 0 ? '+' : ''}${score}`);
  const rating = user.ratings && user.ratings[trackId];
  const r = rating && typeof rating === 'object' ? rating.r : rating;
  if (r) why.push(r > 0 ? 'You gave this song a thumbs up' : 'You gave this song a thumbs down');

  return { track: merged, features: await getFeatures(trackId), why };
}

module.exports = { songInfo };
