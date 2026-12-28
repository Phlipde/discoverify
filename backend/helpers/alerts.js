// Alerts that do not repeat. notifier.notify() always sends; raise() sends once
// per problem and then stays quiet for a while (default 3 days) until the
// problem is cleared or the cooldown is over. State lives in SQLite, so a
// restart does not make it chatty again.
//
// It also remembers when the daily run last started and finished, so a
// watchdog can notice a day that never ran (see checkOverdue).
const { getDb } = require('./db');
const logger = require('./logger');
const { notify } = require('./notifier');
const settings = require('./settings');

const DAY = 24 * 3600 * 1000;
const DEFAULT_COOLDOWN = 3 * DAY;

let ready = false;
function db() {
  const conn = getDb();
  if (!ready) {
    conn.exec('CREATE TABLE IF NOT EXISTS alert_state (key TEXT PRIMARY KEY, at INTEGER NOT NULL)');
    ready = true;
  }
  return conn;
}

function lastSent(key) {
  const row = db().prepare('SELECT at FROM alert_state WHERE key = ?').get(key);
  return row ? Number(row.at) : null;
}

function put(key, at) {
  db()
    .prepare('INSERT INTO alert_state (key, at) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET at = excluded.at')
    .run(key, at);
}

/**
 * Sends the alert unless the same key was sent within the cooldown.
 * @returns {Promise<boolean>} true when it was sent
 */
async function raise(key, title, message, { cooldownMs = DEFAULT_COOLDOWN, now = Date.now() } = {}) {
  try {
    const last = lastSent(`sent:${key}`);
    if (last !== null && now - last < cooldownMs) return false;
    put(`sent:${key}`, now);
    await notify(title, message);
    return true;
  } catch (e) {
    logger.warn({ event: 'alert_failed', key, err: e.message }, 'Alert could not be sent');
    return false;
  }
}

/** The problem is gone: the next time it appears it alerts again. */
function clear(key) {
  try {
    db().prepare('DELETE FROM alert_state WHERE key = ?').run(`sent:${key}`);
  } catch (e) {
    // bookkeeping only
  }
}

// ---- daily run bookkeeping -------------------------------------------------

function markRunStarted(now = Date.now()) {
  put('run:started', now);
}

function markRunFinished(outcome, now = Date.now()) {
  put('run:finished', now);
  put(`run:outcome:${outcome}`, now);
}

/**
 * The cron job lives inside this container, so a run that never started (app
 * down at 06:00, a hung job) can only be noticed afterwards, by the next
 * check. `intervalMs` is the gap between two scheduled runs.
 * @returns {Promise<boolean>} true when an alert was sent
 */
async function checkOverdue(intervalMs, { now = Date.now(), graceMs = 3600 * 1000 } = {}) {
  let started = lastSent('run:started');
  if (started === null) {
    // fresh install: start counting now instead of alerting about a run that never was due
    const first = lastSent('run:first_seen');
    if (first === null) { put('run:first_seen', now); return false; }
    started = first;
  }
  const late = now - started - intervalMs - graceMs;
  if (late <= 0) {
    clear('overdue');
    return false;
  }
  const hours = Math.round((now - started) / 3600000);
  return raise(
    'overdue',
    'Discoverify: Tageslauf ist ausgefallen',
    `Der letzte Lauf hat vor ${hours} Stunden begonnen, geplant wäre er spätestens alle ${Math.round(intervalMs / 3600000)} Stunden. `
    + 'Vermutlich war der Container zur Laufzeit aus oder der Lauf hängt. Die Playlist wurde heute nicht erneuert.',
    { cooldownMs: DAY, now }
  );
}

/**
 * Pings HEARTBEAT_URL (healthchecks.io style) after a good run. Because an
 * outside service raises the alarm when pings stop, this also covers a
 * container that is down for good, which the app cannot report by itself.
 */
async function heartbeat() {
  const url = settings.get('HEARTBEAT_URL');
  if (!url) return false;
  try {
    const fetch = require('node-fetch');
    const res = await fetch(url, { method: 'GET', timeout: 10000 });
    return res.ok;
  } catch (e) {
    logger.warn({ event: 'heartbeat_failed', err: e.message }, 'Heartbeat ping failed');
    return false;
  }
}

// ---- audio features missing ------------------------------------------------

const FEATURES_TEXT = {
  seeds: 'die Seeds für die Playlist',
  mix: 'den Tages-Mix',
};

/**
 * ReccoBeats gave no audio features, so coherent seeds are not possible and
 * the app falls back to random ones: songs get less consistent. One alert per
 * area, then quiet for a day.
 */
function featuresMissing(area) {
  return raise(
    `features:${area}`,
    'Discoverify: Klangdaten fehlen',
    `Von ReccoBeats kamen keine Klangdaten. Deshalb werden ${FEATURES_TEXT[area] || area} heute zufällig statt passend gewählt. `
    + 'Meist ist ReccoBeats kurz nicht erreichbar; die Meldung kommt höchstens einmal am Tag.',
    { cooldownMs: DAY }
  );
}

function featuresOk(area) {
  clear(`features:${area}`);
}

module.exports = {
  raise, clear, markRunStarted, markRunFinished, checkOverdue, heartbeat, featuresMissing, featuresOk, DAY,
};
