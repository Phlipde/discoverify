// Which daily-mix source did a song come from, and did you keep it?
// kept   = liked, played or thumbs up    not kept = passed over on a day you
// listened (taste.score) or thumbs down. Songs of days without listening stay
// unsettled and count for nothing. From these hit rates the mix takes more
// songs from sources that work for you, never less than a minimum share.
const { getDb } = require('./db');

const WINDOW_MS = 30 * 24 * 3600 * 1000;
const PRIOR = 10; // pseudo-songs at 50 %: a few early ratings don't lock the mix in
const MIN_SETTLED = 15; // per source, before its rate counts
const MIN_FACTOR = 0.5;
const MAX_FACTOR = 1.5;
const MIN_SHARE = 0.15; // of the recommendation part, per active source

let ready = false;
function db() {
  const conn = getDb();
  if (!ready) {
    conn.exec(`CREATE TABLE IF NOT EXISTS mix_outcomes (
      user_key TEXT NOT NULL,
      track_id TEXT NOT NULL,
      source TEXT NOT NULL,
      suggested_at INTEGER NOT NULL,
      kept INTEGER,
      PRIMARY KEY (user_key, track_id)
    )`);
    ready = true;
  }
  return conn;
}

/** Remember the source of every chosen song that came out of the daily mix. */
function record(userKey, chosen, sources, when = Date.now()) {
  if (!sources || !sources.size) return 0;
  const stmt = db().prepare(
    `INSERT INTO mix_outcomes (user_key, track_id, source, suggested_at, kept) VALUES (?, ?, ?, ?, NULL)
     ON CONFLICT(user_key, track_id) DO NOTHING`
  );
  let n = 0;
  chosen.forEach((t) => {
    const src = sources.get(t.id);
    if (src) {
      stmt.run(userKey, t.id, src, when);
      n += 1;
    }
  });
  return n;
}

/**
 * @param {Map<string, boolean>} outcomes  track id -> kept
 * @param {{override?: boolean}} [opts]  thumbs overwrite an earlier verdict
 */
function settle(userKey, outcomes, opts = {}) {
  if (!userKey) return;
  const stmt = db().prepare(
    `UPDATE mix_outcomes SET kept = ? WHERE user_key = ? AND track_id = ? ${opts.override ? '' : 'AND kept IS NULL'}`
  );
  outcomes.forEach((kept, id) => stmt.run(kept ? 1 : 0, userKey, id));
}

/** @returns {Object<string, {settled: number, kept: number, suggested: number}>} */
function stats(userKey, now = Date.now()) {
  const rows = db()
    .prepare(
      `SELECT source, COUNT(*) AS suggested, COUNT(kept) AS settled, COALESCE(SUM(kept), 0) AS kept
       FROM mix_outcomes WHERE user_key = ? AND suggested_at >= ? GROUP BY source`
    )
    .all(userKey, now - WINDOW_MS);
  return Object.fromEntries(rows.map((r) => [r.source, { suggested: r.suggested, settled: r.settled, kept: r.kept }]));
}

const rate = (s) => (s.kept + PRIOR * 0.5) / (s.settled + PRIOR);

/**
 * Multipliers per source (1 = no data yet). Sources are compared with the
 * average of the sources that have enough data.
 */
function factors(statsBySource, sources) {
  const known = sources.filter((s) => statsBySource[s] && statsBySource[s].settled >= MIN_SETTLED);
  const out = Object.fromEntries(sources.map((s) => [s, 1]));
  if (known.length < 2) return out; // nothing to compare with
  const avg = known.reduce((n, s) => n + rate(statsBySource[s]), 0) / known.length;
  known.forEach((s) => {
    out[s] = Math.max(MIN_FACTOR, Math.min(MAX_FACTOR, rate(statsBySource[s]) / avg));
  });
  return out;
}

/** Normalised shares (sum 1) from base weights and factors, none below MIN_SHARE. */
function shares(baseWeights, factorBySource) {
  const keys = Object.keys(baseWeights);
  const raw = keys.map((k) => baseWeights[k] * (factorBySource[k] || 1));
  const total = raw.reduce((a, b) => a + b, 0);
  let frac = raw.map((v) => v / total);
  const floor = Math.min(MIN_SHARE, 1 / keys.length);
  for (let pass = 0; pass < 3; pass += 1) {
    const low = frac.map((f) => f < floor);
    if (!low.some(Boolean)) break;
    const fixed = low.filter(Boolean).length * floor;
    const free = frac.reduce((n, f, i) => n + (low[i] ? 0 : f), 0);
    frac = frac.map((f, i) => (low[i] ? floor : (f / free) * (1 - fixed)));
  }
  return Object.fromEntries(keys.map((k, i) => [k, frac[i]]));
}

module.exports = { record, settle, stats, factors, shares, rate, MIN_SETTLED, MIN_SHARE };
