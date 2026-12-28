process.env.DB_PATH = ':memory:';
process.env.ADMIN_USERID = 'me';
process.env.SPOTIFY_API_CLIENT_SECRET = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch',
  filename: 'node-fetch',
  loaded: true,
  exports: async (url, opts = {}) => {
    const json = (b, status = 200) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => b });
    if (url.endsWith('/v1/me')) {
      if (globalThis.__meDown) return json({ error: { status: 429 } }, 429);
      const m = /tok-(\w+)/.exec((opts.headers && opts.headers.Authorization) || '');
      return m ? json({ id: m[1] }) : json({ error: { status: 401 } }, 401);
    }
    return json({});
  },
};

const jobs = require('../helpers/jobs');
const skipLog = require('../helpers/skipLog');

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

test('jobs: one running job per user, progress, result, error', async () => {
  jobs.clear();
  let release;
  const gate = new Promise((r) => { release = r; });
  const a = jobs.start('u1', async (setProgress) => {
    setProgress('halb');
    await gate;
    return { x: 1 };
  });
  assert.ok(a.jobId);
  await tick();
  const again = jobs.start('u1', async () => 'nope');
  assert.strictEqual(again.running, true);
  assert.strictEqual(again.jobId, a.jobId);
  let st = jobs.get('u1', a.jobId);
  assert.strictEqual(st.state, 'running');
  assert.strictEqual(st.progress, 'halb');
  assert.strictEqual(jobs.get('u1', 'other-id'), null);
  assert.strictEqual(jobs.get('u2', a.jobId), null);
  release();
  await tick();
  st = jobs.get('u1', a.jobId);
  assert.strictEqual(st.state, 'done');
  assert.deepStrictEqual(st.result, { x: 1 });

  const b = jobs.start('u1', async () => { throw new Error('kaputt'); });
  assert.notStrictEqual(b.jobId, a.jobId);
  await tick();
  st = jobs.get('u1', b.jobId);
  assert.strictEqual(st.state, 'error');
  assert.strictEqual(st.error, 'kaputt');
});

test('skipLog: records, dedupes, filters, pages and caps', () => {
  const t = (id, name) => ({ id, name, artists: [{ id: 'a', name: 'Ann' }] });
  skipLog.record('s1', 'main', [
    { track: t('1', 'One'), reason: 'blocked artist Ann' },
    { track: t('2', 'Two'), reason: 'audiobook pattern: kapitel' },
    { track: t('3', 'Three'), reason: 'something odd' },
  ], 1000);
  skipLog.record('s1', 'main', [{ track: t('1', 'One'), reason: 'blocked artist Ann' }], 2000);
  let r = skipLog.list('s1');
  assert.strictEqual(r.total, 3);
  assert.strictEqual(r.items[0].trackId, '1');
  assert.strictEqual(r.items[0].at, 2000);
  assert.deepStrictEqual(r.counts, { blocked_artist: 1, audiobook: 1, other: 1 });
  r = skipLog.list('s1', { reason: 'audiobook' });
  assert.strictEqual(r.total, 1);
  assert.strictEqual(r.items[0].name, 'Two');
  assert.strictEqual(r.counts.blocked_artist, 1);
  r = skipLog.list('s1', { limit: 2, offset: 2 });
  assert.strictEqual(r.items.length, 1);
  assert.strictEqual(skipLog.list('nobody').total, 0);

  const many = Array.from({ length: skipLog.CAP + 50 }, (_, i) => ({ track: t(`m${i}`, 'M'), reason: 'blocked artist X' }));
  skipLog.record('s2', 'main', many, 5000);
  assert.strictEqual(skipLog.list('s2').total, skipLog.CAP);
  skipLog.forget('s2');
  assert.strictEqual(skipLog.list('s2').total, 0);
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
  await UserModel.create({ userId: encryptUserId('me'), refreshToken: 'rt-me' });
});
test.after(() => server.close());

async function get(path, headers) {
  const res = await globalThis.fetch(`${base}${path}`, { headers });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const auth = { 'x-user-id': 'me', Authorization: 'Bearer tok-me' };

test('GET /skipped needs auth, pages and filters', async () => {
  const user = await UserModel.findOne({ userId: encryptUserId('me') });
  skipLog.record(user.userId, 'main', [
    { track: { id: 'a', name: 'A', artists: [] }, reason: 'artist you already know' },
    { track: { id: 'b', name: 'B', artists: [] }, reason: 'you gave it a thumbs down' },
  ]);
  assert.strictEqual((await get('/skipped')).status, 403);
  assert.strictEqual((await get('/skipped', { 'x-user-id': 'me', Authorization: 'Bearer tok-other' })).status, 403);
  let r = await get('/skipped', auth);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.total, 2);
  r = await get('/skipped?reason=thumbs_down&limit=1', auth);
  assert.strictEqual(r.body.total, 1);
  assert.strictEqual(r.body.items[0].trackId, 'b');
  assert.strictEqual(r.body.counts.known_artist, 1);
});

test('POST /preview returns a jobId at once and status can be polled', async () => {
  const res = await globalThis.fetch(`${base}/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: 'me', accessToken: 'tok-me', profileId: 'main' }),
  });
  const body = await res.json();
  assert.strictEqual(res.status, 200);
  assert.ok(body.jobId);
  assert.strictEqual((await get(`/preview/status/${body.jobId}`)).status, 403);
  assert.strictEqual((await get('/preview/status/nope', auth)).status, 404);
  let st;
  for (let i = 0; i < 100; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    st = (await get(`/preview/status/${body.jobId}`, auth)).body;
    if (st.state !== 'running') break;
    // eslint-disable-next-line no-await-in-loop
    await tick(20);
  }
  assert.ok(['done', 'error'].includes(st.state));
  assert.ok(st.state === 'done' ? st.result.preview : st.error);
});

test('status polling survives a rate-limited Spotify /me once the token was validated', async () => {
  const zed = { 'x-user-id': 'zed', Authorization: 'Bearer tok-zed' };
  assert.strictEqual((await get('/mood/status/nope', zed)).status, 404); // validated
  globalThis.__meDown = true;
  try {
    assert.strictEqual((await get('/mood/status/nope', zed)).status, 404); // not 403
    // a token never seen before still needs Spotify to confirm it
    const fresh = { 'x-user-id': 'amy', Authorization: 'Bearer tok-amy' };
    assert.strictEqual((await get('/mood/status/nope', fresh)).status, 403);
  } finally {
    globalThis.__meDown = false;
  }
});
