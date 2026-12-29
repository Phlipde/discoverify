// Import of Spotify's own "download your data" packages (Account privacy page).
//
// Two packages exist (see docs in the PR; formats are NOT verified against a
// real file, so the parser is tolerant and ignores what it does not know):
//  - "Account data":      StreamingHistory_music_N.json  {endTime, artistName, trackName, msPlayed}
//                         SearchQueries.json              {searchTime, searchQuery, searchInteractionURIs?}
//                         YourLibrary.json                {tracks:[{artist, album, track, uri}], ...}
//  - "Extended history":  Streaming_History_Audio_YYYY[-YYYY]_N.json
//                         {ts, ms_played, master_metadata_track_name, master_metadata_album_artist_name,
//                          master_metadata_album_album_name, spotify_track_uri, reason_end, skipped, ...}
//
// The files are personal data. They are stored only in the SQLite file on the
// user's own server (backend/data, which is git-ignored), never in the repo.
const { getDb } = require('./db');

const DAY = 86400000;
const HALF_LIFE_DAYS = 180;
const FULL_PLAY_MS = 30000; // Spotify counts a stream from 30 s
const MAX_ROWS_PER_FILE = 2000000;

let ready = false;
function db() {
  const conn = getDb();
  if (!ready) {
    conn.exec(`CREATE TABLE IF NOT EXISTS export_plays (
      user_key TEXT NOT NULL,
      minute INTEGER NOT NULL,
      track_key TEXT NOT NULL,
      track_id TEXT,
      name TEXT NOT NULL,
      artist TEXT NOT NULL,
      album TEXT,
      ms INTEGER NOT NULL,
      skipped INTEGER NOT NULL,
      PRIMARY KEY (user_key, minute, track_key)
    )`);
    conn.exec(`CREATE TABLE IF NOT EXISTS export_searches (
      user_key TEXT NOT NULL,
      ts INTEGER NOT NULL,
      query TEXT NOT NULL,
      uris TEXT,
      PRIMARY KEY (user_key, ts, query)
    )`);
    conn.exec(`CREATE TABLE IF NOT EXISTS export_library (
      user_key TEXT NOT NULL,
      track_key TEXT NOT NULL,
      track_id TEXT,
      name TEXT NOT NULL,
      artist TEXT NOT NULL,
      PRIMARY KEY (user_key, track_key)
    )`);
    // 'export' = from Spotify's data download (knows skips and play time),
    // 'poll' = read later from recently-played (no skip information at all)
    if (!conn.prepare('PRAGMA table_info(export_plays)').all().some((c) => c.name === 'src')) {
      conn.exec("ALTER TABLE export_plays ADD COLUMN src TEXT NOT NULL DEFAULT 'export'");
    }
    // polled plays only: exact time (ms), track length and the skip estimate (see estimateSkips)
    for (const col of ['ts', 'dur', 'est']) {
      if (!conn.prepare('PRAGMA table_info(export_plays)').all().some((c) => c.name === col)) {
        conn.exec(`ALTER TABLE export_plays ADD COLUMN ${col} INTEGER`);
      }
    }
    conn.exec(`CREATE TABLE IF NOT EXISTS export_poll_state (
      user_key TEXT PRIMARY KEY,
      after_ms INTEGER NOT NULL DEFAULT 0,
      last_at INTEGER,
      last_added INTEGER NOT NULL DEFAULT 0,
      last_error TEXT
    )`);
    ready = true;
  }
  return conn;
}

const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
const clip = (s, n) => String(s || '').trim().slice(0, n);
const TRACK_URI = /^spotify:track:([A-Za-z0-9]{10,30})$/;
const trackIdOf = (uri) => {
  const m = TRACK_URI.exec(String(uri || ''));
  return m ? m[1] : null;
};
const nameKey = (artist, name) => `${norm(artist)}|${norm(name)}`;
const trackKey = (id, artist, name) => id || nameKey(artist, name);

