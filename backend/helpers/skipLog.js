// Every song a run left out and why, so the web UI can show it. One row per
// (user, track, reason); a repeat just refreshes the time. Capped per user.
const { getDb } = require('./db');

const CAP = 2000;

let ready = false;
function db() {
  const conn = getDb();
  if (!ready) {
    conn.exec(`CREATE TABLE IF NOT EXISTS skipped_tracks (
      user_key TEXT NOT NULL,
      track_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      kind TEXT NOT NULL,
      source TEXT NOT NULL,
      name TEXT,
      artists TEXT,
      at INTEGER NOT NULL,
      PRIMARY KEY (user_key, track_id, reason)
    )`);
    conn.exec('CREATE INDEX IF NOT EXISTS skipped_tracks_time ON skipped_tracks (user_key, at)');
    ready = true;
  }
  return conn;
}

/** Short category for filtering, derived from the free-text reason. */
function kindOf(reason) {
  const r = String(reason || '');
  if (/^blocked artist/.test(r)) return 'blocked_artist';
  if (/^AI-flagged/.test(r)) return 'ai';
  if (/^genre /.test(r)) return 'genre';
  if (/^audiobook/.test(r)) return 'audiobook';
  if (/^longer than/.test(r)) return 'length';
  if (/^outside your taste/.test(r)) return 'outside_taste';
  if (/often skip/.test(r)) return 'taste';
  if (/already know/.test(r)) return 'known_artist';
  if (/thumbs down/.test(r)) return 'thumbs_down';
  return 'other';
}

/**
 * @param {string} source  which playlist profile the run was for
 * @param {{track: object, reason: string}[]} blocked
 */
function record(userKey, source, blocked, when = Date.now()) {
  if (!blocked || !blocked.length) return;
  const conn = db();
  const stmt = conn.prepare(
    `INSERT INTO skipped_tracks (user_key, track_id, reason, kind, source, name, artists, at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_key, track_id, reason) DO UPDATE SET
       at = excluded.at, source = excluded.source, name = excluded.name, artists = excluded.artists`
  );
  for (const b of blocked) {
    const t = b.track || {};
    if (!t.id) continue;
    const artists = JSON.stringify((t.artists || []).map((a) => ({ id: a.id, name: a.name })));
    stmt.run(userKey, String(t.id), String(b.reason), kindOf(b.reason), String(source), t.name || null, artists, when);
  }
  conn
    .prepare(
      `DELETE FROM skipped_tracks WHERE user_key = ? AND rowid NOT IN (
         SELECT rowid FROM skipped_tracks WHERE user_key = ? ORDER BY at DESC, rowid DESC LIMIT ?)`
    )
    .run(userKey, userKey, CAP);
}

/** Newest first. @returns {{items, total, counts}} counts = per kind, unfiltered */
function list(userKey, { reason, limit = 50, offset = 0 } = {}) {
  const conn = db();
  const lim = Math.max(1, Math.min(200, Number(limit) || 50));
  const off = Math.max(0, Number(offset) || 0);
  const where = reason ? 'AND kind = ?' : '';
  const args = reason ? [userKey, String(reason)] : [userKey];
  const total = conn
    .prepare(`SELECT COUNT(*) AS n FROM skipped_tracks WHERE user_key = ? ${where}`)
    .get(...args).n;
  const items = conn
    .prepare(
      `SELECT track_id, reason, kind, source, name, artists, at FROM skipped_tracks
       WHERE user_key = ? ${where} ORDER BY at DESC, rowid DESC LIMIT ? OFFSET ?`
    )
    .all(...args, lim, off)
    .map((r) => {
      let artists = [];
      try {
        artists = JSON.parse(r.artists || '[]');
      } catch (e) {
        artists = [];
      }
      return {
        trackId: r.track_id,
        name: r.name,
        artists,
        reason: r.reason,
        kind: r.kind,
        source: r.source,
        at: r.at,
      };
    });
  const counts = {};
  conn
    .prepare('SELECT kind, COUNT(*) AS n FROM skipped_tracks WHERE user_key = ? GROUP BY kind')
    .all(userKey)
    .forEach((r) => {
      counts[r.kind] = r.n;
    });
  return { items, total, counts };
}

function forget(userKey) {
  db().prepare('DELETE FROM skipped_tracks WHERE user_key = ?').run(userKey);
}

module.exports = { record, list, forget, kindOf, CAP };
