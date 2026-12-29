process.env.DB_PATH = ':memory:';
const test = require('node:test');
const assert = require('node:assert');

const calls = [];
let reply = { status: 200, body: { items: [] } };
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch',
  filename: 'node-fetch',
  loaded: true,
  exports: async (url) => {
    calls.push(url);
    return {
      ok: reply.status < 400, status: reply.status, headers: { get: () => null }, json: async () => reply.body,
    };
  },
};
const sync = require('../helpers/historySync');
const ex = require('../helpers/spotifyExport');

const item = (id, at, name = id, artist = 'Art') => ({
  played_at: at, track: { id, name, type: 'track', artists: [{ name: artist }], album: { name: 'LP' } },
});
const ID = (c) => c.repeat(22);
const T0 = Date.parse('2026-12-29T10:00:00.000Z');
const iso = (min, sec = 0) => new Date(T0 + min * 60000 + sec * 1000).toISOString();

test('first poll stores plays, second poll asks only for newer ones and adds each play once', async () => {
  calls.length = 0;
  reply = { status: 200, body: { items: [item(ID('A'), iso(0)), item(ID('B'), iso(4))] } };
  let r = await sync.pollUser('u1', 'tok');
  assert.deepStrictEqual([r.ok, r.added], [true, 2]);
  assert.ok(!calls[0].includes('after='));

  reply = { status: 200, body: { items: [item(ID('B'), iso(4)), item(ID('C'), iso(8))] } };
  r = await sync.pollUser('u1', 'tok');
  assert.strictEqual(r.added, 1); // B again: already stored
  assert.ok(calls[1].includes(`after=${T0 + 4 * 60000}`));
  assert.strictEqual(ex.stats('u1').plays, 3);
  assert.strictEqual(ex.pollState('u1').lastAdded, 1);
});

test('a play already in the data download (timestamp a few seconds off) is not counted twice', async () => {
  ex.importFile('u2', [{
    ts: iso(0, 20), ms_played: 200000, master_metadata_track_name: 'S', master_metadata_album_artist_name: 'Art',
    spotify_track_uri: `spotify:track:${ID('S')}`, reason_end: 'trackdone', skipped: false,
  }]);
  reply = { status: 200, body: { items: [item(ID('S'), iso(0, 50), 'S'), item(ID('T'), iso(5))] } };
  const r = await sync.pollUser('u2', 'tok');
  assert.strictEqual(r.added, 1);
  assert.strictEqual(ex.stats('u2').plays, 2);
});

test('a data download imported after polling replaces the polled rows instead of doubling them', () => {
  const plays = (id, at) => ex.addPolled('u3', [{ playedAt: at, id, name: 'N', artist: 'Art' }]);
  plays(ID('N'), iso(0, 40));
  plays(ID('M'), iso(30));
  ex.importFile('u3', [{
    ts: iso(1, 5), ms_played: 5000, master_metadata_track_name: 'N', master_metadata_album_artist_name: 'Art',
    spotify_track_uri: `spotify:track:${ID('N')}`, reason_end: 'fwdbtn', skipped: true,
  }]);
  assert.strictEqual(ex.stats('u3').plays, 2);
});

test('polled plays never make an artist a "mostly skipped" artist, export skips still do', () => {
  const now = T0 + 86400000;
  for (let i = 0; i < 10; i += 1) ex.addPolled('u4', [{ playedAt: iso(i * 10), id: ID('P'), name: `p${i}`, artist: 'Polled' }]);
  const rows = [];
  for (let i = 0; i < 6; i += 1) {
    rows.push({
      ts: iso(i * 10), ms_played: 3000, master_metadata_track_name: `x${i}`, master_metadata_album_artist_name: 'Skippy',
      spotify_track_uri: `spotify:track:${ID('K')}`, reason_end: 'fwdbtn', skipped: true,
    });
  }
  ex.importFile('u4', rows);
  const sig = ex.getSignals('u4', { now });
  assert.deepStrictEqual(sig.skippedArtists.map((a) => a.artist), ['Skippy']);
  assert.ok(sig.topArtists.some((a) => a.artist === 'Polled'));
});

test('errors are recorded and nothing is thrown; episodes are ignored', async () => {
  reply = { status: 429, body: {} };
  const r = await sync.pollUser('u5', 'tok');
  assert.strictEqual(r.ok, false);
  assert.match(ex.pollState('u5').lastError, /paused/);
  assert.deepStrictEqual(sync.toPlays({ items: [{ played_at: iso(0), track: { id: 'e', type: 'episode' } }] }), []);
});

