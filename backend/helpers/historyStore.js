// Every track ever put into a playlist, so nothing repeats and the weekly
// archive knows what was suggested.
const { getDb } = require('./db');

let ready = false;
function db() {
  const conn = getDb();
  if (!ready) {
    conn.exec(`CREATE TABLE IF NOT EXISTS track_history (
      user_key TEXT NOT NULL,
      track_id TEXT NOT NULL,
      uri TEXT NOT NULL,
      profile TEXT NOT NULL,
      suggested_at INTEGER NOT NULL,
      PRIMARY KEY (user_key, track_id)
    )`);
    conn.exec(
      'CREATE INDEX IF NOT EXISTS track_history_time ON track_history (user_key, profile, suggested_at)'
    );
    ready = true;
  }
  return conn;
}

/** @returns {Set<string>} ids from trackIds that were suggested before */
function seenBefore(userKey, trackIds) {
  if (!trackIds.length) return new Set();
  const marks = trackIds.map(() => '?').join(',');
  const rows = db()
    .prepare(
      `SELECT track_id FROM track_history WHERE user_key = ? AND track_id IN (${marks})`
    )
    .all(userKey, ...trackIds);
  return new Set(rows.map((r) => r.track_id));
}

function record(userKey, profile, tracks, when = Date.now()) {
  const stmt = db().prepare(
    `INSERT INTO track_history (user_key, track_id, uri, profile, suggested_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_key, track_id) DO NOTHING`
  );
  for (const t of tracks) stmt.run(userKey, t.id, t.uri, profile, when);
}

/** Tracks suggested for a profile since `sinceMs`, oldest first. */
function since(userKey, profile, sinceMs) {
  return db()
    .prepare(
      `SELECT track_id AS id, uri, suggested_at AS suggestedAt FROM track_history
       WHERE user_key = ? AND profile = ? AND suggested_at >= ? ORDER BY suggested_at`
    )
    .all(userKey, profile, sinceMs);
}

function count(userKey) {
  return db()
    .prepare('SELECT COUNT(*) AS n FROM track_history WHERE user_key = ?')
    .get(userKey).n;
}

function forget(userKey) {
  db().prepare('DELETE FROM track_history WHERE user_key = ?').run(userKey);
}

module.exports = { seenBefore, record, since, count, forget };
