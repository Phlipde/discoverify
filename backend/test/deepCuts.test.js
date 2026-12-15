process.env.DB_PATH = ':memory:';
const test = require('node:test');
const assert = require('node:assert');

const calls = [];
let mode = 'ok';
const respond = (body, status = 200) =>
  Promise.resolve({ ok: status < 400, status, headers: { get: () => null }, json: async () => body });
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch', filename: 'node-fetch', loaded: true,
  exports: (url) => {
    calls.push(url);
    if (mode === '403') return respond({}, 403);
    let m = url.match(/artists\/([^/]+)\/albums/);
    if (m) {
      return respond({ items: [
        { id: `${m[1]}-lp`, name: 'Album', album_type: 'album', total_tracks: 10 },
        { id: `${m[1]}-live`, name: 'Live in Paris', album_type: 'album', total_tracks: 12 },
        { id: `${m[1]}-single`, name: 'Hit', album_type: 'single', total_tracks: 1 },
      ] });
    }
    m = url.match(/albums\/([^/]+)\/tracks/);
    if (m) {
      const artist = m[1].split('-')[0];
      return respond({ items: [1, 2, 3, 4, 5, 6].map((n) => ({ id: `${m[1]}-t${n}`, track_number: n, artists: [{ id: artist }] })) });
    }
    return respond({});
  },
};

const deep = require('../helpers/deepCuts');
const history = require('../helpers/historyStore');

test('picks tracks from track 4 onwards of studio albums only', async () => {
  const user = { userId: 'u1', taste: { artistScores: { A1: 5, A2: 3 } } };
  const ids = await deep.deepCutIds(user, { artists: [], tracks: [] }, 'tok', 5);
  assert.strictEqual(ids.length, 2);
  ids.forEach((id) => {
    assert.ok(/^A\d-lp-t[4-6]$/.test(id), id);
    assert.ok(!id.endsWith('t6'), 'last track skipped');
  });
  assert.ok(!calls.some((u) => u.includes('-live') || u.includes('-single')));
});

test('skips seen tracks, known top tracks and caches album lists', async () => {
  calls.length = 0;
  const user = { userId: 'u2', taste: { artistScores: { A1: 5 } } };
  const first = await deep.deepCutIds(user, { artists: [], tracks: [] }, 'tok', 5);
  history.record('u2', 'main', first.map((id) => ({ id, uri: `spotify:track:${id}`, name: id, artists: [] })));
  const known = ['A1-lp-t4', 'A1-lp-t5'];
  let again = [];
  for (let i = 0; i < 20; i += 1) again = again.concat(await deep.deepCutIds(user, { artists: [], tracks: known }, 'tok', 5));
  again.forEach((id) => { assert.ok(!first.includes(id)); assert.ok(!known.includes(id)); });
  assert.ok(calls.filter((u) => u.includes('/artists/A1/albums')).length <= 1, 'album list cached');
});

test('fails soft on 403', async () => {
  deep._cache.clear();
  mode = '403';
  const ids = await deep.deepCutIds({ userId: 'u3', taste: { artistScores: { A9: 1 } } }, { artists: [] }, 'tok', 5);
  assert.deepStrictEqual(ids, []);
  mode = 'ok';
});

test('clampShare keeps 10-60', () => {
  assert.strictEqual(deep.clampShare(5), 10);
  assert.strictEqual(deep.clampShare(99), 60);
  assert.strictEqual(deep.clampShare('x'), 30);
  assert.strictEqual(deep.clampShare(45), 45);
});

test('getCandidates adds deepcut source when enabled', async () => {
  deep._cache.clear();
  const { getCandidates } = require('../helpers/recommendations');
  const explain = new Map();
  const user = { userId: 'u4', taste: { artistScores: { A1: 5 } }, features: { deepCuts: { enabled: true, share: 30 } } };
  await getCandidates({}, { tracks: [], artists: [] }, 'tok', { user, explain });
  assert.ok([...explain.values()].some((v) => v.source === 'deepcut'));
  explain.clear();
  user.features.deepCuts.enabled = false;
  await getCandidates({}, { tracks: [], artists: [] }, 'tok', { user, explain });
  assert.ok(![...explain.values()].some((v) => v.source === 'deepcut'));
});
