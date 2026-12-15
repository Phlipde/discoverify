// One shared rate-limit gate for every call to api.spotify.com. Spotify's
// limit is per app, so when one call gets 429 everything must stop until
// Retry-After has passed; hammering on only extends the ban.
const logger = require('./logger');

const MAX_WAIT_MS = 10 * 1000; // wait this long for a short ban, else fail fast
const DEFAULT_RETRY_S = 5;

let blockedUntil = 0;

function isSpotifyApi(url) {
  return typeof url === 'string' && url.startsWith('https://api.spotify.com/');
}

function remainingMs() {
  return Math.max(0, blockedUntil - Date.now());
}

// { limited, retryAfterSec } for the UI and error messages.
function status() {
  const ms = remainingMs();
  return { limited: ms > 0, retryAfterSec: Math.ceil(ms / 1000) };
}

function humanWait(sec) {
  if (sec < 90) return `${sec} seconds`;
  if (sec < 5400) return `${Math.round(sec / 60)} minutes`;
  return `${(sec / 3600).toFixed(1)} hours`;
}

function note429(res) {
  const header = res.headers && res.headers.get ? res.headers.get('Retry-After') : null;
  const sec = Math.max(1, parseInt(header, 10) || DEFAULT_RETRY_S);
  blockedUntil = Math.max(blockedUntil, Date.now() + sec * 1000);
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
    const res = await rawFetch(url, opts);
    if (res.status !== 429) return res;
    const sec = note429(res);
    if (sec * 1000 > MAX_WAIT_MS || attempt === 1) return res;
  }
  return blockedResponse();
}

module.exports = { limitedFetch, status, humanWait, _reset: () => { blockedUntil = 0; } };
