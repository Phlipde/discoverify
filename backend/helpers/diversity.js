// Variety rules for the recommendation list. Pure functions, no network.
//
// Why: ReccoBeats returns songs close to the seeds. Ranking by "how many seed
// lists contain it" favours the densest cluster, and a cut at the first 30 of
// that order can easily leave a handful of artists (or one scene) in the
// playlist. These helpers spread the list over seeds, artists and the label
// country (ISRC prefix, the only origin signal available without extra calls).
const { countryFromIsrc } = require('./country');

const DEFAULTS = { maxPerArtist: 2, maxCountryShare: 0.5 };
const CONSENSUS_SHARE = 0.25; // at most a quarter of the list is picked by agreement alone

/**
 * Order ids so every seed gets its turn: a few songs that several seeds agree
 * on first, then round robin over the per-seed lists, then the combined list.
 * @param {string[][]} seedLists  one ordered id list per seed
 * @param {string[]} [combined]   the mixed-seed list (fills the tail)
 * @returns {string[]}
 */
function balancedOrder(seedLists, combined = []) {
  const votes = new Map();
  seedLists.forEach((list) => new Set(list).forEach((id) => votes.set(id, (votes.get(id) || 0) + 1)));
  const total = new Set([...seedLists.flat(), ...combined]).size;
  const out = [];
  const seen = new Set();
  const push = (id) => {
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  };

  [...votes.entries()]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, Math.max(1, Math.floor(total * CONSENSUS_SHARE)))
    .forEach(([id]) => push(id));

  const longest = Math.max(0, ...seedLists.map((l) => l.length));
  for (let i = 0; i < longest; i += 1) {
    seedLists.forEach((list) => {
      if (i < list.length) push(list[i]);
    });
  }
  combined.forEach(push);
  return out;
}

/**
 * Seeds for ReccoBeats (max 5): at most two learned/extra seeds, the rest from
 * the user's own pick, so liked songs can't take over the whole seed list.
 * @param {string[]} base    seeds from the seed slots, in order
 * @param {string[]} extra   learned likes / ListenBrainz picks
 */
function mixSeeds(base, extra, total = 5, maxExtra = 2) {
  const out = [];
  [...new Set(extra)].slice(0, maxExtra).forEach((id) => out.push(id));
  [...new Set(base)].forEach((id) => {
    if (out.length < total && !out.includes(id)) out.push(id);
  });
  return out.slice(0, total);
}

/**
 * Reorders `ordered` so the first `size` songs respect the caps; songs that
 * would break a cap are moved behind the rest (backfill), never dropped.
 * Order inside each group is kept, so earlier ranking still counts.
 * @returns {{list: object[], deferred: number}}
 */
function diversify(ordered, size, options = {}) {
  const { maxPerArtist, maxCountryShare } = { ...DEFAULTS, ...options };
  const perArtist = new Map();
  const perCountry = new Map();
  const countryCap = Math.max(1, Math.ceil(size * maxCountryShare));
  const head = [];
  const tail = [];
  for (const t of ordered) {
    if (head.length >= size) {
      tail.push(t);
      continue;
    }
    const ids = (t.artists || []).map((a) => a.id).filter(Boolean);
    const country = countryFromIsrc(t);
    const artistFull = ids.some((id) => (perArtist.get(id) || 0) >= maxPerArtist);
    const countryFull = country && (perCountry.get(country) || 0) >= countryCap;
    if (artistFull || countryFull) {
      tail.push(t);
      continue;
    }
    ids.forEach((id) => perArtist.set(id, (perArtist.get(id) || 0) + 1));
    if (country) perCountry.set(country, (perCountry.get(country) || 0) + 1);
    head.push(t);
  }
  // the deferred songs follow in their old order, after the diverse head
  return { list: [...head, ...tail], deferred: tail.length };
}

module.exports = { balancedOrder, mixSeeds, diversify, DEFAULTS };
