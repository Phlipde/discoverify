process.env.DB_PATH = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const { pickCluster, distance } = require('../helpers/seedCluster');

const calm = (i) => ({ energy: 0.2 + i * 0.01, danceability: 0.3, valence: 0.3, acousticness: 0.9, instrumentalness: 0.5, tempo: 80 });
const loud = (i) => ({ energy: 0.95 - i * 0.01, danceability: 0.8, valence: 0.8, acousticness: 0.05, instrumentalness: 0, tempo: 150 });
const feats = {};
for (let i = 0; i < 8; i += 1) feats[`calm${i}`] = calm(i);
for (let i = 0; i < 8; i += 1) feats[`loud${i}`] = loud(i);
const getFeatures = async (id) => feats[id] || null;
const pool = Object.keys(feats);

test('seeds come from one corner of the taste', async () => {
  for (let run = 0; run < 20; run += 1) {
    const out = await pickCluster(pool, 5, { getFeatures, probe: 16 });
    assert.strictEqual(out.length, 5);
    assert.strictEqual(new Set(out.map((id) => id.replace(/\d+/, ''))).size, 1);
  }
});

test('too few songs with features gives [] so the caller keeps its seeds', async () => {
  assert.deepStrictEqual(await pickCluster(pool, 5, { getFeatures: async () => null }), []);
  assert.deepStrictEqual(await pickCluster(['a', 'b'], 5, { getFeatures }), []);
});

test('distance needs at least three shared features', () => {
  assert.strictEqual(distance({ energy: 1 }, { energy: 0 }), null);
  assert.ok(distance(calm(0), loud(0)) > distance(calm(0), calm(1)));
});
