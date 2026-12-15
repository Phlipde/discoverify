process.env.DB_PATH = ':memory:';
process.env.SPOTIFY_API_CLIENT_SECRET = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';
const test = require('node:test');
const assert = require('node:assert');

const calls = [];
let geminiReply;
const respond = (body, status = 200) =>
  Promise.resolve({ ok: status < 400, status, headers: { get: () => null }, json: async () => body });
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch', filename: 'node-fetch', loaded: true,
  exports: (url, opts) => {
    calls.push({ url, opts });
    if (url.includes('generativelanguage')) return respond(geminiReply.body, geminiReply.status || 200);
    if (url.includes('/me/top/tracks')) return respond({ items: [{ id: 'own1', name: 'My Fav', artists: [{ name: 'Me' }] }] });
    if (url.includes('/me/top/artists')) return respond({ items: [{ id: 'ar1', name: 'Fav Artist' }] });
    if (url.includes('reccobeats')) return respond({ content: [] });
    if (url.includes('/v1/search')) {
      const q = decodeURIComponent(url);
      if (q.includes('Nowhere')) return respond({ tracks: { items: [] } });
      if (q.includes('My Fav')) return respond({ tracks: { items: [{ id: 'own1' }] } });
      const id = `id_${q.match(/track:"([^"]+)"/)[1].replace(/\W/g, '')}`;
      return respond({ tracks: { items: [{ id }] } });
    }
    const m = url.match(/\/v1\/tracks\/([^/?]+)$/);
    if (m) return respond({ id: m[1], uri: `spotify:track:${m[1]}`, name: m[1], artists: [{ id: `a${m[1]}`, name: 'X' }], album: { name: 'LP' } });
    return respond({});
  },
};
const settings = require('../helpers/settings');
const curator = require('../helpers/geminiCurator');
const { getCandidates } = require('../helpers/recommendations');
const UserController = require('../controllers/userController');

const wrap = (arr) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(arr) }] } }] });
const user = (id, on = true) => ({
  userId: id,
  ratings: { x: { r: 1, at: 1, name: 'Loved', artists: [{ name: 'L' }] } },
  filters: { blockedArtists: [{ name: 'Bad Band' }] },
  features: { geminiCurator: { enabled: on, count: 10 } },
});
const geminiCalls = () => calls.filter((c) => c.url.includes('generativelanguage')).length;

test('does nothing without a key', async () => {
  delete process.env.GEMINI_API_KEY;
  curator.clearCache();
  assert.deepStrictEqual(await curator.curate(user('u0'), 'tok', 10), []);
  assert.strictEqual(geminiCalls(), 0);
});

test('curates: resolves, drops dupes, own top tracks, blocked artists; caches per day', async () => {
  settings.update({ GEMINI_API_KEY: 'k-1' });
  curator.clearCache();
  geminiReply = { body: wrap([
    { title: 'Song A', artist: 'Art A' },
    { title: 'Song A', artist: 'art a' },
    { title: 'My Fav', artist: 'Me' },
    { title: 'Nowhere', artist: 'Ghost' },
    { title: 'Evil', artist: 'Bad Band' },
    { title: 'Song B', artist: 'Art B' },
    { junk: true },
  ]) };
  const ids = await curator.curate(user('u1'), 'tok', 10);
  assert.deepStrictEqual(ids, ['id_SongA', 'id_SongB']);
  const g = calls.find((c) => c.url.includes('generativelanguage'));
  const prompt = JSON.parse(g.opts.body).contents[0].parts[0].text;
  assert.match(prompt, /Fav Artist/);
  assert.match(prompt, /Loved - L/);
  assert.match(prompt, /Bad Band/);
  assert.strictEqual(g.opts.headers['x-goog-api-key'], 'k-1');
  const before = geminiCalls();
  assert.deepStrictEqual(await curator.curate(user('u1'), 'tok', 10), ids);
  assert.strictEqual(geminiCalls(), before);
});

test('fails soft on HTTP error and does not cache the failure', async () => {
  curator.clearCache();
  geminiReply = { status: 500, body: { error: { message: 'boom' } } };
  assert.deepStrictEqual(await curator.curate(user('u2'), 'tok', 10), []);
  geminiReply = { body: wrap([{ title: 'Song C', artist: 'Art C' }]) };
  assert.deepStrictEqual(await curator.curate(user('u2'), 'tok', 10), ['id_SongC']);
});

test('getCandidates adds Gemini picks and marks them in the explain map', async () => {
  curator.clearCache();
  geminiReply = { body: wrap([{ title: 'Song D', artist: 'Art D' }]) };
  const explain = new Map();
  const tracks = await getCandidates({}, { tracks: ['seed1'], artists: [] }, 'tok', { user: user('u3'), explain });
  assert.ok(tracks.some((t) => t.id === 'id_SongD'));
  assert.strictEqual(explain.get('id_SongD').source, 'gemini');
});

test('getCandidates ignores Gemini when the user has it off', async () => {
  curator.clearCache();
  const before = geminiCalls();
  await getCandidates({}, { tracks: ['seed1'], artists: [] }, 'tok', { user: user('u4', false) });
  assert.strictEqual(geminiCalls(), before);
});

test('sanitizeFeatures clamps the count and defaults to off', () => {
  const s = UserController.sanitizeFeatures({ geminiCurator: { enabled: true, count: 999 } }, {});
  assert.deepStrictEqual(s.geminiCurator, { enabled: true, count: 50 });
  assert.deepStrictEqual(UserController.sanitizeFeatures({}, {}).geminiCurator, { enabled: false, count: 30 });
  assert.strictEqual(UserController.sanitizeFeatures({ geminiCurator: { enabled: true, count: 2 } }, {}).geminiCurator.count, 10);
});
