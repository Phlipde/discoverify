process.env.DB_PATH = ':memory:';
const test = require('node:test');
const assert = require('node:assert');

const calls = [];
const respond = (body, status = 200) =>
  Promise.resolve({ ok: status < 400, status, headers: { get: () => null }, json: async () => body });
const item = (n) => ({
  id: `rb${n}`,
  trackTitle: `Song ${n}`,
  durationMs: 200000,
  isrc: `ISRC${n}`,
  href: `https://open.spotify.com/track/trk${n}`,
  artists: [{ id: `rba${n}`, name: `Artist ${n}`, href: `https://open.spotify.com/artist/art${n}` }],
});
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch',
  filename: 'node-fetch',
  loaded: true,
  exports: (url) => {
    calls.push(url);
    if (url.includes('reccobeats')) {
      // item 3 has no artist links: it must fall back to a Spotify request
      return respond({ content: [item(1), item(2), { ...item(3), artists: [] }] });
    }
    const m = url.match(/\/v1\/tracks\/([^/?]+)$/);
    if (m) {
      return respond({
        id: m[1], uri: `spotify:track:${m[1]}`, name: `Full ${m[1]}`,
        artists: [{ id: 'x', name: 'X' }], album: { name: 'LP', images: [] },
      });
    }
    return respond({});
  },
};

const { getCandidates, hydrateTracks } = require('../helpers/recommendations');
const tracksCalls = () => calls.filter((u) => /\/v1\/tracks\//.test(u)).length;

test('lazy candidates come from ReccoBeats data and cost no per-track request', async () => {
  const tracks = await getCandidates({}, { tracks: ['seedx'], artists: [] }, 'tok', { lazy: true });
  const byId = new Map(tracks.map((t) => [t.id, t]));
  assert.ok(byId.get('trk1').lite && byId.get('trk2').lite, 'light objects');
  assert.strictEqual(byId.get('trk1').name, 'Song 1');
  assert.deepStrictEqual(byId.get('trk1').artists, [{ id: 'art1', name: 'Artist 1' }]);
  assert.strictEqual(byId.get('trk1').external_ids.isrc, 'ISRC1');
  assert.ok(byId.get('trk3') && !byId.get('trk3').lite, 'no artist links: loaded in full');
  // only the song without usable data was fetched (the seed is not a candidate)
  assert.strictEqual(tracksCalls(), 1);
});

test('hydrating loads only the songs asked for', async () => {
  const before = tracksCalls();
  const light = (await getCandidates({}, { tracks: ['seedx'], artists: [] }, 'tok', { lazy: true })).find((t) => t.id === 'trk2');
  const [full] = await hydrateTracks([light], 'tok');
  assert.strictEqual(full.album.name, 'LP');
  assert.ok(!full.lite);
  assert.strictEqual(tracksCalls() - before, 1);
});

test('without lazy the old behaviour is kept: full tracks for all', async () => {
  const tracks = await getCandidates({}, { tracks: ['seedx'], artists: [] }, 'tok');
  assert.ok(tracks.every((t) => !t.lite && t.album));
});