test('runAll polls only users with the switch on and nothing while Spotify has paused the app', async () => {
  require('../helpers/spotifyLimiter')._reset(); // the 429 above paused the app
  reply = { status: 200, body: { items: [] } };
  calls.length = 0;
  const users = [{ userId: 'a', features: {} }, { userId: 'b', features: { historySync: false } }];
  const r = await sync.runAll(users, { getToken: async () => 'tok' });
  assert.strictEqual(r.users, 1);
  assert.strictEqual(calls.length, 1);
});

test('while Spotify has paused the app, the hourly job makes no request', async () => {
  reply = { status: 429, body: {} };
  await sync.pollUser('u6', 'tok'); // 429 starts the pause
  calls.length = 0;
  const r = await sync.runAll([{ userId: 'a', features: {} }], { getToken: async () => 'tok' });
  assert.deepStrictEqual([r.skipped, calls.length], [true, 0]);
  require('../helpers/spotifyLimiter')._reset();
});

// ---- skip estimate ----
const MIN = 60000;
/** A listening session: songs of the given lengths; run[i] = how long song i really ran (ms). */
function session(items, endTime = true) {
  const rows = [];
  let t = T0;
  items.forEach((it, i) => {
    t += it.run;
    // played_at = end of the play (endTime) or its start
    rows.push({ ts: endTime ? t : t - it.run, dur: it.dur, run: it.run, i });
  });
  return rows;
}
let seq = 0;
// real songs differ in length; that is what lets the two readings be told apart
const nextDur = () => 150000 + ((seq += 1) * 37000) % 120000;
const full = (n) => Array.from({ length: n }, () => { const dur = nextDur(); return { dur, run: dur }; });

test('end-time reading: cut-off songs are 1, finished songs 0, a pause is unknown', () => {
  const items = [...full(20), { dur: 200000, run: 40000 }, ...full(2), { dur: 200000, run: 200000 + 10 * MIN }, ...full(2)];
  const r = ex.estimateSkips(session(items));
  assert.strictEqual(r.mode, 'end');
  assert.strictEqual(r.est[20], 1);
  assert.strictEqual(r.est[21], 0);
  assert.strictEqual(r.est[23], null); // long gap = pause, not a skip
  assert.strictEqual(r.est[0], null); // nothing before it
});

test('start-time reading is recognised too, and the skip lands on the song that was cut off', () => {
  const items = [...full(20), { dur: 200000, run: 40000 }, ...full(4)];
  const r = ex.estimateSkips(session(items, false));
  assert.strictEqual(r.mode, 'start');
  assert.strictEqual(r.est[20], 1);
});

test('without enough matching gaps nothing is estimated', () => {
  const items = Array.from({ length: 30 }, (_, i) => ({ dur: 200000, run: 50000 + (i % 7) * 31000 }));
  const r = ex.estimateSkips(session(items));
  assert.strictEqual(r.mode, null);
  assert.ok(r.est.every((v) => v === null));
});

test('estimated skips make an artist "mostly skipped" only after many, and weigh half', () => {
  let uid = 0;
  const ids = () => `u${(uid += 1)}`.padEnd(22, 'x');
  let t = T0;
  const plays = [];
  const lens = []; // song lengths in play order
  const add = (artist, name, i, run, dur) => { t += run; plays.push({ playedAt: new Date(t).toISOString(), id: ids(i), name, artist, durationMs: dur }); lens.push(dur); };
  for (let i = 0; i < 24; i += 1) { const d = nextDur(); add('Filler', `f${i}`, i, d, d); }
  for (let i = 0; i < 8; i += 1) {
    add('Cutter', `s${i}`, i + 1, 30000, 200000);
    const d = nextDur(); add('Filler', `g${i}`, i + 2, d, d);
  }
  ex.addPolled('u7', plays);
  const info = ex.updateSkipEstimates('u7');
  assert.strictEqual(info.mode, 'end');
  const sig = ex.getSignals('u7', { now: t + 1000 });
  assert.ok(!sig.skippedArtists.some((a) => a.artist === 'Cutter')); // 8 x 0.5 = 4 < 5
  const more = [];
  for (let i = 0; i < 4; i += 1) {
    t += 30000; more.push({ playedAt: new Date(t).toISOString(), id: ids(i + 5), name: `m${i}`, artist: 'Cutter', durationMs: 200000 });
    const d = nextDur(); t += d; more.push({ playedAt: new Date(t).toISOString(), id: ids(i + 6), name: `n${i}`, artist: 'Filler', durationMs: d });
  }
  ex.addPolled('u7', more);
  ex.updateSkipEstimates('u7');
  const sig2 = ex.getSignals('u7', { now: t + 1000 });
  assert.ok(sig2.skippedArtists.some((a) => a.artist === 'Cutter'));
  assert.ok(!sig2.skippedArtists.some((a) => a.artist === 'Filler'));
});
