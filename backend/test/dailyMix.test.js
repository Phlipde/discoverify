process.env.DB_PATH = ':memory:';
const test = require('node:test');
const assert = require('node:assert');

const respond = (body) => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => body });
const calls = [];
const track = (id, artist) => ({ id, type: 'track', artists: [{ id: artist || `a-${id}` }] });
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch', filename: 'node-fetch', loaded: true,
  exports: (url) => {
    calls.push(url);
    if (url.includes('snapshot_id')) return respond({ snapshot_id: 's1' });
    if (url.includes('/playlists/PLAYLISTAAAA/items')) {
      return respond({ items: Array.from({ length: 40 }, (_, i) => ({ item: track(`s${i}`) })) });
    }
    if (url.includes('recently-played')) {
      return respond({ items: Array.from({ length: 10 }, (_, i) => ({ track: track(`r${i}`) })) });
    }
    if (url.includes('me/top/tracks')) {
      return respond({ items: Array.from({ length: 10 }, (_, i) => ({ ...track(`t${i}${url.match(/time_range=(\w)/)[1]}`) })) });
    }
    return respond({});
  },
};

const mix = require('../helpers/dailyMix');

const seedsSeen = [];
// features: songs whose id has an even number sit in one corner, odd ones far away
const feat = (id) => {
  const n = Number((String(id).match(/(\d+)/) || [0, 0])[1]);
  const base = n % 2 === 0 ? 0.2 : 0.9;
  return { energy: base, danceability: base, valence: base, acousticness: base, instrumentalness: 0.1, tempo: base * 200 };
};
const deps = {
  getFeatures: async (id) => feat(id),
  primeTrack: () => {},
  fromReccoBeatsVoted: async (seeds) => {
    seedsSeen.push(seeds);
    return Array.from({ length: 30 }, (_, i) => `${seeds[0]}-rec${i}`);
  },
};
const user = (extra = {}) => ({
  userId: 'u1',
  features: { dailyMix: { enabled: true, playlists: ['PLAYLISTAAAA'], savedShare: 25, ...extra } },
});
const DAY1 = Date.parse('2026-12-28T08:00:00Z');
const DAY2 = Date.parse('2026-12-29T08:00:00Z');

test('sanitize clamps and filters', () => {
  const c = mix.sanitize({ enabled: 1, playlists: ['PLAYLISTAAAA', 'bad id', 'PLAYLISTAAAA'], savedShare: 99, sources: { top: false } });
  assert.deepStrictEqual(c.playlists, ['PLAYLISTAAAA']);
  assert.strictEqual(c.savedShare, 60);
  assert.strictEqual(c.sources.top, false);
  assert.strictEqual(c.sources.recent, true);
});

test('off means nothing and no Spotify calls', async () => {
  calls.length = 0;
  const r = await mix.build({ userId: 'u1', features: {} }, {}, 'tok', deps, { now: DAY1 });
  assert.deepStrictEqual(r.ids, []);
  assert.strictEqual(calls.length, 0);
});

test('blends all sources, same day is stable, next day differs', async () => {
  const a = await mix.build(user(), {}, 'tok', deps, { now: DAY1 });
  const b = await mix.build(user(), {}, 'tok', deps, { now: DAY1 });
  const c = await mix.build(user(), {}, 'tok', deps, { now: DAY2 });
  assert.deepStrictEqual(a.ids, b.ids);
  assert.notDeepStrictEqual(a.ids, c.ids);
  const srcs = new Set(a.source.values());
  assert.deepStrictEqual([...srcs].sort(), ['recent', 'revisit', 'saved', 'top']);
  // saved share ~25% of 30 slots, in the first 30 candidates
  const first = a.ids.slice(0, 30).filter((id) => a.source.get(id) === 'saved').length;
  assert.ok(first >= 5 && first <= 11, `saved in front: ${first}`);
});

