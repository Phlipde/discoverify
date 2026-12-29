/* eslint-disable no-await-in-loop, no-restricted-syntax */
// Daily mix: instead of one recommendation run from a fixed seed set, the
// playlist is blended from several sources, and the seeds rotate every day:
//   saved   songs from playlists you picked (e.g. old Discover Weekly picks)
//   recent  recommendations seeded by what you played lately
//   top     recommendations seeded by a daily rotating pick of your top songs
//   revisit recommendations seeded by songs of your saved playlists
// Spotify's own algorithmic playlists (Discover Weekly, Daily Mix) and the
// search history are not available to apps like this one, so they are not
// sources. Everything is picked with a generator seeded by user and date: the
// same day always gives the same mix (previews match the real run), a new day
// gives a different one.
const crypto = require('node:crypto');
const { limitedFetch: fetch, withFeature } = require('./spotifyLimiter');
const logger = require('./logger');
const history = require('./historyStore');
const exportSignals = require('./exportSignals');
const mixStats = require('./mixStats');
const { distance } = require('./seedCluster');
const alerts = require('./alerts');
const { getFeatures: realGetFeatures } = require('./audioFeatures');

const SLOTS = 30; // playlist size
const BUFFER = 1.4; // candidates per slot, filters drop some
const SEEDS_PER_SOURCE = 5;
const RECENT_TTL_MS = 3 * 3600 * 1000;
const TOP_TTL_MS = 12 * 3600 * 1000;
const MAX_PLAYLISTS = 3;
const PROBE = { recent: 10, top: 10, saved: 20, history: 10 }; // songs per source looked up for the day's corner
const MAX_DISTANCE = 0.3; // beyond this a song is not in the anchor's corner (features are 0..1)
const KEEP_SAVED = 10; // saved songs nearest to the day's corner that go into the mix

const SOURCE_KEYS = ['saved', 'recent', 'top', 'revisit', 'history', 'rediscover'];
const DEFAULT_SAVED_SHARE = 25;
// shares of the non-saved part
const REC_WEIGHTS = { recent: 35, top: 35, revisit: 30, history: 30 };
const REDISCOVER_SLOTS = 4; // forgotten favourites per day, direct

function clampShare(v) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return DEFAULT_SAVED_SHARE;
  return Math.max(10, Math.min(60, n));
}

function sanitize(input) {
  const ids = Array.isArray(input && input.playlists)
    ? [...new Set(input.playlists.filter((x) => typeof x === 'string' && /^[A-Za-z0-9]{10,40}$/.test(x)))]
    : [];
  return {
    enabled: !!(input && input.enabled),
    playlists: ids.slice(0, MAX_PLAYLISTS),
    savedShare: clampShare(input && input.savedShare),
    useHistory: !(input && input.useHistory === false),
    weighting: !(input && input.weighting === false),
    sources: Object.fromEntries(
      SOURCE_KEYS.map((k) => [k, !(input && input.sources && input.sources[k] === false)])
    ),
  };
}

function dayKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

/** Small seeded generator: same user + day + salt, same sequence. */
function rngFor(userId, now, salt = '') {
  const h = crypto.createHash('sha256').update(`${userId}|${dayKey(now)}|${salt}`).digest();
  let a = h.readUInt32LE(0);
  return () => {
    a = (a + 0x6d2b79f5) | 0; // eslint-disable-line no-bitwise
    let t = Math.imul(a ^ (a >>> 15), 1 | a); // eslint-disable-line no-bitwise
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; // eslint-disable-line no-bitwise
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296; // eslint-disable-line no-bitwise
  };
}

function shuffle(list, rng) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Slots per source: saved gets its share, the rest is split by REC_WEIGHTS,
 * optionally scaled by how well each source worked (mixStats.factors).
 */
function allocate(available, savedShare, slots = SLOTS, factors = {}) {
  const out = {};
  const hasSaved = available.includes('saved');
  const recs = available.filter((s) => s !== 'saved' && s !== 'rediscover');
  let left = slots;
  if (available.includes('rediscover')) {
    out.rediscover = recs.length || hasSaved ? Math.min(REDISCOVER_SLOTS, Math.round(slots / 6)) : slots;
    left -= out.rediscover;
  }
  if (hasSaved) {
    out.saved = recs.length ? Math.round((slots * savedShare) / 100) : left;
    left -= out.saved;
  }
  const share = recs.length ? mixStats.shares(Object.fromEntries(recs.map((s) => [s, REC_WEIGHTS[s]])), factors) : {};
  let given = 0;
  recs.forEach((s, i) => {
    out[s] = i === recs.length - 1 ? left - given : Math.round(left * share[s]);
    given += out[s];
  });
  Object.keys(out).forEach((k) => { out[k] = Math.ceil(Math.max(0, out[k]) * BUFFER); });
  return out;
}

