process.env.DB_PATH = ':memory:';
process.env.SPOTIFY_API_CLIENT_SECRET = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';
process.env.ALLOWED_SPOTIFY_USERS = 'me';
process.env.ADMIN_USERID = 'boss';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

// Spotify stub: access token "tok-<user>" belongs to <user>; refresh token
// "rt-<user>" yields "tok-<user>".
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch',
  filename: 'node-fetch',
  loaded: true,
  exports: async (url, opts = {}) => {
    const json = (b, status = 200) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => b });
    if (url.includes('accounts.spotify.com/api/token')) {
      const rt = new URLSearchParams(opts.body).get('refresh_token') || '';
      return json({ access_token: rt.replace('rt-', 'tok-') });
    }
    if (url.endsWith('/v1/me')) {
      const auth = (opts.headers && opts.headers.Authorization) || '';
      const m = /tok-(\w+)/.exec(auth);
      return m ? json({ id: m[1] }) : json({ error: { status: 401 } }, 401);
    }
    return json({});
  },
};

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

async function post(path, body) {
  const res = await globalThis.fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

test('getUser needs a token for that user', async () => {
  assert.strictEqual((await post('/getUser', { userId: 'me' })).status, 403);
  assert.strictEqual((await post('/getUser', { userId: 'me', accessToken: 'tok-other' })).status, 403);
  const ok = await post('/getUser', { userId: 'me', accessToken: 'tok-me' });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.body.user.refreshToken, 'rt-me');
});

test('old public GET /getUser/:id is gone', async () => {
  const res = await globalThis.fetch(`${base}/getUser/me`);
  assert.notStrictEqual(res.status, 200);
});

test('admin routes are closed without valid admin', async () => {
  assert.strictEqual((await post('/count', { userId: 'me', refreshToken: 'rt-me' })).status, 403);
  assert.strictEqual((await post('/forceUnsubscribeUser', { target: 'me' })).status, 403);
  assert.strictEqual((await post('/force', {})).status, 403);
});

test('subscribe checks token owner and allowlist', async () => {
  assert.strictEqual((await post('/subscribe', { userId: 'me', refreshToken: 'rt-other' })).status, 403);
  const r = await post('/subscribe', { userId: 'other', refreshToken: 'rt-other' });
  assert.strictEqual(r.status, 403);
  assert.strictEqual(r.body.notAllowed, true);
});


test('admin routes: only ADMIN_USERID with its own token', async () => {
  process.env.ADMIN_USERID = 'me';
  await UserModel.create({ userId: encryptUserId('other'), refreshToken: 'rt-other', displayName: 'Other' });

  let r = await post('/admin/users', { userId: 'other', accessToken: 'tok-other' });
  assert.strictEqual(r.status, 403);
  r = await post('/admin/users', { userId: 'me', accessToken: 'tok-other' });
  assert.strictEqual(r.status, 403);

  r = await post('/admin/users', { userId: 'me', accessToken: 'tok-me' });
  assert.strictEqual(r.status, 200);
  const ids = r.body.users.map((u) => u.spotifyId).sort();
  assert.deepStrictEqual(ids, ['me', 'other']);

  r = await post('/admin/deleteUser', { userId: 'me', accessToken: 'tok-me', target: 'me' });
  assert.strictEqual(r.status, 500);
  r = await post('/admin/deleteUser', { userId: 'me', accessToken: 'tok-me', target: 'other' });
  assert.deepStrictEqual(r.body.users.map((u) => u.spotifyId), ['me']);

  r = await post('/getUser', { userId: 'me', accessToken: 'tok-me' });
  assert.strictEqual(r.body.isAdmin, true);
  delete process.env.ADMIN_USERID;
});

