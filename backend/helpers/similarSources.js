/* eslint-disable no-restricted-syntax, no-await-in-loop */
// Pluggable "similar tracks" sources. Each source has the same shape:
//   { id, enabled(user), similar(seeds, ctx) -> [{ name, artist, score }] }
// where seeds = [{ name, artist }]. Hits are resolved to Spotify track ids by
// search. Every network call fails soft (logs, returns []).
// Last.fm and ListenBrainz are interchangeable; ListenBrainz needs only a
// username (token optional), Last.fm needs LASTFM_API_KEY (paid Pro now).
const { limitedFetch: fetch } = require('./spotifyLimiter');
const logger = require('./logger');
const settings = require('./settings');
const secretBox = require('./secretBox');

const LB_API = 'https://api.listenbrainz.org/1';
const LB_LABS = 'https://labs.api.listenbrainz.org';
const LASTFM_URL = 'https://ws.audioscrobbler.com/2.0/';
// documented labs algorithm names
const ALGO_RECORDINGS = 'session_based_days_9000_session_300_contribution_5_threshold_15_limit_50_skip_30';
const ALGO_ARTISTS = 'session_based_days_9000_session_300_contribution_5_threshold_15_limit_50_filter_True_skip_30';

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers, timeout: 12000 });
  let body = null;
  try {
    body = await res.json();
  } catch (e) {
    body = null; // e.g. 204 without content
  }
  return { ok: res.ok, status: res.status, body };
}

function lbConfig(user) {
  const c = (user && user.listenbrainz) || {};
  return {
    username: (c.username || '').trim(),
    token: secretBox.open(c.token),
    useAsSeed: !!c.useAsSeed,
  };
}

function lbHeaders(token) {
  return token ? { Authorization: `Token ${token}` } : {};
}

async function lbGet(url, token) {
  try {
    return await getJson(url, lbHeaders(token));
  } catch (err) {
    logger.warn({ event: 'listenbrainz_failed', err: err.message }, 'ListenBrainz request failed');
    return { ok: false, status: 0, body: null };
  }
}

/** Looks a track up in the MusicBrainz mapping. @returns {{recording, artists}|null} */
async function lbMapTrack(seed, token) {
  const params = new URLSearchParams({
    recording_name: seed.name,
    artist_credit_name: seed.artist,
  });
  const res = await lbGet(`${LB_LABS}/mbid-mapping/json?${params.toString()}`, token);
  const hit = res.ok && Array.isArray(res.body) ? res.body[0] : null;
  if (!hit || !hit.recording_mbid) return null;
  return { recording: hit.recording_mbid, artists: hit.artist_credit_mbids || [] };
}

/** @returns {Promise<{name, artist, score}[]>} */
async function lbSimilar(seeds, user) {
  const { token } = lbConfig(user);
  const out = [];
  for (const seed of seeds.slice(0, 5)) {
    if (!seed.name || !seed.artist) continue;
    const mapped = await lbMapTrack(seed, token);
    if (!mapped) continue;
    const rec = await lbGet(
      `${LB_LABS}/similar-recordings/json?recording_mbids=${mapped.recording}&algorithm=${ALGO_RECORDINGS}`,
      token
    );
    if (rec.ok && Array.isArray(rec.body)) {
      const max = Math.max(1, ...rec.body.map((r) => Number(r.score) || 0));
      rec.body.slice(0, 30).forEach((r) => {
        if (r.recording_name && r.artist_credit_name) {
          out.push({ name: r.recording_name, artist: r.artist_credit_name, score: (Number(r.score) || 0) / max });
        }
      });
    }
    // similar artists -> their most popular recordings
    if (mapped.artists[0]) {
      const sim = await lbGet(
        `${LB_LABS}/similar-artists/json?artist_mbids=${mapped.artists[0]}&algorithm=${ALGO_ARTISTS}`,
        token
      );
      const artists = (sim.ok && Array.isArray(sim.body) ? sim.body : []).filter((a) => a.artist_mbid).slice(0, 3);
      for (const a of artists) {
        const top = await lbGet(`${LB_API}/popularity/top-recordings-for-artist/${a.artist_mbid}`, token);
        (top.ok && Array.isArray(top.body) ? top.body : []).slice(0, 3).forEach((r) => {
          if (r.recording_name && r.artist_name) out.push({ name: r.recording_name, artist: r.artist_name, score: 0.3 });
        });
      }
    }
  }
  return out;
}

async function lastfmSimilar(seeds) {
  const key = settings.get('LASTFM_API_KEY');
  const out = [];
  if (!key) return out;
  try {
    for (const seed of seeds) {
      const params = new URLSearchParams({
        method: 'track.getsimilar',
        artist: seed.artist,
        track: seed.name,
        api_key: key,
        format: 'json',
        autocorrect: '1',
        limit: '30',
      });
      const res = await getJson(`${LASTFM_URL}?${params.toString()}`);
      const list = (res.ok && res.body && res.body.similartracks && res.body.similartracks.track) || [];
      list.forEach((t) => out.push({ name: t.name, artist: t.artist && t.artist.name, score: Number(t.match) || 0 }));
    }
  } catch (err) {
    logger.warn({ event: 'lastfm_failed', err: err.message }, 'Last.fm request failed');
  }
  return out;
}

