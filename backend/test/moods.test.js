process.env.DB_PATH = ':memory:';
process.env.SPOTIFY_API_CLIENT_SECRET = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';
process.env.TZ = 'Europe/Berlin';
const test = require('node:test');
const assert = require('node:assert');

const calls = [];
let recIds = ['a1', 'b1', 'c1'];
const tracks = {
  a1: { id: 'a1', uri: 'spotify:track:a1', name: 'A', album: { name: 'x' }, artists: [{ id: 'A', name: 'A' }] },
  b1: { id: 'b1', uri: 'spotify:track:b1', name: 'B', album: { name: 'x' }, artists: [{ id: 'B', name: 'B' }] },
  c1: { id: 'c1', uri: 'spotify:track:c1', name: 'C', album: { name: 'x' }, artists: [{ id: 'C', name: 'C' }] },
  d1: { id: 'd1', uri: 'spotify:track:d1', name: 'D', album: { name: 'x' }, artists: [{ id: 'D', name: 'D' }] },
};
function respond(body, status = 200) {
  return Promise.resolve({ ok: status < 400, status, headers: { get: () => null }, json: async () => body, text: async () => '' });
}
const fetchStub = (url, opts = {}) => {
  calls.push({ url, opts });
  if (url.includes('api.reccobeats.com')) {
    return respond({ content: recIds.map((id) => ({ href: `https://open.spotify.com/track/${id}` })) });
  }
  const tm = url.match(/\/v1\/tracks\/([^/?]+)$/);
  if (tm) return respond(tracks[tm[1]] || {});
  if (url.includes('/me/library/contains')) {
    const n = decodeURIComponent(url.split('uris=')[1]).split(',').length;
    return respond(new Array(n).fill(false));
  }
  if (url.match(/\/artists\/([^/?]+)$/)) return respond({ genres: ['pop'] });
  if (url.includes('ntfy.example')) return respond({});
  if (url.includes('/v1/me/playlists') && opts.method === 'POST') return respond({ id: 'newpl' });
  if (url.match(/\/v1\/playlists\/newpl$/) && (!opts.method || opts.method === 'GET')) return respond({ id: 'newpl', owner: { id: 'me' }, tracks: { items: [] } });
  if (url.match(/\/v1\/playlists\/arch$/)) return respond({ id: 'arch', owner: { id: 'me' } });
  if (url.includes('/v1/playlists/arch/items')) return respond({ snapshot_id: 's' });
  if (url.includes('/v1/artists/FAV/albums')) {
    return respond({ items: [
      { id: 'newal', release_date: new Date(Date.now() - 3 * 86400e3).toISOString().slice(0, 10) },
      { id: 'oldal', release_date: '2019-05-01' },
      { id: 'yearonly', release_date: '2026' },
    ] });
  }
  if (url.includes('/v1/albums/newal/tracks')) return respond({ items: [{ id: 'd1' }] });
  if (url.includes('/v1/me/top/artists')) return respond({ items: [{ id: 'A' }] });
  if (url.includes('/v1/me/top/tracks')) return respond({ items: [{ id: 't1', artists: [{ id: 'B' }] }] });
  if (url.includes('/v1/playlists/seedpl/items')) {
    return respond({ items: [{ item: { id: 's1', type: 'track' } }, { item: { id: 'ep', type: 'episode' } }, { track: { id: 's2' } }] });
  }
  return respond({});
};
require.cache[require.resolve('node-fetch')] = { id: 'node-fetch', filename: 'node-fetch', loaded: true, exports: fetchStub };

const UserModel = require('../models/userSchema');
const UserController = require('../controllers/userController');
const { MOODS, MOOD_IDS, buildMood, playlistName, moodOptions } = require('../helpers/moods');
const { featureTargets } = require('../helpers/recommendations');

const FEATURES = ['acousticness', 'danceability', 'energy', 'instrumentalness', 'valence'];

test('every mood preset is well formed and narrow enough to be sent as a target', () => {
  assert.deepStrictEqual(MOOD_IDS, ['focus', 'gym', 'chill', 'party', 'sleep']);
  for (const id of MOOD_IDS) {
    const m = MOODS[id];
    assert.strictEqual(m.id, id);
    assert.ok(m.label && m.description);
    for (const f of FEATURES) {
      const r = m.playlistOptions[f];
      assert.ok(Array.isArray(r) && r.length === 2, `${id}.${f}`);
      assert.ok(r[0] >= 0 && r[1] <= 100 && r[0] < r[1]);
      assert.ok(r[1] - r[0] < 80, `${id}.${f} too wide`);
    }
    assert.strictEqual(Object.keys(featureTargets(m.playlistOptions)).length, FEATURES.length);
  }
});

