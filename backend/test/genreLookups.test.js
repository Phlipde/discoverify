process.env.DB_PATH = ':memory:';
const test = require('node:test');
const assert = require('node:assert');

const urls = [];
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch',
  filename: 'node-fetch',
  loaded: true,
  exports: async (url) => {
    urls.push(url);
    // an artist object without a genres field (as Spotify stopped sending it)
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ id: 'x', name: 'X' }) };
  },
};
const { filterTracks } = require('../helpers/playlistFilter');

const track = (n) => ({ id: `t${n}`, name: `Song ${n}`, artists: [{ id: `a${n}`, name: `A${n}` }], album: { name: 'LP' } });

test('when Spotify sends no genres, genre lookups stop after the first answer', async () => {
  const user = { filters: { blockedGenres: ['hörspiel'] } };
  const out = await filterTracks(user, [1, 2, 3, 4, 5, 6].map(track), 'tok');
  assert.strictEqual(out.kept.length, 6);
  assert.strictEqual(urls.filter((u) => u.includes('/artists/')).length, 1, 'one probe, not one per artist');
  urls.length = 0;
  await filterTracks(user, [7, 8].map(track), 'tok');
  assert.strictEqual(urls.length, 0, 'and none for the next day');
});
