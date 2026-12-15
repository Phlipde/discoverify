const test = require('node:test');
const assert = require('node:assert');

let calls = 0;
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch',
  filename: 'node-fetch',
  loaded: true,
  exports: async (url) => {
    calls += 1;
    const id = url.split('/tracks/')[1];
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ id, name: `n${id}` }) };
  },
};

const { loadTracks } = require('../helpers/recommendations');

test('candidate tracks are fetched once and then served from the cache', async () => {
  const first = await loadTracks(['aaa', 'bbb'], 'tok', 1000);
  assert.strictEqual(first.length, 2);
  assert.strictEqual(calls, 2);
  const again = await loadTracks(['aaa', 'bbb', 'ccc'], 'tok', 2000);
  assert.strictEqual(again.length, 3);
  assert.strictEqual(calls, 3, 'only the new track hits Spotify');
  await loadTracks(['aaa'], 'tok', 1000 + 7 * 3600 * 1000);
  assert.strictEqual(calls, 4, 'expired entries are fetched again');
});