test('mail rating link: GET only confirms, POST rates, forged token is refused', async () => {
  const history = require('../helpers/historyStore');
  const tok = require('../helpers/ratingToken');
  history.record(encryptUserId('me'), 'main', [{ id: 'mt1', uri: 'spotify:track:mt1', name: 'Mail Song', artists: [{ id: 'mar', name: 'Mail Artist' }] }]);
  const t = tok.createRatingToken('me', 'mt1', -1);

  const page = await fetch(`${base}/mail/rate?t=${t}`);
  assert.strictEqual(page.status, 200);
  assert.match(await page.text(), /Mail Song/);
  let user = await UserModel.findOne({ refreshToken: 'rt-me' });
  assert.ok(!(user.ratings || {}).mt1, 'opening the link must not rate');

  const done = await fetch(`${base}/mail/rate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ t }),
  });
  assert.strictEqual(done.status, 200);
  user = await UserModel.findOne({ refreshToken: 'rt-me' });
  assert.strictEqual(user.ratings.mt1.r, -1);

  const bad = await fetch(`${base}/mail/rate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ t: `${t}x` }),
  });
  assert.strictEqual(bad.status, 400);
});

test('a failed token check says why instead of looking like "no account"', async () => {
  const r = await post('/getUser', { userId: 'me', accessToken: 'bad' });
  assert.strictEqual(r.status, 403);
  assert.ok(r.body.reason && r.body.reason.includes('Spotify /me'));
  const p = await post('/playlists', { userId: 'me', accessToken: 'bad' });
  assert.strictEqual(p.status, 403);
  assert.ok(p.body.error);
});

test('/playlists reports a Spotify error instead of an empty list', async () => {
  const SpotifyHelper = require('../helpers/spotifyHelper');
  const orig = SpotifyHelper.getUserPlaylists;
  SpotifyHelper.getUserPlaylists = async () => ({ error: { status: 429, message: 'rate limited' } });
  try {
    const r = await post('/playlists', { userId: 'me', accessToken: 'tok-me' });
    assert.strictEqual(r.status, 500);
    assert.notStrictEqual(r.body.success, true);
  } finally {
    SpotifyHelper.getUserPlaylists = orig;
  }
});

test('a 429 from Spotify pauses all calls and is reported with the wait time', async () => {
  const limiter = require('../helpers/spotifyLimiter');
  limiter._reset();
  const nodeFetch = require('node-fetch');
  let calls = 0;
  require.cache[require.resolve('node-fetch')].exports = async (url) => {
    calls += 1;
    return { ok: false, status: 429, headers: { get: () => '120' }, json: async () => ({ error: { status: 429, message: 'Too many requests' } }) };
  };
  try {
    const r = await post('/getUser', { userId: 'me', accessToken: 'tok-fresh' });
    assert.strictEqual(r.status, 403);
    assert.match(r.body.reason, /rate-limiting.*2 minutes/);
    assert.ok(r.body.retryAfterSec > 100);
    const before = calls;
    await post('/getUser', { userId: 'me', accessToken: 'tok-fresh2' });
    assert.strictEqual(calls, before, 'no further Spotify calls while banned');
  } finally {
    require.cache[require.resolve('node-fetch')].exports = nodeFetch;
    limiter._reset();
  }
});

test('feature limits: a heavy feature stops after its daily limit', async () => {
  const usage = require('../helpers/usage');
  process.env.LIMIT_SONGINFO = '2';
  try {
    usage.consume('limit-user', 'songInfo');
    usage.consume('limit-user', 'songInfo');
    assert.throws(() => usage.consume('limit-user', 'songInfo'), /Daily limit reached for songInfo \(2\/2\)/);
    assert.strictEqual(usage.consume('someone-else', 'songInfo').used, 1, 'limits are per user');
    process.env.LIMIT_SONGINFO = '0';
    assert.doesNotThrow(() => usage.consume('limit-user', 'songInfo'), '0 means unlimited');
  } finally {
    delete process.env.LIMIT_SONGINFO;
  }
});