/** "2021-03-04 12:34" (account data, UTC) or ISO "2021-03-04T12:34:56Z" -> epoch ms, or null */
function parseTime(v) {
  if (typeof v !== 'string') return null;
  const s = /^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(v) ? `${v.replace(' ', 'T')}${v.length === 16 ? ':00' : ''}Z` : v;
  const t = Date.parse(s);
  return Number.isFinite(t) && t > 0 && t < Date.now() + DAY ? t : null;
}

/** What kind of file is this? */
function detect(json) {
  if (Array.isArray(json)) {
    const first = json.find((x) => x && typeof x === 'object');
    if (!first) return 'empty';
    if ('searchQuery' in first) return 'search';
    if ('master_metadata_track_name' in first || 'spotify_track_uri' in first || 'episode_name' in first
      || ('ts' in first && 'ms_played' in first)) return 'extended';
    if ('trackName' in first && 'endTime' in first) return 'streaming';
    return 'unknown';
  }
  if (json && typeof json === 'object' && Array.isArray(json.tracks)) return 'library';
  return 'unknown';
}

function toPlay(row, kind) {
  if (!row || typeof row !== 'object') return null;
  let ts; let ms; let name; let artist; let album = ''; let id = null; let skipped = false;
  if (kind === 'extended') {
    ts = parseTime(row.ts);
    ms = Number(row.ms_played);
    name = row.master_metadata_track_name;
    artist = row.master_metadata_album_artist_name;
    album = row.master_metadata_album_album_name || '';
    id = trackIdOf(row.spotify_track_uri);
    skipped = row.skipped === true || (ms < FULL_PLAY_MS && row.reason_end !== 'trackdone');
  } else {
    ts = parseTime(row.endTime);
    ms = Number(row.msPlayed);
    name = row.trackName;
    artist = row.artistName;
    skipped = ms < FULL_PLAY_MS;
  }
  // podcasts and rows without metadata (known to happen in the extended export) are not music taste
  if (!ts || !Number.isFinite(ms) || ms < 0 || !name || !artist) return null;
  name = clip(name, 300);
  artist = clip(artist, 300);
  return {
    minute: Math.floor(ts / 60000),
    key: trackKey(id, artist, name),
    id,
    name,
    artist,
    album: clip(album, 300),
    ms: Math.round(ms),
    skipped: skipped ? 1 : 0,
  };
}

function inTransaction(conn, fn) {
  conn.exec('BEGIN');
  try {
    const out = fn();
    conn.exec('COMMIT');
    return out;
  } catch (e) {
    conn.exec('ROLLBACK');
    throw e;
  }
}

/**
 * Stores one parsed JSON file. Safe to repeat: rows are keyed by minute+track,
 * so the same file, or the same play in both packages, is stored once.
 * @returns {{kind: string, rows: number, added: number}}
 */