test('preset shapes match the moods', () => {
  const t = (id) => featureTargets(MOODS[id].playlistOptions);
  assert.ok(t('gym').energy > 0.8 && t('gym').danceability > 0.7 && t('gym').valence > 0.6);
  assert.ok(t('focus').instrumentalness > 0.7 && t('focus').energy < 0.5);
  assert.ok(t('chill').energy < 0.35 && t('chill').acousticness > 0.7);
  assert.ok(t('sleep').energy < 0.15 && t('sleep').valence < 0.25 && t('sleep').acousticness > 0.8);
  assert.ok(t('party').danceability > 0.8 && t('party').energy > 0.8 && t('party').valence > 0.7);
});

test('moodOptions keeps the user seeds and replaces the sliders', () => {
  const o = moodOptions({ playlistOptions: { seeds: ['ST'], energy: [10, 90], popularity: [60, 100] } }, MOODS.gym);
  assert.deepStrictEqual(o.seeds, ['ST']);
  assert.deepStrictEqual(o.popularity, [60, 100]);
  assert.deepStrictEqual(o.energy, MOODS.gym.playlistOptions.energy);
});

test('features.moods defaults off and moods are exposed in the state', async () => {
  const user = await UserModel.create({ userId: 'u-mood-def', refreshToken: 'r' });
  assert.strictEqual(user.features.moods, false);
  assert.deepStrictEqual(UserController.filterState(user).moods, {});
  assert.strictEqual(UserController.sanitizeFeatures({ moods: true }, user.features).moods, true);
});

test('buildMood sends the preset to ReccoBeats, creates the playlist once and replaces it', async () => {
  const user = await UserModel.create({ userId: 'u-mood', refreshToken: 'r', features: { releaseRadar: false } });
  recIds = ['a1', 'b1', 'c1'];
  calls.length = 0;
  const progress = [];
  const r = await buildMood(user, 'me', 'gym', 't', (p) => progress.push(p));
  assert.strictEqual(r.playlistId, 'newpl');
  assert.strictEqual(r.count, 3);
  assert.strictEqual(r.url, 'https://open.spotify.com/playlist/newpl');
  assert.ok(progress.length >= 3);
  const recco = calls.find((c) => c.url.includes('api.reccobeats.com')).url;
  assert.match(recco, /energy=0\.875/);
  assert.match(recco, /danceability=0\.8/);
  const create = calls.find((c) => c.url.includes('/v1/me/playlists') && c.opts.method === 'POST');
  assert.strictEqual(JSON.parse(create.opts.body).name, playlistName(MOODS.gym));
  assert.strictEqual(playlistName(MOODS.gym), 'Discover Daily Mood: Gym');
  const put = calls.find((c) => c.url.endsWith('/v1/playlists/newpl/items') && c.opts.method === 'PUT');
  assert.strictEqual(JSON.parse(put.opts.body).uris.length, 3);
  assert.strictEqual(user.moods.gym.playlistId, 'newpl');
  assert.strictEqual(user.moods.gym.count, 3);
  assert.ok(user.moods.gym.builtAt > 0);
  // the user's own sliders and recent tracks are untouched
  assert.deepStrictEqual(user.playlistOptions.energy, [10, 90]);
  assert.deepStrictEqual(user.recentTracks, []);

  // second press: the stored playlist exists, so no new one is created
  calls.length = 0;
  const again = await buildMood(user, 'me', 'gym', 't');
  assert.strictEqual(again.playlistId, 'newpl');
  assert.ok(!calls.some((c) => c.url.includes('/v1/me/playlists') && c.opts.method === 'POST'));
});

test('buildMood dry run writes nothing, unknown moods and empty results fail clearly', async () => {
  const user = await UserModel.create({ userId: 'u-mood2', refreshToken: 'r', features: { releaseRadar: false } });
  recIds = ['a1'];
  calls.length = 0;
  const r = await buildMood(user, 'me', 'chill', 't', () => {}, { dryRun: true });
  assert.strictEqual(r.count, 1);
  assert.ok(!calls.some((c) => c.opts.method === 'POST' || c.opts.method === 'PUT'));
  assert.deepStrictEqual(user.moods, {});
  await assert.rejects(() => buildMood(user, 'me', 'nope', 't'), /Unknown mood/);
  recIds = [];
  await assert.rejects(() => buildMood(user, 'me', 'sleep', 't'), /No matching songs/);
});
