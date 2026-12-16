process.env.DB_PATH = ':memory:';
process.env.SPOTIFY_API_CLIENT_SECRET = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';
const test = require('node:test');
const assert = require('node:assert');

const urls = [];
const json = (b, status = 200, headers = {}) => ({ ok: status < 400, status, headers: { get: (h) => headers[h.toLowerCase()] || null }, json: async () => b });
let artistBody = { id: 'art1', name: 'A', genres: ['rock'] };
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch', filename: 'node-fetch', loaded: true,
  exports: async (url) => {
    urls.push(url);
    if (url.includes('reccobeats')) {
      return json({ content: [
        { trackTitle: 'S1', isrc: 'I1', durationMs: 1, href: 'https://open.spotify.com/track/t1', artists: [{ name: 'A', href: 'https://open.spotify.com/artist/a1' }] },
        { trackTitle: 'S2', href: 'https://open.spotify.com/track/t2', artists: [] },
      ] });
    }
    if (url.includes('deezer.com')) return json({ id: 1, title: 'x', album: { id: 2 }, explicit_lyrics: false });
    if (url.includes('/artists/')) return json(artistBody);
    if (url.includes('/me/library/contains')) return json([false]);
    return json({});
  },
};

const UserModel = require('../models/userSchema');
const { encryptUserId } = require('../helpers/userIdCrypto');
const debug = require('../helpers/debug');
const limiter = require('../helpers/spotifyLimiter');

test.before(async () => {
  await UserModel.create({
    userId: encryptUserId('adm'), refreshToken: 'rt',
    recentTracks: [{ id: 'trk1', name: 'S', artists: [{ id: 'art1', name: 'A' }] }],
  });
});

const ctx = { userId: 'adm', accessToken: 'tok' };

test('lists every check with its assumption', () => {
  const list = debug.list();
  assert.ok(list.length >= 8);
  assert.ok(list.every((c) => c.id && c.title && c.assumption));
});

test('the ReccoBeats check says how many items can be light tracks', async () => {
  const r = await debug.runCheck('reccobeats', ctx);
  assert.strictEqual(r.status, 'warn');
  assert.strictEqual(r.data.lightable, 1);
  assert.strictEqual(r.data.of, 2);
});

test('the genres check notices a missing genres field', async () => {
  limiter._reset();
  assert.strictEqual((await debug.runCheck('genres', ctx)).status, 'ok');
  artistBody = { id: 'art1', name: 'A' };
  const r = await debug.runCheck('genres', ctx);
  assert.strictEqual(r.status, 'fail');
  assert.match(r.detail, /No genres field/);
});

test('the Deezer check reports when no AI field exists', async () => {
  const r = await debug.runCheck('deezer', ctx);
  assert.strictEqual(r.status, 'warn');
  assert.deepStrictEqual(r.data.possibleAiFields, []);
});

test('during a Spotify pause the Spotify checks are skipped without a request', async () => {
  limiter._reset();
  require.cache[require.resolve('node-fetch')].exports = async () => json({}, 429, { 'retry-after': '3600' });
  await limiter.limitedFetch('https://api.spotify.com/v1/me', {}); // learns the ban
  const before = urls.length;
  for (const id of ['genres', 'track', 'library', 'snapshot']) {
    // eslint-disable-next-line no-await-in-loop
    assert.strictEqual((await debug.runCheck(id, ctx)).status, 'skipped', id);
  }
  assert.strictEqual(urls.length, before);
  const ban = await debug.runCheck('ban', ctx);
  assert.strictEqual(ban.status, 'warn');
  limiter._reset();
});
