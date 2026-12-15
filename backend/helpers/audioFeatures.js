// Audio features (tempo, key, energy ...) for one Spotify track.
// Spotify's audio-features endpoint is closed to new apps, so this asks
// ReccoBeats (no key): GET /v1/audio-features?ids=<spotify or reccobeats id>.
// When that does not know a Spotify id, GET /v1/track?ids=<spotify id> maps it
// to a ReccoBeats id first. Everything fails soft: any problem gives null.
// Results are cached in memory and in sqlite (table audio_features).
const fetch = require('node-fetch');
const { getDb } = require('./db');
const logger = require('./logger');

const BASE = 'https://api.reccobeats.com/v1';
const PITCHES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const MISS_TTL_MS = 24 * 3600e3; // retry songs ReccoBeats does not know once a day
const MEM_MAX = 2000;
const BARS = ['energy', 'danceability', 'valence', 'acousticness', 'instrumentalness'];

const memory = new Map(); // spotify id -> { at, features|null }

/** Pitch class 0..11 -> 'C'..'B'; anything else -> null. */
function pitchName(key) {
  const k = typeof key === 'number' ? key : NaN;
  return Number.isInteger(k) && k >= 0 && k <= 11 ? PITCHES[k] : null;
}

/** (key, mode) -> 'A minor' / 'C major'; null when the key is unknown (-1). */
function formatKey(key, mode) {
  const pitch = pitchName(key);
  if (!pitch) return null;
  const m = Number(mode);
  if (m === 1) return `${pitch} major`;
  if (m === 0) return `${pitch} minor`;
  return pitch;
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Raw ReccoBeats item -> the fields the song card shows (0..1 bars stay 0..1). */
function normalize(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = { tempo: num(raw.tempo), loudness: num(raw.loudness) };
  BARS.concat(['liveness', 'speechiness']).forEach((k) => {
    const v = num(raw[k]);
    out[k] = v === null ? null : Math.max(0, Math.min(1, v));
  });
  const key = Number.isInteger(raw.key) ? raw.key : -1;
  const mode = raw.mode === 0 || raw.mode === 1 ? raw.mode : -1;
  out.key = key;
  out.mode = mode;
  out.keyName = formatKey(key, mode);
  const useful = [out.tempo, out.energy, out.danceability, out.valence, out.keyName].some(
    (v) => v !== null && v !== undefined
  );
  return useful ? out : null;
}

async function getJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' }, timeout: 10000 });
  if (!res || !res.ok) throw new Error(`HTTP ${res ? res.status : 'none'}`);
  return res.json();
}

const items = (body) => (body && Array.isArray(body.content) ? body.content : []);

function pickFor(list, id) {
  return list.find((i) => i && typeof i.href === 'string' && i.href.includes(id))
    || list.find((i) => i && i.id === id)
    || (list.length === 1 ? list[0] : null);
}

async function fetchRemote(spotifyId) {
  const q = encodeURIComponent(spotifyId);
  let hit = pickFor(items(await getJson(`${BASE}/audio-features?ids=${q}`)), spotifyId);
  if (!hit) {
    const track = pickFor(items(await getJson(`${BASE}/track?ids=${q}`)), spotifyId);
    if (track && track.id) {
      const rid = encodeURIComponent(track.id);
      hit = pickFor(items(await getJson(`${BASE}/audio-features?ids=${rid}`)), track.id);
    }
  }
  return normalize(hit);
}

let ready = false;
function table() {
  const conn = getDb();
  if (!ready) {
    conn.exec(`CREATE TABLE IF NOT EXISTS audio_features (
      spotify_id TEXT PRIMARY KEY,
      data TEXT,
      fetched_at INTEGER NOT NULL
    )`);
    ready = true;
  }
  return conn;
}

function readDb(id) {
  try {
    const r = table().prepare('SELECT data, fetched_at AS at FROM audio_features WHERE spotify_id = ?').get(id);
    if (!r) return undefined;
    return { at: r.at, features: r.data ? JSON.parse(r.data) : null };
  } catch (e) {
    return undefined;
  }
}

function writeDb(id, features, at) {
  try {
    table()
      .prepare(
        `INSERT INTO audio_features (spotify_id, data, fetched_at) VALUES (?, ?, ?)
         ON CONFLICT(spotify_id) DO UPDATE SET data = excluded.data, fetched_at = excluded.fetched_at`
      )
      .run(id, features ? JSON.stringify(features) : null, at);
  } catch (e) {
    logger.warn({ event: 'audio_features_db', err: e.message }, 'Could not cache audio features');
  }
}

const fresh = (entry) => entry && (entry.features || Date.now() - entry.at < MISS_TTL_MS);

/** @returns {Promise<object|null>} features for a Spotify track id, never throws */
async function getFeatures(spotifyId) {
  if (!/^[A-Za-z0-9]{10,30}$/.test(String(spotifyId || ''))) return null;
  const mem = memory.get(spotifyId);
  if (fresh(mem)) return mem.features;
  const stored = readDb(spotifyId);
  if (fresh(stored)) {
    memory.set(spotifyId, stored);
    return stored.features;
  }
  let features = null;
  try {
    features = await fetchRemote(spotifyId);
  } catch (e) {
    // a failed request is not "unknown": do not cache it, try again next time
    logger.warn({ event: 'audio_features_failed', err: e.message }, 'ReccoBeats audio features failed');
    return null;
  }
  const at = Date.now();
  if (memory.size >= MEM_MAX) memory.clear();
  memory.set(spotifyId, { at, features });
  writeDb(spotifyId, features, at);
  return features;
}

function clearMemory() {
  memory.clear();
}

module.exports = { getFeatures, formatKey, pitchName, normalize, clearMemory, BARS };