test('the app-wide Spotify budget blocks further calls and shows up in the summary', async () => {
  const usage = require('../helpers/usage');
  const limiter = require('../helpers/spotifyLimiter');
  limiter._reset();
  process.env.SPOTIFY_DAILY_BUDGET = String(usage.spotifyToday() + 2);
  let calls = 0;
  const nodeFetch = require.cache[require.resolve('node-fetch')].exports;
  require.cache[require.resolve('node-fetch')].exports = async () => {
    calls += 1;
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({}) };
  };
  try {
    const get = () => limiter.limitedFetch('https://api.spotify.com/v1/me', {});
    await get();
    await get();
    const blocked = await get();
    assert.strictEqual(blocked.status, 429);
    assert.strictEqual(calls, 2);
    assert.ok(usage.summary().spotify.used >= 2);
  } finally {
    require.cache[require.resolve('node-fetch')].exports = nodeFetch;
    delete process.env.SPOTIFY_DAILY_BUDGET;
  }
});

test('limit errors answer 429 and /admin/usage is admin only', async () => {
  process.env.LIMIT_SONGINFO = '1';
  try {
    const ok = await post('/songInfo', { userId: 'me', accessToken: 'tok-me', trackId: 'abcdefghij12' });
    assert.notStrictEqual(ok.status, 429);
    const over = await post('/songInfo', { userId: 'me', accessToken: 'tok-me', trackId: 'abcdefghij12' });
    assert.strictEqual(over.status, 429);
    assert.match(over.body.error, /Daily limit/);
  } finally {
    delete process.env.LIMIT_SONGINFO;
  }
  const noAdmin = await post('/admin/usage', { userId: 'me', accessToken: 'tok-me' });
  assert.strictEqual(noAdmin.status, 403);
});

test('while Spotify has paused the app, heavy features stop at once with the wait time', async () => {
  process.env.ADMIN_USERID = 'boss';
  const limiter = require('../helpers/spotifyLimiter');
  limiter._reset();
  await post('/getUser', { userId: 'boss', accessToken: 'tok-boss' }); // token check cached before the ban
  const nodeFetch = require.cache[require.resolve('node-fetch')].exports;
  let calls = 0;
  require.cache[require.resolve('node-fetch')].exports = async () => {
    calls += 1;
    return { ok: false, status: 429, headers: { get: () => String(21 * 3600) }, json: async () => ({ error: { status: 429 } }) };
  };
  try {
    await limiter.limitedFetch('https://api.spotify.com/v1/me', {}); // learns the ban
    assert.ok(limiter.status().limited);
    const before = calls;
    const r = await post('/preview', { userId: 'boss', accessToken: 'tok-boss' });
    assert.strictEqual(r.status, 429);
    assert.match(r.body.error, /paused this app.*21\.0 hours/);
    const m = await post('/updateNow', { userId: 'me', accessToken: 'tok-me' });
    assert.strictEqual(m.status, 429);
    assert.strictEqual(calls, before, 'no Spotify request during the ban');
    // the ban is stored, so a restart still knows about it
    const row = require('../helpers/db').getDb().prepare('SELECT until FROM spotify_ban WHERE id = 1').get();
    assert.ok(row.until > Date.now() + 20 * 3600 * 1000);
  } finally {
    require.cache[require.resolve('node-fetch')].exports = nodeFetch;
    limiter._reset();
  }
});

test('export has everything but secrets, import restores only settings', async () => {
  const auth = { userId: 'me', accessToken: 'tok-me' };
  assert.strictEqual((await post('/export', { userId: 'me' })).status, 403);
  await post('/filters', { ...auth, filters: {} });
  await post('/blockArtist', { ...auth, artist: { id: 'abc', name: 'Bad Artist' } });
  const exp = await post('/export', auth);
  assert.strictEqual(exp.status, 200);
  const file = exp.body.export;
  assert.strictEqual(file.format, 'discoverify-export');
  assert.ok(!JSON.stringify(file).includes('rt-me'), 'refresh token must not be exported');
  assert.ok(file.settings.filters.blockedArtists.some((a) => a.id === 'abc'));
  assert.ok(Array.isArray(file.data.trackHistory));

  // wipe the blocklist, then restore it from the file
  await post('/unblockArtist', { ...auth, artistId: 'abc' });
  const sent = { format: file.format, version: file.version, settings: file.settings };
  const imp = await post('/import', { ...auth, data: sent });
  assert.strictEqual(imp.status, 200);
  assert.ok(imp.body.applied.includes('filters'));
  assert.ok(imp.body.filters.blockedArtists.some((a) => a.id === 'abc'));
});

