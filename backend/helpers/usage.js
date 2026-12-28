// Daily usage counters (SQLite) for two things:
//  - per-user limits on request-heavy features (preview, mood playlists...)
//  - an app-wide count of Spotify requests with a daily budget.
// Days roll over at 00:00 UTC.
const { getDb } = require('./db');

const APP = '_app';
const SPOTIFY = 'spotify_calls';

// Per user and day. Override with env LIMIT_<NAME>, e.g. LIMIT_PREVIEW=20.
const DEFAULT_LIMITS = {
  preview: 8, // includes "compare settings" runs
  mood: 6,
  manualUpdate: 4,
  adminUpdate: 6,
  explain: 30,
  songInfo: 200,
  aiEditor: 3, // AI editor runs (the daily run uses one; manual updates may use more)
  aiChat: 8, // questions to the AI editor; counted apart so chatting never uses up the editor's runs
};
// App-wide Spotify requests per day; 0 turns the budget off.
const DEFAULT_SPOTIFY_BUDGET = 2000;

let ready = false;
function table() {
  const db = getDb();
  if (!ready) {
    db.exec(
      `CREATE TABLE IF NOT EXISTS usage_daily (
         day TEXT NOT NULL, user_id TEXT NOT NULL, feature TEXT NOT NULL,
         count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, user_id, feature))`
    );
    ready = true;
  }
  return db;
}

function today(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

function envNumber(name, dflt) {
  const v = process.env[name];
  if (v === undefined || v === '') return dflt;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : dflt;
}

function limitFor(feature) {
  return envNumber(`LIMIT_${feature.toUpperCase()}`, DEFAULT_LIMITS[feature]);
}

function spotifyBudget() {
  return envNumber('SPOTIFY_DAILY_BUDGET', DEFAULT_SPOTIFY_BUDGET);
}

function count(userId, feature, now) {
  const row = table()
    .prepare('SELECT count FROM usage_daily WHERE day = ? AND user_id = ? AND feature = ?')
    .get(today(now), userId, feature);
  return row ? row.count : 0;
}

function add(userId, feature, n = 1, now) {
  table()
    .prepare(
      `INSERT INTO usage_daily (day, user_id, feature, count) VALUES (?, ?, ?, ?)
       ON CONFLICT(day, user_id, feature) DO UPDATE SET count = count + excluded.count`
    )
    .run(today(now), userId, feature, n);
}

/**
 * Counts one use of a feature, or throws when today's limit is used up.
 * A limit of 0 means unlimited.
 */
function consume(userId, feature, now) {
  const limit = limitFor(feature);
  const used = count(userId, feature, now);
  if (limit > 0 && used >= limit) {
    const err = new Error(
      `Daily limit reached for ${feature} (${used}/${limit}). It resets at 00:00 UTC. ` +
        'The limit protects the Spotify request budget.'
    );
    err.limitReached = true;
    throw err;
  }
  add(userId, feature, 1, now);
  return { used: used + 1, limit };
}

/** Gives one use back (e.g. when the request itself failed before an answer). */
function refund(userId, feature, now) {
  table()
    .prepare('UPDATE usage_daily SET count = MAX(0, count - 1) WHERE day = ? AND user_id = ? AND feature = ?')
    .run(today(now), userId, feature);
}

// Total plus a per-feature line (`spotify_calls:<feature>`).
function countSpotify(feature = 'other', now) {
  add(APP, SPOTIFY, 1, now);
  add(APP, `${SPOTIFY}:${feature}`, 1, now);
}

function spotifyToday(now) {
  return count(APP, SPOTIFY, now);
}

/** True when the app-wide daily Spotify budget is used up. */
function spotifyBudgetUsed(now) {
  const budget = spotifyBudget();
  return budget > 0 && spotifyToday(now) >= budget;
}

function summary(now) {
  const day = today(now);
  const rows = table()
    .prepare('SELECT user_id, feature, count FROM usage_daily WHERE day = ?')
    .all(day);
  const features = Object.keys(DEFAULT_LIMITS).map((f) => ({
    feature: f,
    limit: limitFor(f),
    used: rows.filter((r) => r.feature === f).reduce((n, r) => n + r.count, 0),
  }));
  const week = table()
    .prepare('SELECT day, count FROM usage_daily WHERE user_id = ? AND feature = ? ORDER BY day DESC LIMIT 7')
    .all(APP, SPOTIFY);
  const byFeature = rows
    .filter((r) => r.user_id === APP && r.feature.startsWith(`${SPOTIFY}:`))
    .map((r) => ({ feature: r.feature.slice(SPOTIFY.length + 1), count: r.count }))
    .sort((a, b) => b.count - a.count);
  return {
    day,
    spotify: { used: spotifyToday(now), budget: spotifyBudget(), lastDays: week, byFeature },
    features,
  };
}

module.exports = {
  consume,
  refund,
  count,
  countSpotify,
  spotifyBudgetUsed,
  spotifyToday,
  summary,
  limitFor,
  DEFAULT_LIMITS,
};
