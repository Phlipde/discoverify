process.env.DB_PATH = ':memory:';
process.env.SPOTIFY_API_CLIENT_SECRET = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';
process.env.ALLOWED_SPOTIFY_USERS = 'me';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

const calls = [];
let reccoMode = 'direct'; // direct | lookup | none | fail
const SID = 'abcdefghij1234567890ab';
const featureItem = { id: 'rid-1', href: `https://open.spotify.com/track/${SID}`, tempo: 123.4, key: 9, mode: 0, energy: 0.8, danceability: 0.5, valence: 0.3, acousticness: 0.1, instrumentalness: 0.02, loudness: -6 };
function json(b, status = 200) { return { ok: status < 400, status, headers: { get: () => null }, json: async () => b }; }
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch',
  filename: 'node-fetch',
  loaded: true,
  exports: async (url, opts = {}) => {
    calls.push(url);
    if (url.includes('accounts.spotify.com/api/token')) return json({ access_token: 'tok-me' });
    if (url.endsWith('/v1/me')) return json({ id: 'me' });
    if (url.includes(`/v1/tracks/${SID}`)) {
      return json({ id: SID, name: 'Song', duration_ms: 200000, album: { name: 'Alb', release_date: '2021-05-01', images: [{ url: 'http://img/1' }] }, artists: [{ id: 'ar1', name: 'Art' }] });
    }
    if (url.includes('api.reccobeats.com')) {
      if (reccoMode === 'fail') throw new Error('boom');
      if (reccoMode === 'none') return json({ content: [] });
      if (url.includes('/v1/track?')) return json({ content: [{ id: 'rid-1', href: `https://open.spotify.com/track/${SID}` }] });
      if (url.includes('ids=rid-1')) return json({ content: [featureItem] });
      return json({ content: reccoMode === 'direct' ? [featureItem] : [] });
    }
    return json({});
  },
};

const af = require('../helpers/audioFeatures');
const { getDb } = require('../helpers/db');

test('formatter: pitch classes, mode, unknown', () => {
  assert.strictEqual(af.formatKey(0, 1), 'C major');
  assert.strictEqual(af.formatKey(9, 0), 'A minor');
  assert.strictEqual(af.formatKey(1, 1), 'C# major');
  assert.strictEqual(af.formatKey(11, 0), 'B minor');
  assert.strictEqual(af.formatKey(-1, 1), null);
  assert.strictEqual(af.formatKey(12, 1), null);
  assert.strictEqual(af.formatKey(null, 1), null);
  assert.strictEqual(af.normalize({}), null);
  assert.strictEqual(af.normalize({ tempo: 90, key: -1, mode: -1 }).keyName, null);
});

test('direct lookup, then memory and sqlite cache', async () => {
  reccoMode = 'direct';
  calls.length = 0;
  const f = await af.getFeatures(SID);
  assert.strictEqual(f.tempo, 123.4);
  assert.strictEqual(f.keyName, 'A minor');
  assert.strictEqual(calls.length, 1);
  await af.getFeatures(SID);
  assert.strictEqual(calls.length, 1, 'memory cache');
  af.clearMemory();
  const again = await af.getFeatures(SID);
  assert.strictEqual(again.energy, 0.8);
  assert.strictEqual(calls.length, 1, 'sqlite cache');
  assert.ok(getDb().prepare('SELECT 1 FROM audio_features WHERE spotify_id = ?').get(SID));
});

test('falls back to track lookup, caches misses, fails soft', async () => {
  const id = 'zzzzzzzzzz1234567890zz';
  getDb().prepare('DELETE FROM audio_features').run();
  af.clearMemory();
  reccoMode = 'lookup';
  calls.length = 0;
  const f = await af.getFeatures(SID);
  assert.strictEqual(f.keyName, 'A minor');
  assert.strictEqual(calls.length, 3);

  reccoMode = 'none';
  calls.length = 0;
  assert.strictEqual(await af.getFeatures(id), null);
  const n = calls.length;
  assert.strictEqual(await af.getFeatures(id), null);
  assert.strictEqual(calls.length, n, 'miss is cached');

  reccoMode = 'fail';
  assert.strictEqual(await af.getFeatures('yyyyyyyyyy1234567890yy'), null);
  assert.strictEqual(await af.getFeatures('bad id!'), null);
});

const express = require('express');
const UserModel = require('../models/userSchema');
const { encryptUserId } = require('../helpers/userIdCrypto');
const router = require('../routes/discoverDailyRoutes');

let server;
let base;
test.before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/discover-daily', router);
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}/api/discover-daily`;
  await UserModel.create({
    userId: encryptUserId('me'),
    refreshToken: 'rt-me',
    recentTracks: [{ id: SID, name: 'Song', artists: [{ id: 'ar1', name: 'Art' }] }],
    lastRun: { at: Date.now(), count: 1, fresh: 1 },
    taste: { artistScores: { ar1: 3 } },
  });
});
test.after(() => server.close());

async function post(body) {
  const res = await globalThis.fetch(`${base}/songInfo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

test('songInfo endpoint: features, basics, reasons; null features still answers', async () => {
  af.clearMemory();
  getDb().prepare('DELETE FROM audio_features').run();
  reccoMode = 'direct';
  assert.strictEqual((await post({ userId: 'me', trackId: SID })).status, 403);
  assert.strictEqual((await post({ userId: 'me', accessToken: 'tok-me', trackId: 'x/../y' })).status, 500);
  let r = await post({ userId: 'me', accessToken: 'tok-me', trackId: SID });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.features.keyName, 'A minor');
  assert.strictEqual(r.body.track.name, 'Song');
  assert.strictEqual(r.body.track.year, 2021);
  assert.strictEqual(r.body.track.durationMs, 200000);
  assert.ok(r.body.why.some((w) => /current/.test(w)));
  assert.ok(r.body.why.some((w) => /\+3/.test(w)));

  af.clearMemory();
  getDb().prepare('DELETE FROM audio_features').run();
  reccoMode = 'fail';
  r = await post({ userId: 'me', accessToken: 'tok-me', trackId: SID });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.features, null);
  assert.strictEqual(r.body.track.name, 'Song');
});
