process.env.DB_PATH = ':memory:';
process.env.SPOTIFY_API_CLIENT_SECRET = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';
const test = require('node:test');
const assert = require('node:assert');

// Stub node-fetch before the helpers load it.
const calls = [];
const recTracks = [
  { id: 'ok1', uri: 'spotify:track:ok1', name: 'Good Song', album: { name: 'LP' }, artists: [{ id: 'g', name: 'Good' }] },
  { id: 'ab1', uri: 'spotify:track:ab1', name: 'Kapitel 3 - Der Wald', album: { name: 'Buch' }, artists: [{ id: 'n', name: 'Narrator' }] },
  { id: 'bl1', uri: 'spotify:track:bl1', name: 'Song', album: { name: 'LP' }, artists: [{ id: 'bad', name: 'Blocked' }] },
  { id: 'hs1', uri: 'spotify:track:hs1', name: 'Szene 1', album: { name: 'Fall 12' }, artists: [{ id: 'hs', name: 'Krimi' }] },
];
function respond(body) {
  return Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => body });
}
const fetchStub = (url) => {
  calls.push(url);
  if (url.includes('/recommendations')) return respond({ tracks: recTracks });
  if (url.includes('/me/library/contains')) {
    const n = decodeURIComponent(url.split('uris=')[1]).split(',').length;
    return respond(new Array(n).fill(false));
  }
  const m = url.match(/\/artists\/([^/?]+)$/);
  if (m) return respond({ id: m[1], genres: m[1] === 'hs' ? ['hörspiel'] : ['pop'] });
  return respond({});
};
require.cache[require.resolve('node-fetch')] = { id: 'node-fetch', filename: 'node-fetch', loaded: true, exports: fetchStub };

const UserModel = require('../models/userSchema');
const SpotifyHelper = require('../helpers/spotifyHelper');

test('getTracks applies blocklist, genre and audiobook filters', async () => {
  const user = await UserModel.create({
    userId: 'enc',
    refreshToken: 'r',
    filters: { blockedArtists: [{ id: 'bad', name: 'Blocked' }] },
  });
  const seeds = { artists: [], tracks: ['seed'] };
  const uris = await SpotifyHelper.getTracks(user, 'me', new Set(), seeds, 'token');
  assert.deepStrictEqual(uris, ['spotify:track:ok1']);
  assert.deepStrictEqual(user.recentTracks.map((t) => t.id), ['ok1']);
  const reasons = Object.fromEntries(user.recentlyBlocked.map((b) => [b.id, b.reason]));
  assert.match(reasons.ab1, /audiobook/);
  assert.match(reasons.bl1, /blocked artist/);
  assert.match(reasons.hs1, /hörspiel/);
  assert.ok(calls.some((u) => u.includes('/me/library/contains?uris=spotify%3Atrack%3Aok1')));
});

test('playlist track ids work with old and new playlist shapes', () => {
  assert.deepStrictEqual([...SpotifyHelper.getPlaylistTrackIds({ items: { items: [{ item: { id: 'a' } }] } })], ['a']);
  assert.deepStrictEqual([...SpotifyHelper.getPlaylistTrackIds({ tracks: { items: [{ track: { id: 'b' } }, { track: null }] } })], ['b']);
  assert.strictEqual(SpotifyHelper.getPlaylistTrackIds(null).size, 0);
});