/** Weighted round-robin so every source appears all the way through the list. */
function interleave(lists, counts) {
  const queues = Object.keys(lists).map((k) => ({ k, left: lists[k].slice(0, counts[k] || 0), w: counts[k] || 0 }));
  const out = [];
  const seen = new Set();
  const credit = new Map(queues.map((q) => [q.k, 0]));
  while (queues.some((q) => q.left.length)) {
    queues.forEach((q) => credit.set(q.k, credit.get(q.k) + q.w));
    const q = queues.filter((x) => x.left.length).sort((a, b) => credit.get(b.k) - credit.get(a.k))[0];
    credit.set(q.k, credit.get(q.k) - queues.reduce((n, x) => n + (x.left.length ? x.w : 0), 0));
    const entry = q.left.shift();
    if (!seen.has(entry.id)) {
      seen.add(entry.id);
      out.push(entry);
    }
  }
  return out;
}

// ---- Spotify reads, cached so a day of previews costs a handful of calls ----
const cache = new Map(); // key -> { at, value }
function cached(key, ttl, now) {
  const hit = cache.get(key);
  return hit && now - hit.at < ttl ? hit.value : undefined;
}
function remember(key, value, now) {
  if (cache.size >= 200) cache.delete(cache.keys().next().value);
  cache.set(key, { at: now, value });
}

async function getJson(url, accessToken) {
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) {
      logger.warn({ event: 'dailymix_http', status: res.status }, 'Daily mix request failed');
      return null;
    }
    return await res.json();
  } catch (e) {
    logger.warn({ event: 'dailymix_failed', err: e.message }, 'Daily mix request failed');
    return null;
  }
}

/** Last played songs, one entry per song: [{id, artistId}] (1 request / 3 h). */
async function recentlyPlayed(user, accessToken, now = Date.now()) {
  const key = `recent:${user.userId}`;
  const hit = cached(key, RECENT_TTL_MS, now);
  if (hit) return hit;
  const body = await getJson('https://api.spotify.com/v1/me/player/recently-played?limit=50', accessToken);
  if (!body) return [];
  const seen = new Set();
  const list = ((body && body.items) || [])
    .map((i) => i && i.track)
    .filter((t) => t && t.id && !seen.has(t.id) && seen.add(t.id))
    .map((t) => ({ id: t.id, artistId: t.artists && t.artists[0] && t.artists[0].id, artistName: t.artists && t.artists[0] && t.artists[0].name }));
  remember(key, list, now);
  return list;
}

/** Top songs of all three time ranges (3 requests / 12 h). */
async function topTracks(user, accessToken, now = Date.now()) {
  const key = `top:${user.userId}`;
  const hit = cached(key, TOP_TTL_MS, now);
  if (hit) return hit;
  const list = [];
  const seen = new Set();
  for (const range of ['short_term', 'medium_term', 'long_term']) {
    const body = await getJson(`https://api.spotify.com/v1/me/top/tracks?limit=20&time_range=${range}`, accessToken);
    ((body && body.items) || []).forEach((t) => {
      if (t && t.id && !seen.has(t.id)) {
        seen.add(t.id);
        list.push({ id: t.id, artistId: t.artists && t.artists[0] && t.artists[0].id, artistName: t.artists && t.artists[0] && t.artists[0].name });
      }
    });
  }
  if (list.length) remember(key, list, now);
  return list;
}

/**
 * Songs of a playlist of yours, with the full track objects the playlist
 * already contains (so they need no extra lookup). One request when the
 * playlist is unchanged (snapshot id), up to four otherwise.
 */
