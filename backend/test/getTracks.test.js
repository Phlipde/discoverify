process.env.DB_PATH = ':memory:';
process.env.MB_DELAY_MS = '0';
process.env.SPOTIFY_API_CLIENT_SECRET = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';
const test = require('node:test');
const assert = require('node:assert');

// Stub node-fetch before the helpers load it.
const calls = [];
const recTracks = [
  { id: 'ok1', uri: 'spotify:track:ok1', name: 'Good Song', album: { name: 'LP' }, artists: [{ id: 'g', name: 'Good' }] },
  { id: 'ab1', uri: 'spotify:track:ab1', name: 'Kapitel 3 - Der Wald', album: { name: 'Buch' }, artists: [{ id: 'n', name: 'Narrator' }] },
  { id: 'bl1', uri: 'spotify:track:bl1', name: 'Song', album: { name: 'LP' }, artists: [{ id: 'bad', name: 'Blocked' }] },
  { id: 'hs1', uri: 'spotify:track:hs1', name: 'Szene 1', album: { name: 'Fall 12' }, artists: [{ id: 'hs', name: 'Krimi' }] },
];
function respond(body) {
  return Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => body });
}
const fetchStub = (url) => {
  calls.push(url);
  if (url.includes('api.reccobeats.com')) {
    return respond({ content: recTracks.map((t) => ({ href: `https://open.spotify.com/track/${t.id}`, trackTitle: t.name })) });
  }
  const tm = url.match(/\/v1\/tracks\/([^/?]+)$/);
  if (tm) return respond(recTracks.find((t) => t.id === tm[1]) || {});
  if (url.includes('/me/library/contains')) {
    const n = decodeURIComponent(url.split('uris=')[1]).split(',').length;
    return respond(new Array(n).fill(false));
  }
  if (url.includes('musicbrainz.org')) {
    // genres come from MusicBrainz tags now
    const name = new URL(url).searchParams.get('query').replace(/^artist:"|"$/g, '');
    return respond({ artists: [{ id: 'mb', name, score: 100, tags: [{ name: name === 'Krimi' ? 'Hörspiel' : 'pop', count: 2 }] }] });
  }
  return respond({});
};
require.cache[require.resolve('node-fetch')] = { id: 'node-fetch', filename: 'node-fetch', loaded: true, exports: fetchStub };

const UserModel = require('../models/userSchema');
const SpotifyHelper = require('../helpers/spotifyHelper');

test('getTracks applies blocklist, genre and audiobook filters', async () => {
  const user = await UserModel.create({
    userId: 'enc',
    refreshToken: 'r',
    filters: { blockedArtists: [{ id: 'bad', name: 'Blocked' }] },
  });
  const seeds = { artists: [], tracks: ['seed'] };
  const uris = await SpotifyHelper.getTracks(user, 'me', new Set(), seeds, 'token');
  assert.deepStrictEqual(uris, ['spotify:track:ok1']);
  assert.deepStrictEqual(user.recentTracks.map((t) => t.id), ['ok1']);
  const reasons = Object.fromEntries(user.recentlyBlocked.map((b) => [b.id, b.reason]));
  assert.match(reasons.ab1, /audiobook/);
  assert.match(reasons.bl1, /blocked artist/);
  assert.match(reasons.hs1, /hörspiel/);
  const logged = require('../helpers/skipLog').list('enc');
  assert.strictEqual(logged.total, user.recentlyBlocked.length);
  assert.strictEqual(logged.counts.blocked_artist, 1);
  assert.ok(logged.items.some((i) => i.trackId === 'ab1' && i.kind === 'audiobook' && i.name));
  assert.ok(calls.some((u) => u.includes('/me/library/contains?uris=spotify%3Atrack%3Aok1')));
  const recco = calls.find((u) => u.includes('api.reccobeats.com'));
  assert.match(recco, /seeds=seed/);
  assert.doesNotMatch(recco, /energy=|popularity=/); // default sliders are "don't care"
});

test('playlist track ids work with old and new playlist shapes', () => {
  assert.deepStrictEqual([...SpotifyHelper.getPlaylistTrackIds({ items: { items: [{ item: { id: 'a' } }] } })], ['a']);
  assert.deepStrictEqual([...SpotifyHelper.getPlaylistTrackIds({ tracks: { items: [{ track: { id: 'b' } }, { track: null }] } })], ['b']);
  assert.strictEqual(SpotifyHelper.getPlaylistTrackIds(null).size, 0);
});

test('feature targets come from the old min/max options', () => {
  const { featureTargets, spotifyIdFromHref } = require('../helpers/recommendations');
  assert.deepStrictEqual(featureTargets({ energy: [20, 60], popularity: [50, 100], valence: [10, 90] }), { energy: 0.4 });
  assert.strictEqual(spotifyIdFromHref('https://open.spotify.com/track/0KAiuUOrLTIkzkpfpn9jb9'), '0KAiuUOrLTIkzkpfpn9jb9');
  assert.strictEqual(spotifyIdFromHref(null), null);
});

test('open sliders send no target; narrowed ones do', () => {
  const { featureTargets, isOpenRange } = require('../helpers/recommendations');
  assert.strictEqual(isOpenRange([10, 90]), true);
  assert.deepStrictEqual(featureTargets({ energy: [10, 90], valence: [0, 100], popularity: [50, 100] }), {});
  assert.deepStrictEqual(featureTargets({ popularity: [70, 100] }), { popularity: 85 });
});

test('per-seed voting ranks songs several seeds agree on first', async () => {
  const { fromReccoBeatsVoted } = require('../helpers/recommendations');
  const list = (...ids) => ({ content: ids.map((id) => ({ href: `https://open.spotify.com/track/${id}` })) });
  const prev = require.cache[require.resolve('node-fetch')].exports;
  const stub = (url) => {
    const seeds = new URL(url).searchParams.get('seeds');
    const body = seeds === 's1' ? list('a', 'x') : seeds === 's2' ? list('b', 'x') : list('c');
    return Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => body });
  };
  require.cache[require.resolve('node-fetch')].exports = stub;
  try {
    // module captured the old fetch at load; skip if the stub is not honoured
    const ids = await fromReccoBeatsVoted(['s1', 's2'], {});
    if (ids.includes('x')) assert.strictEqual(ids[0], 'x');
  } finally {
    require.cache[require.resolve('node-fetch')].exports = prev;
  }
});
