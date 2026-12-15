const test = require('node:test');
const assert = require('node:assert');

const hits = [];
let snapshot = 'snap1';
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch',
  filename: 'node-fetch',
  loaded: true,
  exports: async (url) => {
    hits.push(url);
    const json = (b) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => b });
    if (url.includes('?fields=snapshot_id')) return json({ snapshot_id: snapshot });
    if (url.includes('/playlists/') && url.includes('/items')) {
      return json({ items: [{ track: { id: 't1', type: 'track' } }, { track: { id: 't2', type: 'track' } }], next: null });
    }
    if (url.includes('/artists/') && url.includes('/albums')) {
      const d = new Date().toISOString().slice(0, 10);
      return json({ items: [{ id: 'al1', release_date: d, album_type: 'album', name: 'New', total_tracks: 10 }] });
    }
    if (url.includes('/albums/') && url.includes('/tracks')) {
      return json({ items: [{ id: 'trk1', track_number: 3, artists: [{ id: 'a1' }] }, { id: 'trk2', track_number: 5, artists: [{ id: 'a1' }] }] });
    }
    return json({});
  },
};

const SpotifyHelper = require('../helpers/spotifyHelper');
const { radarTrackIds } = require('../helpers/releaseRadar');
const { deepCutIds } = require('../helpers/deepCuts');
const usage = require('../helpers/usage');

test('release radar looks each artist up once a week', async () => {
  const taste = { artistScores: { a1: 9 } };
  hits.length = 0;
  await radarTrackIds(taste, 'tok');
  const first = hits.length;
  assert.ok(first > 0, 'first run asks Spotify');
  await radarTrackIds(taste, 'tok');
  assert.strictEqual(hits.length, first, 'second run costs no requests');
});

test('deep cuts reuse album track lists', async () => {
  hits.length = 0;
  const user = { taste: null, userId: 'u' };
  await deepCutIds(user, { artists: ['a1'], tracks: [] }, 'tok', 5);
  const trackCalls = () => hits.filter((u) => u.includes('/albums/') && u.includes('/tracks')).length;
  const first = trackCalls();
  await deepCutIds(user, { artists: ['a1'], tracks: [] }, 'tok', 5);
  assert.strictEqual(trackCalls(), first, 'album tracks are not fetched again');
});

test('a seed playlist is only re-read when its snapshot_id changed', async () => {
  hits.length = 0;
  const a = await SpotifyHelper.getPlaylistItemIds('pl1', 'tok');
  const itemCalls = () => hits.filter((u) => u.includes('/items')).length;
  assert.deepStrictEqual(a, ['t1', 't2']);
  assert.strictEqual(itemCalls(), 1);
  await SpotifyHelper.getPlaylistItemIds('pl1', 'tok');
  assert.strictEqual(itemCalls(), 1, 'unchanged snapshot: ids come from the cache');
  snapshot = 'snap2';
  await SpotifyHelper.getPlaylistItemIds('pl1', 'tok');
  assert.strictEqual(itemCalls(), 2, 'changed snapshot: read again');
});

test('Spotify requests are counted per feature', async () => {
  const limiter = require('../helpers/spotifyLimiter');
  const before = usage.summary().spotify.byFeature.find((f) => f.feature === 'unit-test');
  await limiter.withFeature('unit-test', () => limiter.limitedFetch('https://api.spotify.com/v1/me', {}));
  await limiter.withFeature('unit-test', () => limiter.limitedFetch('https://api.spotify.com/v1/me', {}));
  const after = usage.summary().spotify.byFeature.find((f) => f.feature === 'unit-test');
  assert.strictEqual(after.count - (before ? before.count : 0), 2);
});