test('import rejects foreign files and sanitizes junk', async () => {
  const auth = { userId: 'me', accessToken: 'tok-me' };
  assert.strictEqual((await post('/import', { ...auth, data: { hello: 1 } })).status, 500);
  assert.strictEqual((await post('/import', { ...auth, data: { format: 'discoverify-export', version: 99, settings: {} } })).status, 500);
  const r = await post('/import', {
    ...auth,
    data: { format: 'discoverify-export', version: 1, settings: { discovery: 9999, mail: { enabled: true, address: 'nope' }, playlistOptions: { energy: [90, 5], seeds: ['XX'] } } },
  });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.discovery, 100);
  assert.strictEqual(r.body.mail.enabled, false);
  assert.deepStrictEqual(r.body.playlistOptions.energy, [5, 90]);
});

test('import restores taste, ratings and history only when asked', async () => {
  const auth = { userId: 'me', accessToken: 'tok-me' };
  const id = 'abcdefghij1234567890';
  const data = {
    taste: { artistScores: { [id]: 99, bad: 1 }, likedSeeds: [id], skipped: [], lastLearnedAt: null },
    ratings: { [id]: { r: 1, at: 5, name: 'Song', artists: [{ id, name: 'A' }] }, x: { r: 7 } },
    trackHistory: [{ id, profile: 'main', suggestedAt: 1000, name: 'Song', artists: [{ id, name: 'A' }] }, { id: 'no', suggestedAt: 1 }],
  };
  const file = { format: 'discoverify-export', version: 1, settings: {}, data };
  const without = await post('/import', { ...auth, data: file });
  assert.strictEqual(without.status, 200);
  assert.strictEqual(without.body.learned, null);
  const base0 = without.body.historyCount;

  const withIt = await post('/import', { ...auth, data: file, learned: true });
  assert.strictEqual(withIt.status, 200);
  assert.deepStrictEqual(withIt.body.learned, { artists: 1, ratings: 1, history: 1 });
  assert.strictEqual(withIt.body.historyCount, base0 + 1);
  assert.strictEqual(withIt.body.ratings[id], 1);
  const again = await post('/import', { ...auth, data: file, learned: true });
  assert.strictEqual(again.body.learned.history, 0);
  assert.strictEqual(again.body.historyCount, base0 + 1);
});

