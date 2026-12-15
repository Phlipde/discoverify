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
  if (url.includes('/v1/me/top/tracks')) return respond({ items: [{ artists: [{ id: 'B' }] }] });
  if (url.includes('/v1/playlists/seedpl/items')) {
    return respond({ items: [{ item: { id: 's1', type: 'track' } }, { item: { id: 'ep', type: 'episode' } }, { track: { id: 's2' } }] });
  }
  return respond({});
};
require.cache[require.resolve('node-fetch')] = { id: 'node-fetch', filename: 'node-fetch', loaded: true, exports: fetchStub };

const UserModel = require('../models/userSchema');
const SpotifyHelper = require('../helpers/spotifyHelper');
const UserController = require('../controllers/userController');
const history = require('../helpers/historyStore');
const taste = require('../helpers/taste');
const archive = require('../helpers/archive');
const notifier = require('../helpers/notifier');
const { profilesOf } = require('../helpers/profiles');

const seeds = { artists: [], tracks: ['seed'] };

test('no-repeat: new tracks first, earlier suggestions only as backfill', async () => {
  const user = await UserModel.create({ userId: 'u-norepeat', refreshToken: 'r' });
  recIds = ['a1', 'b1'];
  await SpotifyHelper.getTracks(user, 'me', new Set(), seeds, 't');
  recIds = ['a1', 'b1', 'c1'];
  const uris = await SpotifyHelper.getTracks(user, 'me', new Set(), seeds, 't');
  assert.strictEqual(uris[0], 'spotify:track:c1');
  assert.strictEqual(uris.length, 3);
  assert.strictEqual(user.lastRun.fresh, 1);
  assert.strictEqual(history.count('u-norepeat'), 3);
});

test('no-repeat off keeps the recommendation order', async () => {
  const user = await UserModel.create({ userId: 'u-off', refreshToken: 'r', features: { noRepeat: false } });
  recIds = ['a1'];
  await SpotifyHelper.getTracks(user, 'me', new Set(), seeds, 't');
  const uris = await SpotifyHelper.getTracks(user, 'me', new Set(), seeds, 't');
  assert.deepStrictEqual(uris, ['spotify:track:a1']);
  assert.strictEqual(user.lastRun.fresh, 1);
});

test('dry run does not record history', async () => {
  const user = await UserModel.create({ userId: 'u-dry', refreshToken: 'r' });
  recIds = ['a1'];
  await SpotifyHelper.getTracks(user, 'me', new Set(), seeds, 't', null, new Set(), true);
  assert.strictEqual(history.count('u-dry'), 0);
});

test('extra profiles write to their own target and skip tracks taken today', async () => {
  const user = await UserModel.create({ userId: 'u-multi', refreshToken: 'r' });
  user.extraPlaylists = [{ id: 'e1', name: 'Chill', playlistOptions: user.playlistOptions }];
  const [main, extra] = profilesOf(user, 'Discover Daily');
  const taken = new Set();
  recIds = ['a1', 'b1'];
  await SpotifyHelper.getTracks(user, 'me', new Set(), seeds, 't', main, taken);
  recIds = ['a1', 'b1', 'c1', 'd1'];
  const uris = await SpotifyHelper.getTracks(user, 'me', new Set(), seeds, 't', extra, taken);
  assert.deepStrictEqual(uris.sort(), ['spotify:track:c1', 'spotify:track:d1']);
  assert.deepStrictEqual(user.extraPlaylists[0].recentTracks.map((t) => t.id).sort(), ['c1', 'd1']);
  assert.deepStrictEqual(history.since('u-multi', 'e1', 0).map((r) => r.id).sort(), ['c1', 'd1']);
});

test('negative seeds go to ReccoBeats when learning is on', async () => {
  const user = await UserModel.create({ userId: 'u-neg', refreshToken: 'r', taste: { skipped: ['zz1'] } });
  calls.length = 0;
  recIds = ['a1'];
  await SpotifyHelper.getTracks(user, 'me', new Set(), seeds, 't');
  assert.ok(calls.some((c) => c.url.includes('negativeSeeds=zz1')));
});