const SOURCES = [
  { id: 'lastfm', enabled: () => !!settings.get('LASTFM_API_KEY'), similar: (seeds) => lastfmSimilar(seeds) },
  { id: 'listenbrainz', enabled: (user) => !!lbConfig(user).username, similar: lbSimilar },
];

function activeSources(user, only) {
  return SOURCES.filter((s) => (!only || only.includes(s.id)) && s.enabled(user));
}

const quote = (s) => String(s).replace(/"/g, '');

async function spotifyGet(url, accessToken) {
  try {
    return await getJson(url, { Authorization: `Bearer ${accessToken}` });
  } catch (err) {
    return { ok: false, status: 0, body: null };
  }
}

async function searchTrackId(name, artist, accessToken) {
  const q = encodeURIComponent(`track:"${quote(name)}" artist:"${quote(artist)}"`);
  const res = await spotifyGet(`https://api.spotify.com/v1/search?type=track&limit=1&q=${q}`, accessToken);
  const item = res.ok && res.body && res.body.tracks && res.body.tracks.items[0];
  return item ? item.id : null;
}

async function resolveHits(hits, accessToken, want) {
  hits.sort((a, b) => b.score - a.score);
  const ids = [];
  const seen = new Set();
  for (const h of hits) {
    if (ids.length >= want) break;
    const k = `${h.artist}|${h.name}`.toLowerCase();
    if (!h.artist || seen.has(k)) continue;
    seen.add(k);
    const id = await searchTrackId(h.name, h.artist, accessToken);
    if (id) ids.push(id);
  }
  return ids;
}

async function seedInfo(seedTrackIds, accessToken) {
  const out = [];
  for (const id of seedTrackIds) {
    const res = await spotifyGet(`https://api.spotify.com/v1/tracks/${id}`, accessToken);
    const t = res.ok && res.body;
    if (t && t.name && t.artists && t.artists[0]) out.push({ name: t.name, artist: t.artists[0].name });
  }
  return out;
}

/**
 * Similar tracks for Spotify seed ids from every enabled source.
 * @param {object} user  user model (reads user.listenbrainz)
 * @param {{only?: string[]}} [opts]  restrict to source ids
 * @returns {Promise<string[]>} Spotify track ids ([] on any failure)
 */
async function fromSimilarSources(user, seedTrackIds, accessToken, want, opts = {}) {
  try {
    const sources = activeSources(user, opts.only);
    if (!sources.length || !seedTrackIds.length) return [];
    const seeds = await seedInfo(seedTrackIds, accessToken);
    const hits = [];
    for (const s of sources) hits.push(...(await s.similar(seeds, user)));
    return await resolveHits(hits, accessToken, want);
  } catch (err) {
    logger.warn({ event: 'similar_sources_failed', err: err.message }, 'Similar sources failed');
    return [];
  }
}

/** The user's top recordings from ListenBrainz stats as Spotify track ids. */
async function listenbrainzSeedTracks(user, accessToken, count = 3) {
  const { username, token } = lbConfig(user);
  if (!username) return [];
  const res = await lbGet(
    `${LB_API}/stats/user/${encodeURIComponent(username)}/recordings?range=month&count=25`,
    token
  );
  const list = (res.ok && res.body && res.body.payload && res.body.payload.recordings) || [];
  const picks = [...list].sort(() => Math.random() - 0.5);
  const ids = [];
  for (const r of picks) {
    if (ids.length >= count) break;
    if (!r.track_name || !r.artist_name) continue;
    const id = await searchTrackId(r.track_name, r.artist_name, accessToken);
    if (id) ids.push(id);
  }
  return ids;
}

/** "Verbindung testen": @returns {{ok, message}} */
async function testListenbrainz({ username, token }) {
  if (!username) return { ok: false, message: 'Benutzername fehlt' };
  const user = encodeURIComponent(username);
  if (token) {
    const v = await lbGet(`${LB_API}/validate-token`, token);
    if (!v.ok || !v.body || !v.body.valid) return { ok: false, message: 'Token ungueltig' };
    if (v.body.user_name && v.body.user_name.toLowerCase() !== username.toLowerCase()) {
      return { ok: false, message: `Token gehoert zu ${v.body.user_name}, nicht zu ${username}` };
    }
  }
  const res = await lbGet(`${LB_API}/user/${user}/listen-count`, token);
  if (res.status === 404) return { ok: false, message: 'Benutzer nicht gefunden' };
  if (!res.ok) return { ok: false, message: 'ListenBrainz nicht erreichbar' };
  const count = res.body && res.body.payload && res.body.payload.count;
  return { ok: true, message: `Verbunden${typeof count === 'number' ? `, ${count} Listens` : ''}` };
}

module.exports = {
  activeSources,
  fromSimilarSources,
  lbConfig,
  listenbrainzSeedTracks,
  testListenbrainz,
};
