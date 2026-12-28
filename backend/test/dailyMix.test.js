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