test('taste scoring: likes and plays raise, skips lower', () => {
  const tr = [
    { id: 't1', artists: [{ id: 'A' }] },
    { id: 't2', artists: [{ id: 'B' }] },
    { id: 't3', artists: [{ id: 'C' }] },
    { id: 't4', artists: [{ id: 'D' }] },
    { id: 't5', artists: [{ id: 'E' }] },
  ];
  const played = new Set(['t1', 't2', 't3']);
  const { taste: t, stats } = taste.score(null, tr, played, [true, false, false, false, false]);
  assert.strictEqual(t.artistScores.A, 2);
  assert.strictEqual(t.artistScores.B, 1);
  assert.strictEqual(t.artistScores.D, -0.5);
  assert.deepStrictEqual(t.likedSeeds, ['t1']);
  assert.deepStrictEqual(t.skipped.sort(), ['t4', 't5']);
  assert.deepStrictEqual(stats, { played: 3, liked: 1, skipped: 2 });
});

test('taste scoring: nothing counts as skipped on a day you did not listen', () => {
  const tr = [{ id: 't1', artists: [{ id: 'A' }] }, { id: 't2', artists: [{ id: 'B' }] }];
  const { taste: t } = taste.score(null, tr, new Set(), [false, false]);
  assert.deepStrictEqual(t.artistScores, {});
  assert.deepStrictEqual(t.skipped, []);
});

test('rank drops often-skipped artists and puts liked ones first', () => {
  const tr = [
    { id: '1', artists: [{ id: 'X' }] },
    { id: '2', artists: [{ id: 'Y' }] },
    { id: '3', artists: [{ id: 'Z' }] },
  ];
  const { kept, dropped } = taste.rank(tr, { artistScores: { X: -4, Z: 3 } });
  assert.deepStrictEqual(kept.map((t) => t.id), ['3', '2']);
  assert.strictEqual(dropped[0].track.id, '1');
});

test('archive: daily by default, weekly only on Sundays, off never', () => {
  const sunday = new Date('2026-12-13T10:00:00+01:00');
  const monday = new Date('2026-12-14T10:00:00+01:00');
  assert.strictEqual(archive.isDue({ features: {} }, monday), true);
  assert.strictEqual(archive.isDue({ features: { archive: 'off' } }, monday), false);
  assert.strictEqual(archive.isDue({ features: { archive: 'weekly' } }, monday), false);
  assert.strictEqual(archive.isDue({ features: { archive: 'weekly' } }, sunday), true);
  assert.strictEqual(
    archive.isDue({ features: {}, archive: { lastArchivedAt: monday.getTime() - 3600e3 } }, monday),
    false
  );
});

test('archive appends only tracks not archived yet', async () => {
  const user = await UserModel.create({ userId: 'u-arch', refreshToken: 'r', archive: { playlistId: 'arch' } });
  const now = Date.now();
  history.record('u-arch', 'main', [{ id: 'a1', uri: 'spotify:track:a1' }], now - 2 * 86400e3);
  history.record('u-arch', 'main', [{ id: 'b1', uri: 'spotify:track:b1' }], now - 1000);
  history.record('u-arch', 'e1', [{ id: 'c1', uri: 'spotify:track:c1' }], now - 1000);
  user.archive.lastArchivedAt = now - 86400e3;
  calls.length = 0;
  const n = await archive.run(user, 'me', 't', SpotifyHelper, now);
  assert.strictEqual(n, 1);
  const add = calls.find((c) => c.url.includes('/playlists/arch/items'));
  assert.deepStrictEqual(JSON.parse(add.opts.body).uris, ['spotify:track:b1']);
  assert.strictEqual(user.archive.lastArchivedAt, now);
});

test('notifier posts to ntfy when configured and never throws', async () => {
  process.env.NTFY_URL = 'https://ntfy.example/discoverify';
  calls.length = 0;
  const r = await notifier.notify('Titel', 'Text');
  assert.deepStrictEqual(r.channels, ['ntfy']);
  const sent = calls.find((c) => c.url === 'https://ntfy.example/discoverify');
  assert.match(sent.opts.headers.Title, /^=\?UTF-8\?B\?/);
  delete process.env.NTFY_URL;
  const none = await notifier.notify('Titel', 'Text');
  assert.deepStrictEqual(none.channels, []);
});

