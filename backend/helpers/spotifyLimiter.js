// One shared rate-limit gate for every call to api.spotify.com. Spotify's
// limit is per app, so when one call gets 429 everything must stop until
// Retry-After has passed; hammering on only extends the ban.
const { AsyncLocalStorage } = require('node:async_hooks');
const logger = require('./logger');
const usage = require('./usage');

const MAX_WAIT_MS = 10 * 1000; // wait this long for a short ban, else fail fast
const DEFAULT_RETRY_S = 5;

let blockedUntil = 0;

// The ban must survive a restart: a rebooted container that knows nothing
// about it would start calling Spotify again and extend it. Stored in SQLite.
let banLoaded = false;
function banTable() {
  const db = require('./db').getDb();
  db.exec('CREATE TABLE IF NOT EXISTS spotify_ban (id INTEGER PRIMARY KEY CHECK (id = 1), until INTEGER NOT NULL)');
  return db;
}
function loadBan() {
  if (banLoaded) return;
  banLoaded = true;
  try {
    const row = banTable().prepare('SELECT until FROM spotify_ban WHERE id = 1').get();
    if (row && row.until > blockedUntil) blockedUntil = row.until;
  } catch (e) {
    logger.warn({ event: 'spotify_ban_load_failed', err: e.message }, 'Could not read the stored Spotify ban');
  }
}
function saveBan() {
  try {
    banTable()
      .prepare('INSERT INTO spotify_ban (id, until) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET until = excluded.until')
      .run(blockedUntil);
  } catch (e) {
    logger.warn({ event: 'spotify_ban_save_failed', err: e.message }, 'Could not store the Spotify ban');
  }
}

// Pacing: a minimum gap between requests so a run spreads out instead of
// bursting. Background work (the daily cron) is slow on purpose, nobody waits
// for it; a person clicking Preview gets a faster, but still bounded, pace.
// Tests (node --test) run unpaced.
const underTest = !!process.env.NODE_TEST_CONTEXT;
const numEnv = (name, dflt) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= 0 ? v : dflt;
};
const gaps = {
  interactive: underTest ? 0 : numEnv('SPOTIFY_MIN_INTERVAL_MS', 1000),
  background: underTest ? 0 : numEnv('SPOTIFY_BG_INTERVAL_MS', 2000),
};
let nextSlot = 0;
const context = new AsyncLocalStorage();

/** Run fn so that every Spotify call inside it is paced as background work. */
function runBackground(fn) {
  return context.run({ ...(context.getStore() || {}), background: true }, fn);
}

/**
 * Tag every Spotify call made inside fn with a feature name, for the usage
 * breakdown. The innermost tag wins, so a source (deep cuts) inside a daily
 * run is counted under its own name.
 */
function withFeature(feature, fn) {
  return context.run({ ...(context.getStore() || {}), feature }, fn);
}

function currentFeature() {
  const store = context.getStore();
  return (store && store.feature) || 'other';
}

async function paceSlot() {
  const gap = context.getStore() && context.getStore().background ? gaps.background : gaps.interactive;
  if (!gap) return;
  const at = Math.max(Date.now(), nextSlot);
  nextSlot = at + gap;
  const wait = at - Date.now();
  if (wait > 0) await sleep(wait);
}

function configure(next) {
  Object.assign(gaps, next);
  nextSlot = 0;
}

function isSpotifyApi(url) {
  return typeof url === 'string' && url.startsWith('https://api.spotify.com/');
}

function remainingMs() {
  loadBan();
  return Math.max(0, blockedUntil - Date.now());
}

// { limited, retryAfterSec, until } for the UI and error messages.
function status() {
  const ms = remainingMs();
  return { limited: ms > 0, retryAfterSec: Math.ceil(ms / 1000), until: ms > 0 ? blockedUntil : 0 };
}

/**
 * Throws (answered as HTTP 429) while Spotify has paused this app, so work
 * that needs Spotify stops before it starts instead of failing half way.
 */
function assertAvailable() {
  const st = status();
  if (!st.limited) return;
  const at = new Date(st.until).toISOString().replace('T', ' ').slice(0, 16);
  const err = new Error(
    `Spotify has paused this app (429 rate limit). Nothing can be loaded for about ${humanWait(st.retryAfterSec)} (until ${at} UTC). ` +
      'Your playlist stays as it is; try again after that.'
  );
  err.limitReached = true;
  throw err;
}

function humanWait(sec) {
  if (sec < 90) return `${sec} seconds`;
  if (sec < 5400) return `${Math.round(sec / 60)} minutes`;
  return `${(sec / 3600).toFixed(1)} hours`;
}

let lastRateLimit = null; // { at, retryAfterSec, header } of the latest 429

function note429(res) {
  const header = res.headers && res.headers.get ? res.headers.get('Retry-After') : null;
  const sec = Math.max(1, parseInt(header, 10) || DEFAULT_RETRY_S);
  loadBan();
  lastRateLimit = { at: Date.now(), retryAfterSec: sec, header: header === null || header === undefined ? null : String(header) };
  blockedUntil = Math.max(blockedUntil, Date.now() + sec * 1000);
  saveBan();
  logger.warn({ event: 'spotify_rate_limited', retryAfterSec: sec }, `Spotify answered 429, pausing all Spotify calls for ${sec}s`);
  return sec;
}

function blockedResponse() {
  const sec = status().retryAfterSec;
  return {
    ok: false,
    status: 429,
    headers: { get: (h) => (String(h).toLowerCase() === 'retry-after' ? String(sec) : null) },
    json: async () => ({ error: { status: 429, message: `Rate limited by Spotify, retry in ${humanWait(sec)}` } }),
    text: async () => `Rate limited, retry in ${sec}s`,
  };
}

// Counting must never break a request.
function safe(fn, dflt) {
  try {
    return fn();
  } catch (e) {
    logger.warn({ event: 'usage_counter_failed', err: e.message }, 'Usage counter failed');
    return dflt;
  }
}

function budgetResponse() {
  return {
    ok: false,
    status: 429,
    headers: { get: () => null },
    json: async () => ({ error: { status: 429, message: 'Daily Spotify request budget used up, resets at 00:00 UTC' } }),
    text: async () => 'Daily Spotify request budget used up',
  };
}

async function sleep(ms) {
  await new Promise((r) => setTimeout(r, ms));
}

// Drop-in for node-fetch. Other hosts pass straight through.
async function limitedFetch(url, opts) {
  // Required lazily so tests can stub node-fetch.
  // eslint-disable-next-line global-require
  const rawFetch = require('node-fetch');
  if (!isSpotifyApi(url)) return rawFetch(url, opts);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const wait = remainingMs();
    if (wait > MAX_WAIT_MS) return blockedResponse();
    if (wait > 0) await sleep(wait + 50);
    if (safe(() => usage.spotifyBudgetUsed(), false)) return budgetResponse();
    await paceSlot();
    safe(() => usage.countSpotify(currentFeature()));
    const res = await rawFetch(url, opts);
    if (res.status !== 429) return res;
    const sec = note429(res);
    if (sec * 1000 > MAX_WAIT_MS || attempt === 1) return res;
  }
  return blockedResponse();
}

module.exports = { limitedFetch, lastRateLimit: () => lastRateLimit, status, assertAvailable, humanWait, runBackground, withFeature, configure, _reset: () => { blockedUntil = 0; banLoaded = true; try { banTable().prepare('DELETE FROM spotify_ban').run(); } catch (e) { /* none */ } } };