async function playlistTracks(playlistId, accessToken, now = Date.now()) {
  const snap = await getJson(`https://api.spotify.com/v1/playlists/${playlistId}?fields=snapshot_id`, accessToken);
  const snapshotId = snap && snap.snapshot_id;
  const key = `pl:${playlistId}`;
  const hit = cache.get(key);
  if (hit && snapshotId && hit.value.snapshotId === snapshotId) return hit.value.tracks;
  const tracks = [];
  let page = await getJson(`https://api.spotify.com/v1/playlists/${playlistId}/items?limit=100`, accessToken);
  for (let i = 0; i < 4 && page && Array.isArray(page.items); i += 1) {
    page.items.forEach((x) => {
      const t = x && (x.item || x.track);
      if (t && t.id && (!t.type || t.type === 'track') && !t.is_local) tracks.push(t);
    });
    page = page.next ? await getJson(page.next, accessToken) : null;
  }
  if (snapshotId && tracks.length) remember(key, { snapshotId, tracks }, now);
  return tracks;
}

function distinctArtists(list, rng, n) {
  const seenArtist = new Set();
  const out = [];
  for (const t of shuffle(list, rng)) {
    const a = t.artistId || t.id;
    if (!seenArtist.has(a)) {
      seenArtist.add(a);
      out.push(t.id);
    }
    if (out.length >= n) break;
  }
  return out;
}

/**
 * One corner of the taste for the whole day. A random anchor song is chosen
 * from a sample of all sources; every source then uses the songs closest to
 * that anchor as its seeds (and the saved list keeps only its nearest songs),
 * so the day's mix does not jump between unrelated styles. Same idea as
 * seedCluster.pickCluster, but across several sources. Features come from
 * ReccoBeats; null when too few songs have them (callers keep random seeds).
 * @param {Object<string, {id: string}[]>} pools  source -> songs
 */
async function dayCorner(pools, rng, getFeatures = realGetFeatures) {
  const known = [];
  let totalMisses = 0;
  for (const [src, list] of Object.entries(pools)) {
    let misses = 0;
    const picked = shuffle(list, rng).slice(0, PROBE[src] || 10);
    for (const t of picked) {
      const f = await getFeatures(t.id);
      if (f) known.push({ id: t.id, src, f });
      else { misses += 1; totalMisses += 1; }
      if (misses >= 4 && !known.length) { alerts.featuresMissing('mix'); return null; } // ReccoBeats down
    }
  }
  if (known.length < 5) {
    if (totalMisses > 0) alerts.featuresMissing('mix');
    return null;
  }
  alerts.featuresOk('mix');
  const anchor = known[Math.floor(rng() * known.length)];
  const ranked = known
    .filter((k) => k !== anchor)
    .map((k) => ({ ...k, d: distance(anchor.f, k.f) }))
    .filter((k) => k.d !== null)
    .sort((a, b) => a.d - b.d);
  const bySource = {};
  const close = [{ ...anchor, d: 0 }, ...ranked.filter((k) => k.d <= MAX_DISTANCE)];
  close.forEach((k) => {
    (bySource[k.src] = bySource[k.src] || []).push(k.id);
  });
  return { anchor: anchor.id, bySource };
}

/**
 * @param {object} user  needs userId and features.dailyMix
 * @param {object} options  user.playlistOptions (sliders reach ReccoBeats)
 * @param {{fromReccoBeatsVoted: Function, primeTrack: Function}} deps
 * @returns {Promise<{ids: string[], source: Map<string,string>, counts: object}>}
 */