function importFile(userKey, json) {
  const kind = detect(json);
  if (kind === 'empty') return { kind, rows: 0, added: 0 };
  if (kind === 'unknown') throw new Error('This file is not a Spotify streaming history, search or library file.');
  const conn = db();
  let rows = 0;
  let added = 0;

  if (kind === 'extended' || kind === 'streaming') {
    if (json.length > MAX_ROWS_PER_FILE) throw new Error('The file is too large');
    const ins = conn.prepare(`INSERT OR IGNORE INTO export_plays
      (user_key, minute, track_key, track_id, name, artist, album, ms, skipped) VALUES (?,?,?,?,?,?,?,?,?)`);
    // A play we read from recently-played earlier is the same play as the one in
    // this file (the two timestamps can differ by a few seconds): the file's row
    // knows the play time and skips, so it replaces the polled one.
    const polled = conn.prepare("SELECT MIN(minute) m FROM export_plays WHERE user_key = ? AND src = 'poll'").get(userKey);
    const polledFrom = polled && polled.m !== null && polled.m !== undefined ? Number(polled.m) - 1 : null;
    const dropNear = conn.prepare("DELETE FROM export_plays WHERE user_key = ? AND src = 'poll' AND minute BETWEEN ? AND ? AND (track_key = ? OR track_key = ?)");
    inTransaction(conn, () => {
      for (const row of json) {
        const p = toPlay(row, kind);
        if (!p) continue;
        rows += 1;
        if (polledFrom !== null && p.minute >= polledFrom) {
          dropNear.run(userKey, p.minute - 1, p.minute + 1, p.key, nameKey(p.artist, p.name));
        }
        added += Number(ins.run(userKey, p.minute, p.key, p.id, p.name, p.artist, p.album, p.ms, p.skipped).changes);
      }
    });
  } else if (kind === 'search') {
    const ins = conn.prepare('INSERT OR IGNORE INTO export_searches (user_key, ts, query, uris) VALUES (?,?,?,?)');
    inTransaction(conn, () => {
      for (const row of json) {
        const query = clip(row && row.searchQuery, 200);
        const ts = parseTime(row && row.searchTime);
        if (!query || !ts) continue;
        const uris = (Array.isArray(row.searchInteractionURIs) ? row.searchInteractionURIs : [])
          .filter((u) => typeof u === 'string' && /^spotify:(track|artist|album):[A-Za-z0-9]+$/.test(u)).slice(0, 10);
        rows += 1;
        added += Number(ins.run(userKey, ts, query, uris.length ? uris.join(',') : null).changes);
      }
    });
  } else if (kind === 'library') {
    const ins = conn.prepare('INSERT OR IGNORE INTO export_library (user_key, track_key, track_id, name, artist) VALUES (?,?,?,?,?)');
    inTransaction(conn, () => {
      for (const t of json.tracks) {
        const name = clip(t && t.track, 300);
        const artist = clip(t && t.artist, 300);
        if (!name || !artist) continue;
        const id = trackIdOf(t.uri);
        rows += 1;
        added += Number(ins.run(userKey, trackKey(id, artist, name), id, name, artist).changes);
      }
    });
  }
  return { kind, rows, added };
}

function stats(userKey) {
  const c = db();
  const p = c.prepare('SELECT COUNT(*) n, MIN(minute) a, MAX(minute) b FROM export_plays WHERE user_key = ?').get(userKey);
  return {
    plays: Number(p.n),
    firstPlay: p.n ? new Date(p.a * 60000).toISOString() : null,
    lastPlay: p.n ? new Date(p.b * 60000).toISOString() : null,
    searches: Number(c.prepare('SELECT COUNT(*) n FROM export_searches WHERE user_key = ?').get(userKey).n),
    library: Number(c.prepare('SELECT COUNT(*) n FROM export_library WHERE user_key = ?').get(userKey).n),
  };
}

const POLL_SLACK_MIN = 1;

/**
 * Stores plays read from Spotify's recently-played list. Safe to repeat. A play
 * is skipped when the same song already stands within a minute (the data
 * download's timestamp can differ by seconds). Polled plays are stored with
 * skipped = 0 and ms = 0 because the list has neither: they count as plays,
 * never as skips; the skip estimate is added later (updateSkipEstimates).
 * @param {{playedAt: string, id: string, name: string, artist: string, album?: string}[]} plays
 * @returns {{added: number, newest: number}} newest = latest played_at in ms (0 if none)
 */
function addPolled(userKey, plays) {
  const conn = db();
  const ins = conn.prepare(`INSERT OR IGNORE INTO export_plays
    (user_key, minute, track_key, track_id, name, artist, album, ms, skipped, src, ts, dur) VALUES (?,?,?,?,?,?,?,?,?, 'poll', ?, ?)`);
  const near = conn.prepare('SELECT 1 FROM export_plays WHERE user_key = ? AND minute BETWEEN ? AND ? AND (track_key = ? OR track_key = ?) LIMIT 1');
  let added = 0;
  let newest = 0;
  inTransaction(conn, () => {
    for (const x of plays) {
      const ts = parseTime(x && x.playedAt);
      const name = clip(x && x.name, 300);
      const artist = clip(x && x.artist, 300);
      if (!ts || !name || !artist) continue;
      newest = Math.max(newest, ts);
      const id = x.id && /^[A-Za-z0-9]{10,30}$/.test(x.id) ? x.id : null;
      const minute = Math.floor(ts / 60000);
      const key = trackKey(id, artist, name);
      if (near.get(userKey, minute - POLL_SLACK_MIN, minute + POLL_SLACK_MIN, key, nameKey(artist, name))) continue;
      const dur = Number(x.durationMs);
      added += Number(ins.run(userKey, minute, key, id, name, artist, clip(x.album, 300), 0, 0, ts, Number.isFinite(dur) && dur > 0 ? Math.round(dur) : null).changes);
    }
  });
  return { added, newest };
}

