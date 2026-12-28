// One daily budget for ALL Gemini requests of the app. Google counts requests
// per project (not per key or feature) and resets the daily quota at midnight
// Pacific time, so this counter uses the Pacific date, not the UTC date.
//   'run'   requests of the daily update (AI editor, Gemini picks): may use the whole budget
//   'extra' requests on demand (chat, explanations): refused once only RESERVE requests are left,
//           so the daily update still has its request
// 0 turns the budget off. Failed requests count too (Google counts them as well).
const { getDb } = require('./db');
const settings = require('./settings');

const DEFAULT_BUDGET = 20; // some free-tier models allow only 20 requests a day; raise it if yours allows more
const RESERVE = 2; // editor + Gemini picks of one daily update
const APP = '_app';
const FEATURE = 'gemini_calls';

let ready = false;
function db() {
  const conn = getDb();
  if (!ready) {
    conn.exec(`CREATE TABLE IF NOT EXISTS usage_daily (
      day TEXT NOT NULL, user_id TEXT NOT NULL, feature TEXT NOT NULL,
      count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, user_id, feature))`);
    ready = true;
  }
  return conn;
}

/** YYYY-MM-DD in Pacific time (Google's quota day). */
function quotaDay(now = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
}

function total() {
  const n = Number(settings.get('GEMINI_DAILY_BUDGET'));
  return settings.get('GEMINI_DAILY_BUDGET') !== '' && Number.isFinite(n) && n >= 0 ? Math.floor(n) : DEFAULT_BUDGET;
}

function used(now) {
  const row = db().prepare('SELECT count FROM usage_daily WHERE day = ? AND user_id = ? AND feature = ?').get(quotaDay(now), APP, FEATURE);
  return row ? row.count : 0;
}

function status(now) {
  return { used: used(now), budget: total(), reserve: RESERVE };
}

/** Counts one request or throws (limitReached) when the budget does not allow it. */
function spend(kind = 'run', now) {
  const budget = total();
  const u = used(now);
  if (budget > 0) {
    const room = kind === 'extra' ? budget - RESERVE : budget;
    if (u >= room) {
      const err = new Error(
        kind === 'extra'
          ? `Gemini budget for today is used (${u} of ${budget}; the last ${RESERVE} are kept for the daily update). It resets at midnight Pacific time (09:00 in Germany).`
          : `Gemini budget for today is used (${u} of ${budget}). It resets at midnight Pacific time (09:00 in Germany).`
      );
      err.limitReached = true;
      throw err;
    }
  }
  db().prepare(
    `INSERT INTO usage_daily (day, user_id, feature, count) VALUES (?, ?, ?, 1)
     ON CONFLICT(day, user_id, feature) DO UPDATE SET count = count + 1`
  ).run(quotaDay(now), APP, FEATURE);
}

module.exports = { spend, status, quotaDay, total, RESERVE, DEFAULT_BUDGET };
