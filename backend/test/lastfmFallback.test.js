process.env.DB_PATH = ':memory:';
process.env.LASTFM_API_KEY = 'k';
const test = require('node:test');
const assert = require('node:assert');

const calls = [];
const respond = (body, status = 200) =>
  Promise.resolve({ ok: status < 400, status, headers: { get: () => null }, json: async () => body });
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch',
  filename: 'node-fetch',
  loaded: true,
  exports: (url) => {
    calls.push(url);
    if (url.includes('reccobeats')) return respond({ error: 'unknown seed' }, 400);
    if (url.includes('audioscrobbler')) {
      return respond({ similartracks: { track: [
        { name: 'Sim A', artist: { name: 'Art A' }, match: '0.9' },
        { name: 'Sim B', artist: { name: 'Art B' }, match: '0.5' },
      ] } });
    }
    if (url.includes('/v1/search')) {
      const id = decodeURIComponent(url).includes('Sim A') ? 'a' : 'b';
      return respond({ tracks: { items: [{ id }] } });
    }
    const m = url.match(/\/v1\/tracks\/([^/?]+)$/);
    if (m) return respond({ id: m[1], uri: `spotify:track:${m[1]}`, name: `T ${m[1]}`, artists: [{ id: `ar${m[1]}`, name: 'X' }], album: { name: 'LP' } });
    return respond({});
  },
};

const { getCandidates } = require('../helpers/recommendations');

test('falls back to Last.fm + Spotify search when ReccoBeats fails', async () => {
  const tracks = await getCandidates({}, { tracks: ['seed1'], artists: [] }, 'tok');
  assert.deepStrictEqual(tracks.map((t) => t.id).sort(), ['a', 'b']);
  assert.ok(calls.some((u) => u.includes('method=track.getsimilar') && u.includes('track=T+seed1')));
});