test('add, edit and remove an extra playlist', async () => {
  const { encryptUserId } = require('../helpers/userIdCrypto');
  await UserModel.create({ userId: encryptUserId('me-extra'), refreshToken: 'r' });
  let state = await UserController.addExtraPlaylist('me-extra', 'Daily Chill', 'chill');
  assert.strictEqual(state.extraPlaylists.length, 1);
  const e = state.extraPlaylists[0];
  assert.deepStrictEqual(e.playlistOptions.energy, [0, 45]);
  state = await UserController.updateExtraPlaylist('me-extra', e.id, {
    name: '  Fokus ',
    playlistOptions: { seeds: ['ST', 'XX'], energy: [90, 20], valence: 'bad' },
  });
  const u = state.extraPlaylists[0];
  assert.strictEqual(u.name, 'Fokus');
  assert.deepStrictEqual(u.playlistOptions.seeds, ['ST']);
  assert.deepStrictEqual(u.playlistOptions.energy, [20, 90]);
  assert.deepStrictEqual(u.playlistOptions.valence, e.playlistOptions.valence);
  state = await UserController.removeExtraPlaylist('me-extra', e.id);
  assert.strictEqual(state.extraPlaylists.length, 0);
});

test('feature settings are sanitized', () => {
  assert.deepStrictEqual(
    UserController.sanitizeFeatures({ noRepeat: false, archive: 'hourly' }, {}),
    { noRepeat: false, learning: true, releaseRadar: true, archive: 'daily' }
  );
});

test('playlist info strips HTML and reads the new items field', () => {
  const info = SpotifyHelper.playlistInfo({
    id: 'p', name: 'Mix', public: false, collaborative: true,
    description: 'Hi <a href="x">there</a> &amp; you',
    images: [{ url: 'big' }, { url: 'small' }],
    items: { total: 42 }, owner: { id: 'me', display_name: 'Philipp' },
    external_urls: { spotify: 'https://open.spotify.com/playlist/p' },
  });
  assert.deepStrictEqual(info, {
    id: 'p', name: 'Mix', image: 'big', thumb: 'small', trackCount: 42,
    owner: 'Philipp', public: false, collaborative: true,
    description: 'Hi there & you', url: 'https://open.spotify.com/playlist/p',
  });
});

const { summarize } = require('../helpers/stats');

test('discovery slider: high keeps known artists out, low puts them first', async () => {
  const user = await UserModel.create({ userId: 'u-disc', refreshToken: 'r' });
  const pool = ['A', 'B', 'C', 'D'].map((a) => ({ id: a.toLowerCase(), artists: [{ id: a }] }));
  const many = [...pool, ...Array.from({ length: 10 }, (_, i) => ({ id: `n${i}`, artists: [{ id: `N${i}` }] }))];
  const high = await SpotifyHelper.applyDiscovery(user, many, 90, 't');
  assert.ok(high.pool.every((t) => !['a', 'b'].includes(t.id)));
  assert.deepStrictEqual(high.dropped.map((d) => d.track.id).sort(), ['a', 'b']);
  const highFew = await SpotifyHelper.applyDiscovery(user, pool, 90, 't');
  assert.deepStrictEqual(highFew.pool.map((t) => t.id), ['c', 'd', 'a', 'b']);
  const low = await SpotifyHelper.applyDiscovery(user, pool, 10, 't');
  assert.deepStrictEqual(low.pool.map((t) => t.id), ['a', 'b', 'c', 'd']);
  const mid = await SpotifyHelper.applyDiscovery(user, pool, 50, 't');
  assert.deepStrictEqual(mid.pool, pool);
});

test('seeds can come from a playlist (tracks only)', async () => {
  const user = await UserModel.create({ userId: 'u-seedpl', refreshToken: 'r', features: { learning: false } });
  const seeds = await SpotifyHelper.seedsFor(user, user.playlistOptions, 't', {
    seedSource: { type: 'playlist', playlistId: 'seedpl' },
  });
  assert.deepStrictEqual(seeds.tracks.sort(), ['s1', 's2']);
  assert.deepStrictEqual(seeds.artists, []);
});

test('seed source and discovery are sanitized', async () => {
  const { encryptUserId } = require('../helpers/userIdCrypto');
  await UserModel.create({ userId: encryptUserId('me-src'), refreshToken: 'r' });
  let st = await UserController.updateSourcing('me-src', 'main', { seedSource: { type: 'playlist', playlistId: 'p9' }, discovery: 250 });
  assert.deepStrictEqual(st.seedSource, { type: 'playlist', playlistId: 'p9' });
  assert.strictEqual(st.discovery, 100);
  st = await UserController.updateSourcing('me-src', 'main', { seedSource: { type: 'weird' } });
  assert.deepStrictEqual(st.seedSource, { type: 'top', playlistId: null });
});

