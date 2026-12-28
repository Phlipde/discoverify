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
    const cols = conn.prepare('PRAGMA table_info(track_history)').all().map((c) => c.name);
    if (!cols.includes('info')) {
      // JSON {name, artists:[{id,name}]} for the stats page; older rows have none
      conn.exec('ALTER TABLE track_history ADD COLUMN info TEXT');
    }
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

function coverOf(track) {
  const imgs = (track.album && track.album.images) || [];
  const pick = imgs[1] || imgs[0];
  return pick && pick.url ? pick.url : undefined;
}

function record(userKey, profile, tracks, when = Date.now()) {
  const stmt = db().prepare(
    `INSERT INTO track_history (user_key, track_id, uri, profile, suggested_at, info)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_key, track_id) DO NOTHING`
  );
  for (const t of tracks) {
    const info = t.name
      ? JSON.stringify({
          name: t.name,
          artists: (t.artists || []).map((a) => ({ id: a.id, name: a.name })),
          // small cover for the weekly mail; older rows have none
          image: coverOf(t),
        })
      : null;
    stmt.run(userKey, t.id, t.uri, profile, when, info);
  }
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

/** Newest first, with track name and artists where known. */
function recent(userKey, limit = 500) {
  return db()
    .prepare(
      `SELECT track_id AS id, profile, suggested_at AS suggestedAt, info FROM track_history
       WHERE user_key = ? ORDER BY suggested_at DESC LIMIT ?`
    )
    .all(userKey, limit)
    .map((r) => {
      let info = {};
      try {
        info = r.info ? JSON.parse(r.info) : {};
      } catch (e) {
        info = {};
      }
      return { id: r.id, profile: r.profile, suggestedAt: r.suggestedAt, ...info };
    });
}

/** Name, artists and cover of one suggested track, or null. */
function find(userKey, trackId) {
  const r = db()
    .prepare('SELECT info FROM track_history WHERE user_key = ? AND track_id = ?')
    .get(userKey, trackId);
  if (!r || !r.info) return null;
  try {
    return JSON.parse(r.info);
  } catch (e) {
    return null;
  }
}

function count(userKey) {
  return db()
    .prepare('SELECT COUNT(*) AS n FROM track_history WHERE user_key = ?')
    .get(userKey).n;
}

function forget(userKey) {
  db().prepare('DELETE FROM track_history WHERE user_key = ?').run(userKey);
}

/** Puts exported rows (see recent()) back. Existing rows win. Returns how many were added. */
function restore(userKey, rows) {
  const stmt = db().prepare(
    `INSERT INTO track_history (user_key, track_id, uri, profile, suggested_at, info)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_key, track_id) DO NOTHING`
  );
  let added = 0;
  for (const r of rows) {
    if (!r || typeof r.id !== 'string' || !/^[A-Za-z0-9]{10,30}$/.test(r.id)) continue;
    const at = Number(r.suggestedAt);
    if (!Number.isFinite(at)) continue;
    const info = r.name
      ? JSON.stringify({
          name: String(r.name).slice(0, 300),
          artists: (Array.isArray(r.artists) ? r.artists : [])
            .slice(0, 10)
            .map((a) => ({ id: String(a && a.id), name: String(a && a.name).slice(0, 200) })),
          image: typeof r.image === 'string' ? r.image.slice(0, 500) : undefined,
        })
      : null;
    const res = stmt.run(userKey, r.id, `spotify:track:${r.id}`, String(r.profile || 'main').slice(0, 64), at, info);
    added += Number(res.changes);
  }
  return added;
}

module.exports = { seenBefore, record, since, recent, find, count, forget, restore };
