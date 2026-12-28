// Seeds that fit together. Picking 5 random top songs gives a list of songs
// that are each close to *one* seed but have nothing to do with each other
// (rock, Turkish pop, rap in one playlist). Here one anchor song is chosen at
// random and the seeds are its closest neighbours by audio features, so a
// day's list stays in one corner of the user's taste; the next day another
// anchor gives another corner.
// Features come from ReccoBeats (audioFeatures.js, cached in SQLite), never
// from Spotify. Without features this does nothing and the caller keeps its
// random seeds.
const { getFeatures: realGetFeatures } = require('./audioFeatures');
const alerts = require('./alerts');

const DIMS = [
  ['energy', 1],
  ['danceability', 1],
  ['valence', 1],
  ['acousticness', 1],
  ['instrumentalness', 0.7],
  ['tempo', 1, 200], // scaled to roughly 0..1
];

function distance(a, b) {
  let sum = 0;
  let n = 0;
  for (const [key, weight, scale = 1] of DIMS) {
    if (typeof a[key] !== 'number' || typeof b[key] !== 'number') continue;
    sum += weight * (((a[key] - b[key]) / scale) ** 2);
    n += 1;
  }
  return n >= 3 ? Math.sqrt(sum / n) : null;
}

function sample(list, n, rng) {
  const copy = [...list];
  const out = [];
  while (copy.length && out.length < n) out.push(copy.splice(Math.floor(rng() * copy.length), 1)[0]);
  return out;
}

/**
 * @param {string[]} pool  Spotify track ids to choose from
 * @param {number} want    seeds wanted (anchor included)
 * @param {object} [opts]  { getFeatures, rng, probe: how many pool songs to look up, near: choose among this many nearest }
 * @returns {Promise<string[]>} [] when too few songs have features
 */
async function pickCluster(pool, want = 5, opts = {}) {
  const { getFeatures = realGetFeatures, rng = Math.random, probe = 14, near = want + 2 } = opts;
  const ids = [...new Set(pool.filter(Boolean))];
  if (ids.length < want) return [];
  const known = [];
  let misses = 0;
  for (const id of sample(ids, probe, rng)) {
    const f = await getFeatures(id);
    if (f) known.push({ id, f });
    else misses += 1;
    if (!known.length && misses >= 4) break; // ReccoBeats down: don't wait for all of them
  }
  if (known.length < want) {
    if (misses > 0) alerts.featuresMissing('seeds'); // random seeds today
    return [];
  }
  alerts.featuresOk('seeds');
  const anchor = known[Math.floor(rng() * known.length)];
  const ranked = known
    .filter((k) => k !== anchor)
    .map((k) => ({ id: k.id, d: distance(anchor.f, k.f) }))
    .filter((k) => k.d !== null)
    .sort((a, b) => a.d - b.d)
    .slice(0, near);
  if (ranked.length < want - 1) return [];
  return [anchor.id, ...sample(ranked, want - 1, rng).map((k) => k.id)];
}

module.exports = { pickCluster, distance };