test('stats: like rates per week, artist and genre', () => {
  const now = new Date('2026-12-14T12:00:00').getTime();
  const rows = [
    { id: '1', profile: 'main', suggestedAt: now - 1000, artists: [{ id: 'A', name: 'Ann' }] },
    { id: '2', profile: 'main', suggestedAt: now - 2000, artists: [{ id: 'A', name: 'Ann' }] },
    { id: '3', profile: 'e1', suggestedAt: now - 3000, artists: [{ id: 'B', name: 'Bob' }] },
    { id: '4', profile: 'main', suggestedAt: now - 9 * 86400e3, artists: [{ id: 'B', name: 'Bob' }] },
  ];
  const s = summarize({
    rows,
    liked: [true, false, true, false],
    genresByArtist: new Map([['A', ['indie']], ['B', ['indie', 'rock']]]),
    profiles: { main: 'Discover Daily', e1: 'Chill' },
    taste: { artistScores: { A: 3, B: -4 } },
    total: 4,
    now,
  });
  assert.strictEqual(s.liked, 2);
  assert.strictEqual(s.likeRate, 50);
  assert.strictEqual(s.weeks[s.weeks.length - 1].suggested, 3);
  assert.strictEqual(s.weeks[s.weeks.length - 1].liked, 2);
  assert.deepStrictEqual(s.profiles.find((p) => p.key === 'e1'), { key: 'e1', name: 'Chill', suggested: 1, liked: 1, rate: 100 });
  assert.deepStrictEqual(s.bestGenres.map((g) => [g.genre, g.rate]), [['indie', 50]]);
  assert.strictEqual(s.topArtists[0].name, 'Ann');
  assert.strictEqual(s.learning.favourites[0].name, 'Ann');
  assert.strictEqual(s.learning.avoided[0].name, 'Bob');
});

const { radarTrackIds, releasedAt } = require('../helpers/releaseRadar');

test('ratings move artist scores and can be undone', () => {
  const track = { id: 't1', artists: [{ id: 'A' }] };
  let t = taste.applyRating(null, track, 1, 0);
  assert.strictEqual(t.artistScores.A, 3);
  assert.deepStrictEqual(t.likedSeeds, ['t1']);
  t = taste.applyRating(t, track, -1, 1);
  assert.strictEqual(t.artistScores.A, -3);
  assert.deepStrictEqual(t.likedSeeds, []);
  assert.deepStrictEqual(t.skipped, ['t1']);
  t = taste.applyRating(t, track, 0, -1);
  assert.strictEqual(t.artistScores.A, 0);
  assert.deepStrictEqual(t.skipped, []);
});

test('thumbs down keeps a track out for good', async () => {
  const user = await UserModel.create({
    userId: 'u-thumb', refreshToken: 'r', features: { noRepeat: false, releaseRadar: false },
    ratings: { a1: { r: -1, at: 1 } },
  });
  recIds = ['a1', 'b1'];
  const uris = await SpotifyHelper.getTracks(user, 'me', new Set(), seeds, 't');
  assert.deepStrictEqual(uris, ['spotify:track:b1']);
  assert.ok(user.recentlyBlocked.some((b) => b.id === 'a1' && /thumbs down/.test(b.reason)));
});

test('release radar: only recent releases of liked artists', async () => {
  assert.strictEqual(releasedAt({ release_date: '2026' }), null);
  const ids = await radarTrackIds({ artistScores: { FAV: 5, NOPE: -2 } }, 't');
  assert.deepStrictEqual(ids, ['d1']);
});

test('release radar tracks go first in the main playlist', async () => {
  const user = await UserModel.create({ userId: 'u-radar', refreshToken: 'r', taste: { artistScores: { FAV: 5 } } });
  recIds = ['a1', 'b1'];
  const uris = await SpotifyHelper.getTracks(user, 'me', new Set(), seeds, 't');
  assert.strictEqual(uris[0], 'spotify:track:d1');
});

test('rateTrack sanitizes input', async () => {
  const { encryptUserId } = require('../helpers/userIdCrypto');
  await UserModel.create({ userId: encryptUserId('me-rate'), refreshToken: 'r' });
  let st = await UserController.rateTrack('me-rate', { id: 'x1', name: 'X', artists: [{ id: 'A', name: 'Ann' }, { bad: 1 }] }, 5);
  assert.deepStrictEqual(st.ratings, {});
  st = await UserController.rateTrack('me-rate', { id: 'x1', name: 'X', artists: [{ id: 'A', name: 'Ann' }] }, 1);
  assert.deepStrictEqual(st.ratings, { x1: 1 });
  st = await UserController.rateTrack('me-rate', { id: 'x1', artists: [{ id: 'A' }] }, 0);
  assert.deepStrictEqual(st.ratings, {});
});