test('source toggles are honoured', async () => {
  const r = await mix.build(user({ sources: { saved: false, revisit: false, top: false } }), {}, 'tok', deps, { now: DAY1 });
  assert.deepStrictEqual([...new Set(r.source.values())], ['recent']);
});

test('playlist read is cached by snapshot (one request per day of previews)', async () => {
  await mix.build(user(), {}, 'tok', deps, { now: DAY1 });
  calls.length = 0;
  await mix.build(user(), {}, 'tok', deps, { now: DAY1 + 1000 });
  assert.ok(calls.filter((u) => u.includes('/items')).length === 0, 'items not re-read');
  assert.ok(calls.filter((u) => u.includes('recently-played') || u.includes('me/top')).length === 0, 'cached');
});

test('works with no playlist and no history', async () => {
  const r = await mix.build(user({ playlists: [] }), {}, 'tok', deps, { now: DAY1 });
  assert.ok(r.ids.length > 0);
  assert.ok(!r.source.has('saved'));
});

test('seeds and saved songs stay in one corner for the day', async () => {
  seedsSeen.length = 0;
  const r = await mix.build(user(), {}, 'tok', deps, { now: DAY1 });
  const parity = (id) => Number(String(id).match(/(\d+)/)[1]) % 2;
  seedsSeen.forEach((seeds) => {
    assert.ok(new Set(seeds.map(parity)).size === 1, `mixed corner: ${seeds}`);
  });
  const savedIds = [...r.source].filter(([, s]) => s === 'saved').map(([id]) => id);
  assert.ok(savedIds.length >= 4);
  assert.strictEqual(new Set(savedIds.map(parity)).size, 1);
});

test('falls back to random seeds when ReccoBeats has no features', async () => {
  const r = await mix.build(user(), {}, 'tok', { ...deps, getFeatures: async () => null }, { now: DAY1 });
  assert.ok(r.ids.length > 0);
});

test('coherentSeeds off keeps plain rotation', async () => {
  const u = user(); u.features.coherentSeeds = false;
  let asked = 0;
  await mix.build(u, {}, 'tok', { ...deps, getFeatures: async (id) => { asked += 1; return feat(id); } }, { now: DAY1 });
  assert.strictEqual(asked, 0);
});

// ---- weighting by success ----
const stats = require('../helpers/mixStats');

test('factors: no data or one source with data means no change', () => {
  assert.deepStrictEqual(stats.factors({}, ['recent', 'top']), { recent: 1, top: 1 });
  assert.deepStrictEqual(
    stats.factors({ recent: { settled: 40, kept: 30 } }, ['recent', 'top']),
    { recent: 1, top: 1 }
  );
  // too few settled songs: early ratings must not move anything
  assert.deepStrictEqual(
    stats.factors({ recent: { settled: 5, kept: 5 }, top: { settled: 5, kept: 0 } }, ['recent', 'top']),
    { recent: 1, top: 1 }
  );
});

test('factors: better source gets more, clamped', () => {
  const f = stats.factors(
    { recent: { settled: 60, kept: 54 }, top: { settled: 60, kept: 6 }, revisit: { settled: 20, kept: 10 } },
    ['recent', 'top', 'revisit']
  );
  assert.ok(f.recent > 1 && f.top < 1);
  Object.values(f).forEach((v) => assert.ok(v >= 0.5 && v <= 1.5));
});

test('shares keep a minimum for every source and sum to 1', () => {
  const sh = stats.shares({ recent: 35, top: 35, revisit: 30 }, { recent: 1.5, top: 0.5, revisit: 0.5 });
  const sum = Object.values(sh).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
  Object.values(sh).forEach((v) => assert.ok(v >= stats.MIN_SHARE - 1e-9, `share ${v}`));
  assert.ok(sh.recent > sh.top);
});