async function buildImpl(user, options, accessToken, deps, extra = {}) {
  const cfg = sanitize(user && user.features && user.features.dailyMix);
  const now = extra.now || Date.now();
  const empty = { ids: [], source: new Map(), counts: {} };
  if (!cfg.enabled) return empty;
  try {
    const rng = rngFor(user.userId, now);
    const seen = (ids) => (user.userId ? history.seenBefore(user.userId, ids) : new Set());
    const neg = extra.negativeSeeds || [];
    const lists = {}; // source -> [{id}]

    // saved playlists: daily sample, songs you were not given recently first
    const saved = [];
    const on = cfg.sources;
    const needSaved = on.saved || on.revisit;
    for (const pid of needSaved ? cfg.playlists : []) {
      (await playlistTracks(pid, accessToken, now)).forEach((t) => saved.push(t));
    }
    const uniqueSaved = [...new Map(saved.map((t) => [t.id, t])).values()];
    uniqueSaved.forEach((t) => deps.primeTrack(t, now));
    if (uniqueSaved.length) {
      const old = seen(uniqueSaved.map((t) => t.id));
      const fresh = uniqueSaved.filter((t) => !old.has(t.id));
      const pool = fresh.length >= 5 ? fresh : uniqueSaved;
      if (on.saved) lists.saved = shuffle(pool, rng).map((t) => ({ id: t.id }));
    }

    // pools for the day's corner (recent and top songs are needed anyway)
    const recent = on.recent ? await recentlyPlayed(user, accessToken, now) : [];
    const top = on.top ? await topTracks(user, accessToken, now) : [];
    // listening history from the Spotify data download, when imported
    const sig = on.history || on.rediscover
      ? exportSignals.forMix(user.userId, deps.getSignals)
      : null;
    const histPool = sig && on.history ? sig.topTracks.map((id) => ({ id })) : [];
    const coherent = (user.features || {}).coherentSeeds !== false;
    const corner = coherent
      ? await dayCorner(
        { recent, top, history: histPool, saved: uniqueSaved.map((t) => ({ id: t.id })) },
        rngFor(user.userId, now, 'corner'),
        deps.getFeatures || realGetFeatures
      )
      : null;
    const near = (src, n) => (corner && corner.bySource[src] ? corner.bySource[src].slice(0, n) : []);

    // the saved list stays in the day's corner when features are known
    if (on.saved && lists.saved) {
      const old = seen(uniqueSaved.map((t) => t.id));
      const closeSaved = near('saved', KEEP_SAVED).filter((id) => !old.has(id));
      if (closeSaved.length >= 4) lists.saved = closeSaved.map((id) => ({ id }));
    }

    const seedsFor = (src, pool) => {
      const close = near(src, SEEDS_PER_SOURCE);
      if (close.length >= 2) return close;
      if (corner) return []; // nothing of this source fits today's corner: skip it rather than mix styles
      return distinctArtists(pool, rngFor(user.userId, now, src), SEEDS_PER_SOURCE);
    };
    const recs = async (name, seedIds) => {
      if (!seedIds.length) return;
      const ids = await deps.fromReccoBeatsVoted(seedIds, options, neg);
      const old = seen(ids);
      lists[name] = ids.filter((id) => !old.has(id) && !seedIds.includes(id)).map((id) => ({ id }));
    };
    if (on.recent) await recs('recent', seedsFor('recent', recent));
    if (on.top) await recs('top', seedsFor('top', top));
    if (on.history && histPool.length) await recs('history', seedsFor('history', histPool));
    if (on.rediscover && sig && sig.rediscover.length) {
      const old = seen(sig.rediscover);
      const fresh = sig.rediscover.filter((id) => !old.has(id));
      lists.rediscover = shuffle(fresh, rngFor(user.userId, now, 'rediscover')).slice(0, REDISCOVER_SLOTS + 2).map((id) => ({ id }));
    }
    if (on.revisit && uniqueSaved.length) {
      const close = near('saved', SEEDS_PER_SOURCE);
      await recs('revisit', close.length >= 2
        ? close
        : corner ? [] : shuffle(uniqueSaved, rngFor(user.userId, now, 'revisit')).slice(0, SEEDS_PER_SOURCE).map((t) => t.id));
    }

    const available = Object.keys(lists).filter((k) => lists[k].length);
    if (!available.length) return empty;
    let factors = {};
    if (cfg.weighting && user.userId) {
      try {
        factors = mixStats.factors(mixStats.stats(user.userId, now), available.filter((k) => k !== 'saved' && k !== 'rediscover'));
      } catch (e) {
        logger.warn({ event: 'mixstats_failed', err: e.message }, 'Could not read mix statistics');
      }
    }
    const counts = allocate(available, cfg.savedShare, extra.slots || SLOTS, factors);
    const merged = interleave(Object.fromEntries(available.map((k) => [k, lists[k].map((e) => ({ ...e, src: k }))])), counts);
    const source = new Map(merged.map((e) => [e.id, e.src]));
    logger.info(
      { event: 'dailymix_built', counts: Object.fromEntries(available.map((k) => [k, lists[k].length])), total: merged.length },
      `Daily mix: ${merged.length} candidates from ${available.join(', ')}`
    );
    return { ids: merged.map((e) => e.id), source, counts, factors };
  } catch (e) {
    logger.warn({ event: 'dailymix_failed', err: e.message }, 'Daily mix failed, continuing without it');
    return empty;
  }
}

const build = (...args) => withFeature('dailyMix', () => buildImpl(...args));

module.exports = { build, recentlyPlayed, topTracks, playlistTracks, SOURCE_KEYS, sanitize, allocate, interleave, rngFor, shuffle, clampShare, MAX_PLAYLISTS, _cache: cache };