// ---- estimating skips from recently-played ----------------------------------
// Spotify's list has no skip flag, only played_at and the track. If a song runs
// to its end and the next one starts right away, the time between two entries
// equals the song's length; a much shorter gap means the song was cut off.
// Spotify's docs only say played_at is "the date and time the track was played",
// not whether that is the start or the end of the play, so which of the two it is
// is read from the data: in the right reading many gaps match a track length
// exactly (songs that ran to the end), in the wrong one hardly any do.
// Pauses, other devices and gaps between sessions make a gap longer, never
// shorter, so they are left out ("unknown") rather than counted as plays or skips.
// Plays under ~30 s are not in the list at all (as far as known), so quick skips
// cannot be seen by this; only songs cut off after a while can.
const MATCH_MS = 8000;
const EARLY = 0.4; // ran less than 40 % of its length: counts as skipped
const DONE = 0.85; // ran at least 85 %: counts as played
const MIN_DUR_MS = 60000;
const MAX_GAP_MS = 30 * 60000;
const MIN_MATCHES = 15;

/**
 * Pure. rows = [{ts, dur}] in time order. Returns {mode, est} where mode is 'end',
 * 'start' or null (cannot tell, then nothing is estimated) and est[i] is
 * 1 (cut off early), 0 (played through) or null (unknown).
 */
function estimateSkips(rows) {
  const est = rows.map(() => null);
  let endHit = 0;
  let startHit = 0;
  for (let i = 1; i < rows.length; i += 1) {
    const gap = rows[i].ts - rows[i - 1].ts;
    if (gap <= 0 || gap > MAX_GAP_MS) continue;
    const e = Math.abs(gap - rows[i].dur) <= MATCH_MS;
    const s = Math.abs(gap - rows[i - 1].dur) <= MATCH_MS;
    if (e && !s) endHit += 1;
    if (s && !e) startHit += 1;
  }
  let mode = null;
  if (endHit >= MIN_MATCHES && endHit >= 2 * startHit) mode = 'end';
  else if (startHit >= MIN_MATCHES && startHit >= 2 * endHit) mode = 'start';
  if (!mode) return { mode, est, endHit, startHit };
  for (let i = 1; i < rows.length; i += 1) {
    const gap = rows[i].ts - rows[i - 1].ts;
    if (gap <= 0 || gap > MAX_GAP_MS) continue;
    const idx = mode === 'end' ? i : i - 1; // the song whose run the gap measures
    const dur = rows[idx].dur;
    if (!(dur >= MIN_DUR_MS)) continue;
    const r = gap / dur;
    if (r < EARLY) est[idx] = 1;
    else if (r >= DONE && gap <= dur + 20000) est[idx] = 0;
  }
  return { mode, est, endHit, startHit };
}

/** Looks at the user's latest polled plays and stores the estimate per play. */
function updateSkipEstimates(userKey, limit = 400) {
  const conn = db();
  const rows = conn.prepare(`SELECT minute, track_key, ts, dur FROM export_plays
    WHERE user_key = ? AND src = 'poll' AND ts IS NOT NULL AND dur IS NOT NULL ORDER BY ts DESC LIMIT ?`).all(userKey, limit).reverse();
  const r = estimateSkips(rows.map((x) => ({ ts: Number(x.ts), dur: Number(x.dur) })));
  const upd = conn.prepare('UPDATE export_plays SET est = ? WHERE user_key = ? AND minute = ? AND track_key = ?');
  inTransaction(conn, () => rows.forEach((x, i) => upd.run(r.est[i], userKey, x.minute, x.track_key)));
  return { mode: r.mode, estimated: r.est.filter((v) => v !== null).length, endHit: r.endHit, startHit: r.startHit };
}