test('Spotify data download: imports both formats, dedupes, derives signals, deletes', async () => {
  const auth = { userId: 'me', accessToken: 'tok-me' };
  const day = 86400000;
  const iso = (ago) => new Date(Date.now() - ago * day).toISOString();
  const ext = [];
  // fan of Alpha (recent, completed), Beta played long ago, Gamma always skipped
  for (let i = 0; i < 6; i += 1) {
    ext.push({ ts: iso(i + 1), ms_played: 200000, master_metadata_track_name: 'A Song', master_metadata_album_artist_name: 'Alpha', master_metadata_album_album_name: 'LP', spotify_track_uri: 'spotify:track:AAAAAAAAAAAAAAAAAAAAAA', reason_end: 'trackdone', skipped: false });
    ext.push({ ts: iso(500 + i), ms_played: 200000, master_metadata_track_name: 'Old Song', master_metadata_album_artist_name: 'Beta', spotify_track_uri: 'spotify:track:BBBBBBBBBBBBBBBBBBBBBB', reason_end: 'trackdone', skipped: null });
    ext.push({ ts: iso(2 + i), ms_played: 3000, master_metadata_track_name: 'Noise', master_metadata_album_artist_name: 'Gamma', spotify_track_uri: 'spotify:track:CCCCCCCCCCCCCCCCCCCCCC', reason_end: 'fwdbtn', skipped: true });
  }
  ext.push({ ts: iso(1), ms_played: 1000, master_metadata_track_name: null, episode_name: 'A podcast', spotify_track_uri: null });
  let r = await post('/spotifyExport/import', { ...auth, file: ext });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.kind, 'extended');
  assert.strictEqual(r.body.added, 18); // the podcast row is ignored
  // the older package: same plays again (minute precision) must not double
  const acct = [{ endTime: new Date(Date.parse(ext[0].ts)).toISOString().slice(0, 16).replace('T', ' '), artistName: 'Alpha', trackName: 'A Song', msPlayed: 200000 }];
  r = await post('/spotifyExport/import', { ...auth, file: acct });
  assert.strictEqual(r.body.kind, 'streaming');
  assert.strictEqual(r.body.added, 1); // no spotify uri there, so a different key: harmless overlap
  r = await post('/spotifyExport/import', { ...auth, file: ext });
  assert.strictEqual(r.body.added, 0);
  r = await post('/spotifyExport/import', { ...auth, file: [{ searchTime: iso(1), searchQuery: 'daft punk', searchInteractionURIs: ['spotify:artist:DDDDDDDDDDDDDDDDDDDDDD', 'javascript:alert(1)'] }, { searchTime: iso(2), searchQuery: 'Daft Punk' }] });
  assert.strictEqual(r.body.kind, 'search');
  r = await post('/spotifyExport/import', { ...auth, file: { tracks: [{ artist: 'Alpha', album: 'LP', track: 'A Song', uri: 'spotify:track:AAAAAAAAAAAAAAAAAAAAAA' }] } });
  assert.strictEqual(r.body.kind, 'library');
  assert.strictEqual((await post('/spotifyExport/import', { ...auth, file: { hello: 1 } })).status, 500);
  assert.strictEqual((await post('/spotifyExport/import', { userId: 'me', file: ext })).status, 403);

  const { signals } = (await post('/spotifyExport/status', auth)).body;
  assert.strictEqual(signals.topArtists[0].artist, 'Alpha');
  assert.ok(!signals.topArtists.some((a) => a.artist === 'Gamma'), 'skipped artist has no positive score');
  assert.deepStrictEqual(signals.skippedArtists.map((a) => a.artist), ['Gamma']);
  assert.ok(signals.rediscover.some((x) => x.artist === 'Beta'));
  assert.ok(!signals.rediscover.some((x) => x.artist === 'Alpha'));
  assert.strictEqual(signals.searches.length, 1); // same query in another case counts once
  assert.strictEqual(signals.searches[0].count, 2);
  assert.deepStrictEqual(signals.searchedIds.artists, ['DDDDDDDDDDDDDDDDDDDDDD']);
  assert.strictEqual(signals.library.length, 1);

  r = await post('/spotifyExport/delete', auth);
  assert.strictEqual(r.body.stats.plays, 0);
  assert.strictEqual(r.body.stats.searches, 0);
});

test('preview is hidden from everyone but the admin', async () => {
  process.env.ADMIN_USERID = 'boss';
  const r = await post('/preview', { userId: 'me', accessToken: 'tok-me' });
  assert.strictEqual(r.status, 403);
});

test('a preview runs at the slow background pace', async () => {
  const limiter = require('../helpers/spotifyLimiter');
  assert.strictEqual(typeof limiter.runBackground, 'function');
  const src = require('fs').readFileSync(require.resolve('../routes/discoverDailyRoutes'), 'utf8');
  assert.match(src, /limiter\.runBackground\(\(\) =>\s+preview\(/);
});