test('record, settle and stats round trip; thumbs override', () => {
  const sources = new Map([['a', 'top'], ['b', 'top'], ['c', 'recent'], ['x', undefined]]);
  const when = Date.now();
  const n = stats.record('wu', [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'zzz' }], sources, when);
  assert.strictEqual(n, 3);
  stats.settle('wu', new Map([['a', true], ['b', false]]));
  stats.settle('wu', new Map([['a', false]])); // already settled: ignored
  let s = stats.stats('wu');
  assert.deepStrictEqual(s.top, { suggested: 2, settled: 2, kept: 1 });
  assert.deepStrictEqual(s.recent, { suggested: 1, settled: 0, kept: 0 });
  stats.settle('wu', new Map([['a', false]]), { override: true });
  s = stats.stats('wu');
  assert.strictEqual(s.top.kept, 0);
});

test('weighting shifts slots towards the source that works, off switch restores', () => {
  const base = mix.allocate(['recent', 'top', 'revisit'], 25);
  const weighted = mix.allocate(['recent', 'top', 'revisit'], 25, 30, { recent: 1.5, top: 0.5, revisit: 1 });
  assert.ok(weighted.recent > base.recent && weighted.top < base.top);
  assert.strictEqual(mix.sanitize({ enabled: true, weighting: false }).weighting, false);
  assert.strictEqual(mix.sanitize({ enabled: true }).weighting, true);
});

// ---- listening history from the Spotify data download ----
const exportSignals = require('../helpers/exportSignals');
const sigs = {
  stats: { plays: 900 },
  topTracks: Array.from({ length: 12 }, (_, i) => ({ trackId: `h${i * 2}`, name: 'n', artist: 'a' })),
  rediscover: Array.from({ length: 8 }, (_, i) => ({ trackId: `old${i}`, name: 'o', artist: 'a' })),
  skippedArtists: [{ artist: 'Skippy Ärtist', plays: 20, skipRate: 0.9 }],
};

test('history source and rediscover slots appear when an export is imported', async () => {
  const r = await mix.build(user(), {}, 'tok', { ...deps, getSignals: () => sigs }, { now: DAY1 });
  const srcs = new Set(r.source.values());
  assert.ok(srcs.has('history'), [...srcs].join());
  const old = [...r.source].filter(([, s]) => s === 'rediscover');
  assert.ok(old.length >= 1 && old.length <= 6);
});

test('works without an import and when the import breaks', async () => {
  const none = await mix.build(user(), {}, 'tok', { ...deps, getSignals: () => ({ stats: { plays: 0 } }) }, { now: DAY1 });
  assert.ok(!new Set(none.source.values()).has('history'));
  const broken = await mix.build(user(), {}, 'tok', { ...deps, getSignals: () => { throw new Error('db'); } }, { now: DAY1 });
  assert.ok(broken.ids.length > 0);
});

test('history can be switched off per source', async () => {
  const r = await mix.build(user({ sources: { history: false, rediscover: false } }), {}, 'tok', { ...deps, getSignals: () => sigs }, { now: DAY1 });
  const srcs = new Set(r.source.values());
  assert.ok(!srcs.has('history') && !srcs.has('rediscover'));
});

test('allocate keeps rediscover small', () => {
  const a = mix.allocate(['saved', 'recent', 'top', 'history', 'rediscover'], 25);
  assert.ok(a.rediscover <= 6);
  assert.ok(a.history > 0);
});

test('skipped artists from the history are filtered by name, accents ignored', () => {
  const tracks = [
    { id: '1', artists: [{ name: 'Skippy Artist' }] },
    { id: '2', artists: [{ name: 'Fine' }] },
  ];
  const skipped = new Set(['skippy artist']);
  const r = exportSignals.dropSkipped(tracks, skipped);
  assert.deepStrictEqual(r.kept.map((t) => t.id), ['2']);
  assert.strictEqual(r.dropped.length, 1);
  assert.strictEqual(exportSignals.norm('Skippy Ärtist'), 'skippy artist');
  assert.deepStrictEqual(exportSignals.dropSkipped(tracks, new Set()).kept.length, 2);
});