function pollState(userKey) {
  const r = db().prepare('SELECT after_ms, last_at, last_added, last_error FROM export_poll_state WHERE user_key = ?').get(userKey);
  return {
    afterMs: r ? Number(r.after_ms) : 0,
    lastAt: r && r.last_at ? new Date(Number(r.last_at)).toISOString() : null,
    lastAdded: r ? Number(r.last_added) : 0,
    lastError: (r && r.last_error) || null,
  };
}

function savePollState(userKey, { afterMs, added, error = null, now = Date.now() }) {
  const keep = afterMs !== undefined && afterMs !== null;
  db().prepare(`INSERT INTO export_poll_state (user_key, after_ms, last_at, last_added, last_error) VALUES (?,?,?,?,?)
    ON CONFLICT(user_key) DO UPDATE SET after_ms = CASE WHEN ? THEN MAX(after_ms, excluded.after_ms) ELSE after_ms END,
      last_at = excluded.last_at, last_added = excluded.last_added, last_error = excluded.last_error`)
    .run(userKey, keep ? afterMs : 0, now, added || 0, error, keep ? 1 : 0);
}

function forget(userKey) {
  const c = db();
  c.prepare('DELETE FROM export_poll_state WHERE user_key = ?').run(userKey);
  for (const t of ['export_plays', 'export_searches', 'export_library']) {
    c.prepare(`DELETE FROM ${t} WHERE user_key = ?`).run(userKey);
  }
}

const top = (map, n, by) => [...map.values()].sort((a, b) => b[by] - a[by]).slice(0, n);
const round = (x) => Math.round(x * 100) / 100;

/**
 * The taste signals in the imported data, for other features (daily mix,
 * seeds, skip lists). Works on names and track ids only, no Spotify calls.
 * Recent plays count more (half-life 180 days); skipped plays count negative.
 *
 * @param {string} userKey
 * @param {{now?: number, limit?: number}} [opts]
 * @returns {{
 *  stats: object,
 *  topArtists: {artist: string, score: number, plays: number, lastPlayed: string}[],
 *  recentArtists: {artist: string, plays: number}[],
 *  skippedArtists: {artist: string, plays: number, skipRate: number}[],
 *  topTracks: {trackId: string|null, name: string, artist: string, score: number, plays: number}[],
 *  rediscover: {trackId: string|null, name: string, artist: string, plays: number, lastPlayed: string}[],
 *  library: {trackId: string|null, name: string, artist: string}[],
 *  searches: {query: string, count: number, lastSearched: string}[],
 *  searchedIds: {tracks: string[], artists: string[], albums: string[]}
 * }}
 */