test('more like this fills the bonus playlist starting with the picked song', async () => {
  const user = await UserModel.create({ userId: 'u-bonus', refreshToken: 'r', bonus: { playlistId: null } });
  recIds = ['b1', 'c1'];
  calls.length = 0;
  const bonus = await SpotifyHelper.buildBonusPlaylist(user, 'me', 'a1', 't');
  assert.strictEqual(bonus.playlistId, 'newpl');
  assert.strictEqual(bonus.seed.name, 'A');
  const put = calls.find((c) => c.url.endsWith('/v1/playlists/newpl/items') && c.opts.method === 'PUT');
  assert.strictEqual(JSON.parse(put.opts.body).uris[0], 'spotify:track:a1');
  assert.strictEqual(history.since('u-bonus', 'bonus', 0).length, 2);
});

const { preview, reasons } = require('../helpers/preview');

test('preview explains picks, compares settings and writes nothing', async () => {
  const user = await UserModel.create({
    userId: 'u-prev', refreshToken: 'r',
    seedSource: { type: 'playlist', playlistId: 'seedpl' },
    taste: { artistScores: { B: 2 } },
    features: { releaseRadar: false },
  });
  recIds = ['a1', 'b1', 'c1'];
  calls.length = 0;
  const res = await preview(user, 'me', 'main', 't', { discovery: 90 });
  assert.deepStrictEqual(res.current.tracks.map((t) => t.id).sort(), ['a1', 'b1', 'c1']);
  const b = res.current.tracks.find((t) => t.id === 'b1');
  assert.strictEqual(b.source, 'reccobeats');
  assert.strictEqual(b.bucket, 'new');
  assert.ok(b.reasons.some((r) => /score \+2/.test(r)));
  assert.strictEqual(res.current.tracks[0].id, 'b1');
  // discovery 90: the known artist (A) moves to the end
  assert.strictEqual(res.changed.tracks[res.changed.tracks.length - 1].id, 'a1');
  assert.strictEqual(res.diff.kept, 3);
  assert.strictEqual(history.count('u-prev'), 0);
  assert.ok(!calls.some((c) => (c.opts.method === 'PUT' || c.opts.method === 'POST') && c.url.includes('api.spotify.com')));
  const saved = await UserModel.findOne({ userId: 'u-prev' });
  assert.deepStrictEqual(saved.recentTracks, []);
});

test('reasons describe backfill and passed-over artists', () => {
  const r = reasons({ bucket: 'older', artistScore: -2, knownArtist: false }, 80);
  assert.ok(r.some((x) => /earlier day/.test(x)));
  assert.ok(r.some((x) => /passed over/.test(x)));
  assert.ok(r.some((x) => /New artist for you: kept/.test(x)));
});

test('stats: genre map sizes, edges and new genres', () => {
  const now = new Date('2026-12-14T12:00:00').getTime();
  const rows = [
    { id: '1', profile: 'main', suggestedAt: now, artists: [{ id: 'A', name: 'Ann' }] },
    { id: '2', profile: 'main', suggestedAt: now, artists: [{ id: 'B', name: 'Bob' }] },
    { id: '3', profile: 'main', suggestedAt: now, artists: [{ id: 'B', name: 'Bob' }] },
  ];
  const s = summarize({
    rows,
    liked: [true, false, false],
    ratings: {},
    genresByArtist: new Map([['A', ['indie', 'rock']], ['B', ['jazz', 'rock']]]),
    profiles: { main: 'Discover Daily' },
    taste: null,
    total: 3,
    now,
  });
  const m = s.genreMap;
  const byName = Object.fromEntries(m.nodes.map((n) => [n.genre, n]));
  assert.strictEqual(byName.rock.tracks, 3);
  assert.strictEqual(byName.rock.isNew, false); // A is liked, so rock is known
  assert.strictEqual(byName.indie.isNew, false);
  assert.strictEqual(byName.jazz.isNew, true);
  assert.strictEqual(byName.jazz.tracks, 2);
  assert.deepStrictEqual(
    m.edges.map((e) => [e.a, e.b, e.weight]).sort(),
    [['indie', 'rock', 1], ['jazz', 'rock', 1]]
  );
});
