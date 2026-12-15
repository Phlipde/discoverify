process.env.DB_PATH = ':memory:';
process.env.SPOTIFY_API_CLIENT_SECRET = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';
const test = require('node:test');
const assert = require('node:assert');

let lastReq = null;
let reply = null;
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch', filename: 'node-fetch', loaded: true,
  exports: async (url, opts) => {
    lastReq = { url, opts };
    return { ok: reply.status < 400, status: reply.status, json: async () => reply.body };
  },
};
const settings = require('../helpers/settings');
const gemini = require('../helpers/gemini');

const tracks = [
  { id: 't1', name: 'Song One', artists: [{ name: 'A' }] },
  { id: 't2', name: 'Song Two', artists: [{ name: 'B' }] },
];
const user = { userId: 'u1', ratings: { x: { r: 1, at: 1, name: 'Loved', artists: [{ name: 'L' }] } }, filters: { blockedArtists: [{ name: 'Bad' }] } };
const wrap = (obj) => ({ candidates: [{ content: { parts: [{ text: '```json\n' + JSON.stringify(obj) + '\n```' }] } }] });

test('refuses without a key', async () => {
  delete process.env.GEMINI_API_KEY;
  await assert.rejects(() => gemini.explainTracks(user, tracks), /not configured/);
});

test('sends key as header, prompt with taste, parses and caches', async () => {
  settings.update({ GEMINI_API_KEY: 'k-123' });
  reply = { status: 200, body: wrap({ t1: 'Warm synths like Loved.', t2: ' Another one ', zz: 'ignored' }) };
  const out = await gemini.explainTracks(user, tracks);
  assert.deepStrictEqual(out, { t1: 'Warm synths like Loved.', t2: 'Another one' });
  assert.strictEqual(lastReq.opts.headers['x-goog-api-key'], 'k-123');
  assert.ok(!lastReq.url.includes('k-123'));
  assert.match(lastReq.url, /gemini-3\.5-flash-lite:generateContent$/);
  const prompt = JSON.parse(lastReq.opts.body).contents[0].parts[0].text;
  assert.match(prompt, /Loved - L/);
  assert.match(prompt, /Bad/);
  lastReq = null;
  await gemini.explainTracks(user, tracks);
  assert.strictEqual(lastReq, null, 'second call served from cache');
});

test('API errors become readable messages', async () => {
  reply = { status: 429, body: { error: { message: 'quota exceeded' } } };
  await assert.rejects(() => gemini.explainTracks(user, [{ id: 'n1', name: 'N', artists: [] }]), /quota exceeded/);
  assert.throws(() => gemini.parseResponse({ candidates: [] }, ['a']), /no text/);
});