function getSignals(userKey, { now = Date.now(), limit = 50 } = {}) {
  const c = db();
  const s = stats(userKey);
  const out = {
    stats: s, topArtists: [], recentArtists: [], skippedArtists: [], topTracks: [], rediscover: [], library: [], searches: [], searchedIds: { tracks: [], artists: [], albums: [] },
  };
  if (s.plays) {
    const artists = new Map();
    const tracks = new Map();
    const rows = c.prepare('SELECT minute, track_key k, track_id id, name, artist, skipped, src, est FROM export_plays WHERE user_key = ?').all(userKey);
    for (const r of rows) {
      const t = r.minute * 60000;
      const w = (r.skipped ? -0.5 : 1) * 0.5 ** (Math.max(0, now - t) / (HALF_LIFE_DAYS * DAY));
      const ak = norm(r.artist);
      const a = artists.get(ak) || {
        artist: r.artist, score: 0, plays: 0, known: 0, cut: 0, full: 0, skips: 0, last: 0, recent: 0,
      };
      a.score += w; a.plays += 1; a.last = Math.max(a.last, t);
      // Skips: the data download knows them (weight 1). For polled plays only the
      // estimate from play gaps exists, and one early skip counts for little (0.5).
      if (r.src !== 'poll') { a.known += 1; if (r.skipped) a.skips += 1; } else if (r.est !== null && r.est !== undefined) {
        a.known += 0.5; if (r.est === 1) a.skips += 0.5;
      }
      if (r.skipped || r.est === 1) a.cut += 1; else a.full += 1;
      if (now - t < 60 * DAY) a.recent += 1;
      artists.set(ak, a);
      const tr = tracks.get(r.k) || {
        trackId: r.id, name: r.name, artist: r.artist, score: 0, plays: 0, full: 0, last: 0, lastFull: 0,
      };
      tr.score += w; tr.plays += 1; tr.last = Math.max(tr.last, t);
      if (!r.skipped) { tr.full += 1; tr.lastFull = Math.max(tr.lastFull, t); }
      tracks.set(r.k, tr);
    }
    const iso = (t) => new Date(t).toISOString();
    out.topArtists = top(artists, limit, 'score').filter((a) => a.score > 0)
      .map((a) => ({ artist: a.artist, score: round(a.score), plays: a.plays, lastPlayed: iso(a.last) }));
    out.recentArtists = top(artists, limit, 'recent').filter((a) => a.recent > 0)
      .map((a) => ({ artist: a.artist, plays: a.recent }));
    out.skippedArtists = [...artists.values()].filter((a) => a.known >= 5 && a.skips / a.known >= 0.7)
      .sort((a, b) => b.plays - a.plays).slice(0, limit)
      .map((a) => ({ artist: a.artist, plays: a.known, skipRate: round(a.skips / a.known) }));
    out.topTracks = top(tracks, limit, 'score').filter((x) => x.score > 0)
      .map((x) => ({ trackId: x.trackId, name: x.name, artist: x.artist, score: round(x.score), plays: x.plays }));
    // loved once, not heard for a year: material for "rediscover"
    out.rediscover = [...tracks.values()].filter((x) => x.full >= 3 && now - x.lastFull > 365 * DAY)
      .sort((a, b) => b.full - a.full).slice(0, limit)
      .map((x) => ({ trackId: x.trackId, name: x.name, artist: x.artist, plays: x.full, lastPlayed: iso(x.lastFull) }));
  }
  out.library = c.prepare('SELECT track_id trackId, name, artist FROM export_library WHERE user_key = ? LIMIT ?').all(userKey, limit * 20)
    .map((r) => ({ trackId: r.trackId, name: r.name, artist: r.artist }));

  const bySearch = new Map();
  const ids = { track: new Map(), artist: new Map(), album: new Map() };
  for (const r of c.prepare('SELECT ts, query, uris FROM export_searches WHERE user_key = ?').all(userKey)) {
    const k = norm(r.query);
    const e = bySearch.get(k) || { query: r.query, count: 0, last: 0 };
    e.count += 1; e.last = Math.max(e.last, r.ts);
    bySearch.set(k, e);
    for (const u of (r.uris || '').split(',').filter(Boolean)) {
      const [, type, id] = u.split(':');
      if (ids[type]) ids[type].set(id, (ids[type].get(id) || 0) + 1);
    }
  }
  out.searches = [...bySearch.values()].sort((a, b) => b.last - a.last).slice(0, limit)
    .map((e) => ({ query: e.query, count: e.count, lastSearched: new Date(e.last).toISOString() }));
  const topIds = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id]) => id);
  out.searchedIds = { tracks: topIds(ids.track), artists: topIds(ids.artist), albums: topIds(ids.album) };
  return out;
}

module.exports = { detect, importFile, stats, forget, getSignals, estimateSkips, updateSkipEstimates, addPolled, pollState, savePollState };
