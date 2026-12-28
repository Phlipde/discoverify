process.env.DB_PATH = ':memory:';
process.env.SPOTIFY_API_CLIENT_SECRET = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';
process.env.LASTFM_API_KEY = 'LFKEY1234567890';
const test = require('node:test');
const assert = require('node:assert');

const calls = [];
const json = (b, status = 200, headers = {}) => ({
  ok: status < 400, status,
  headers: { get: (h) => headers[h.toLowerCase()] || null },
  text: async () => JSON.stringify(b),
  json: async () => b,
});
const nodeFetch = async (url, opts) => {
  calls.push({ url, opts });
  if (url.includes('/artists/')) return json({ id: 'ArtistId12345', type: 'artist', name: 'A', external_ids: { isrc: 'ISRC1' } });
  return json({ ok: true, echo: url });
};
require.cache[require.resolve('node-fetch')] = { id: 'node-fetch', filename: 'node-fetch', loaded: true, exports: nodeFetch };

const UserModel = require('../models/userSchema');
const { encryptUserId } = require('../helpers/userIdCrypto');
const dbg = require('../helpers/debugRequests');
const limiter = require('../helpers/spotifyLimiter');

test.before(async () => {
  await UserModel.create({
    userId: encryptUserId('adm'), refreshToken: 'rt', playlistId: 'PlaylistId12345',
    recentTracks: [{ id: 'TrackId123456', name: 'Song', album: 'Alb', artists: [{ id: 'ArtistId12345', name: 'Band' }] }],
  });
});
const ctx = { userId: 'adm', accessToken: 'tok' };

test('catalog lists read-only requests with their parameters', () => {
  const c = dbg.list();
  assert.ok(c.requests.length > 20);
  assert.ok(c.requests.every((r) => r.params.every((p) => c.params[p])));
  assert.ok(!c.requests.some((r) => /create|delete|post/i.test(r.id)));
});

test('samples come from the database and give defaults', async () => {
  const s = await dbg.samples('adm');
  assert.strictEqual(s.tracks[0].id, 'TrackId123456');
  assert.ok(s.artists.some((a) => a.id === 'ArtistId12345'));
  assert.ok(s.playlists.some((p) => p.id === 'PlaylistId12345'));
  assert.strictEqual(s.defaults.track, 'TrackId123456');
  assert.strictEqual(calls.length, 0, 'no request for samples');
});

test('a request returns the full body and ids found in it', async () => {
  const r = await dbg.run('sp_artist', { artist: 'ArtistId12345' }, ctx);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.isJson, true);
  assert.ok(r.body.includes('ISRC1'));
  assert.ok(r.found.some((f) => f.kind === 'artist' && f.value === 'ArtistId12345'));
  assert.ok(r.found.some((f) => f.kind === 'isrc' && f.value === 'ISRC1'));
});

test('bad ids and missing values are rejected before any request', async () => {
  const before = calls.length;
  await assert.rejects(() => dbg.run('sp_track', { track: '../x' }, ctx), /id/);
  await assert.rejects(() => dbg.run('sp_track', {}, ctx), /Fill in/);
  await assert.rejects(() => dbg.run('nope', {}, ctx), /Unknown/);
  assert.strictEqual(calls.length, before);
});

test('secrets are masked in the shown url and body', async () => {
  const r = await dbg.run('lf_similar', { artistName: 'Band', trackName: 'Song' }, ctx);
  assert.ok(!r.request.url.includes('LFKEY1234567890'));
  assert.ok(!r.body.includes('LFKEY1234567890'));
  assert.ok(calls[calls.length - 1].url.includes('LFKEY1234567890'), 'the real call still used the key');
});

test('Spotify requests are not sent while Spotify has paused the app', async () => {
  limiter._reset();
  require.cache[require.resolve('node-fetch')].exports = async () => json({}, 429, { 'retry-after': '3600' });
  await limiter.limitedFetch('https://api.spotify.com/v1/me', {});
  let n = 0;
  require.cache[require.resolve('node-fetch')].exports = async () => { n += 1; return json({}); };
  const r = await dbg.run('sp_me', {}, ctx);
  assert.strictEqual(r.skipped, true);
  assert.strictEqual(n, 0);
  const other = await dbg.run('dz_track', { isrc: 'ISRC1' }, ctx);
  assert.strictEqual(other.status, 200, 'other services still work');
  limiter._reset();
  require.cache[require.resolve('node-fetch')].exports = nodeFetch;
});
