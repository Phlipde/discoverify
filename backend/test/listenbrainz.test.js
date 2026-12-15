process.env.DB_PATH = ':memory:';
process.env.SPOTIFY_API_CLIENT_SECRET = 'test-secret';
delete process.env.LASTFM_API_KEY;
const test = require('node:test');
const assert = require('node:assert');

const calls = [];
let lbDown = false;
const respond = (body, status = 200) =>
  Promise.resolve({ ok: status < 400, status, headers: { get: () => null }, json: async () => body });
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch',
  filename: 'node-fetch',
  loaded: true,
  exports: (url, opts = {}) => {
    calls.push({ url, headers: opts.headers || {} });
    if (url.includes('reccobeats')) return respond({ error: 'x' }, 400);
    if (url.includes('listenbrainz.org')) {
      if (lbDown) return Promise.reject(new Error('offline'));
      if (url.includes('mbid-mapping')) return respond([{ recording_mbid: 'rec1', artist_credit_mbids: ['art1'] }]);
      if (url.includes('similar-recordings')) {
        return respond([
          { recording_mbid: 'r2', recording_name: 'LB Song', artist_credit_name: 'LB Artist', score: 10 },
        ]);
      }
      if (url.includes('similar-artists')) return respond([{ artist_mbid: 'art2' }]);
      if (url.includes('top-recordings-for-artist')) {
        return respond([{ recording_name: 'Pop Song', artist_name: 'Other' }]);
      }
      if (url.includes('/stats/user/')) {
        return respond({ payload: { recordings: [{ track_name: 'Mine', artist_name: 'Me' }] } });
      }
      if (url.includes('validate-token')) return respond({ valid: true, user_name: 'bob' });
      if (url.includes('listen-count')) return respond({ payload: { count: 42 } });
    }
    if (url.includes('/v1/search')) {
      const q = decodeURIComponent(url);
      const id = q.includes('LB Song') ? 'lb1' : q.includes('Pop Song') ? 'lb2' : q.includes('Mine') ? 'mine' : null;
      return respond({ tracks: { items: id ? [{ id }] : [] } });
    }
    const m = url.match(/\/v1\/tracks\/([^/?]+)$/);
    if (m) return respond({ id: m[1], uri: `spotify:track:${m[1]}`, name: `T ${m[1]}`, artists: [{ id: `ar${m[1]}`, name: 'X' }], album: { name: 'LP' } });
    return respond({});
  },
};

const { getCandidates } = require('../helpers/recommendations');
const sim = require('../helpers/similarSources');
const secretBox = require('../helpers/secretBox');
const UserController = require('../controllers/userController');

const lbUser = (extra = {}) => ({ listenbrainz: { username: 'bob', token: secretBox.seal('tok'), useAsSeed: true, ...extra } });

test('secretBox round-trips and does not store plain text', () => {
  const sealed = secretBox.seal('abc');
  assert.ok(!sealed.includes('abc'));
  assert.strictEqual(secretBox.open(sealed), 'abc');
});

test('getCandidates uses ListenBrainz when ReccoBeats returns nothing', async () => {
  const tracks = await getCandidates({}, { tracks: ['seed1'], artists: [] }, 'tok', { user: lbUser() });
  assert.deepStrictEqual(tracks.map((t) => t.id).sort(), ['lb1', 'lb2']);
  const mapping = calls.find((c) => c.url.includes('mbid-mapping'));
  assert.strictEqual(mapping.headers.Authorization, 'Token tok');
});

test('no ListenBrainz user configured -> no ListenBrainz calls', async () => {
  calls.length = 0;
  await getCandidates({}, { tracks: ['seed1'], artists: [] }, 'tok', { user: { listenbrainz: { username: '' } } });
  assert.ok(!calls.some((c) => c.url.includes('listenbrainz.org')));
});

test('network failure fails soft', async () => {
  lbDown = true;
  const ids = await sim.fromSimilarSources(lbUser(), ['seed1'], 'tok', 10, { only: ['listenbrainz'] });
  assert.deepStrictEqual(ids, []);
  assert.deepStrictEqual(await sim.listenbrainzSeedTracks(lbUser(), 'tok'), []);
  assert.strictEqual((await sim.testListenbrainz({ username: 'bob', token: '' })).ok, false);
  lbDown = false;
});

test('top recordings become Spotify seed ids', async () => {
  assert.deepStrictEqual(await sim.listenbrainzSeedTracks(lbUser(), 'tok', 3), ['mine']);
});

test('connection test', async () => {
  assert.deepStrictEqual(await sim.testListenbrainz({ username: 'bob', token: 'tok' }), { ok: true, message: 'Verbunden, 42 Listens' });
  const wrong = await sim.testListenbrainz({ username: 'alice', token: 'tok' });
  assert.strictEqual(wrong.ok, false);
  assert.strictEqual((await sim.testListenbrainz({ username: '', token: '' })).ok, false);
});

test('filterState never exposes the token', () => {
  const pub = UserController.publicListenbrainz({ username: 'bob', token: secretBox.seal('tok'), useAsSeed: true });
  assert.deepStrictEqual(pub, { username: 'bob', hasToken: true, useAsSeed: true });
  assert.ok(!JSON.stringify(pub).includes('tok'));
});
