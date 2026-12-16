// Request explorer for the admin debug page: every kind of outbound request
// the app sends (read-only ones), one per click, with the full raw answer.
// Writes (creating or filling playlists) are deliberately not offered.
// Test values come from what is already in SQLite; no extra Spotify calls.
const nodeFetch = require('node-fetch');
const { limitedFetch } = require('./spotifyLimiter');
const limiter = require('./spotifyLimiter');
const settings = require('./settings');
const secretBox = require('./secretBox');
const UserController = require('../controllers/userController');
const ArtistCache = require('../models/artistCacheSchema');

const UA = 'Discoverify (self-hosted; github.com/Phlipde/discoverify)';
const MAX_BODY = 1500000; // characters of the answer sent back
const SP = 'https://api.spotify.com/v1';
const RB = 'https://api.reccobeats.com/v1';
const LB = 'https://api.listenbrainz.org/1';
const LBL = 'https://labs.api.listenbrainz.org';
const ALGO_REC = 'session_based_days_9000_session_300_contribution_5_threshold_15_limit_50_skip_30';
const ALGO_ART = 'session_based_days_9000_session_300_contribution_5_threshold_15_limit_50_filter_True_skip_30';

// Every value a request can use. `picker` = where the UI offers real values.
const PARAMS = {
  track: { label: 'Track id', picker: 'tracks', id: true },
  tracks: { label: 'Track ids (comma separated)', picker: 'tracks', ids: true },
  artist: { label: 'Artist id', picker: 'artists', id: true },
  album: { label: 'Album id', picker: 'found', id: true },
  playlist: { label: 'Playlist id', picker: 'playlists', id: true },
  isrc: { label: 'ISRC', picker: 'found' },
  trackName: { label: 'Track name', picker: 'tracks' },
  artistName: { label: 'Artist name', picker: 'tracks' },
  albumName: { label: 'Album name', picker: 'tracks' },
  durationSec: { label: 'Duration (s)', picker: null },
  q: { label: 'Search text', picker: null },
  timeRange: { label: 'time_range', options: ['short_term', 'medium_term', 'long_term'] },
  limit: { label: 'limit', picker: null },
  size: { label: 'size', picker: null },
  includeGroups: { label: 'include_groups', picker: null },
  fields: { label: 'fields', picker: null },
  recordingMbid: { label: 'Recording MBID', picker: 'found' },
  artistMbid: { label: 'Artist MBID', picker: 'found' },
  lbUser: { label: 'ListenBrainz user', picker: null },
  deezerAlbum: { label: 'Deezer album id', picker: 'found' },
};

const PARAM_DEFAULTS = {
  timeRange: 'medium_term', limit: '10', size: '5', includeGroups: 'album,single', fields: 'snapshot_id',
};

const idOk = (v) => /^[A-Za-z0-9]{8,30}$/.test(String(v || ''));
const need = (p, name) => {
  const v = p[name] === undefined || p[name] === null ? '' : String(p[name]).trim();
  if (!v) throw new Error(`Fill in "${PARAMS[name].label}" first`);
  if (PARAMS[name].id && !idOk(v)) throw new Error(`"${PARAMS[name].label}" does not look like an id`);
  if (PARAMS[name].ids && !v.split(',').every((x) => idOk(x.trim()))) throw new Error('Track ids: comma separated Spotify ids');
  return v;
};
const num = (p, name, dflt, max) => Math.max(1, Math.min(max, parseInt(p[name], 10) || dflt));
const enc = encodeURIComponent;
const get = (url, extra = {}) => ({ method: 'GET', url, ...extra });

// group: spotify | reccobeats | lastfm | listenbrainz | musicbrainz | lrclib | deezer | gemini
const CATALOG = [
  { id: 'sp_me', group: 'spotify', title: 'Current user', params: [], build: () => get(`${SP}/me`) },
  { id: 'sp_top_tracks', group: 'spotify', title: 'Top tracks', params: ['timeRange', 'limit'], build: (p) => get(`${SP}/me/top/tracks?limit=${num(p, 'limit', 10, 50)}&time_range=${enc(p.timeRange || 'medium_term')}`) },
  { id: 'sp_top_artists', group: 'spotify', title: 'Top artists', params: ['timeRange', 'limit'], build: (p) => get(`${SP}/me/top/artists?limit=${num(p, 'limit', 10, 50)}&time_range=${enc(p.timeRange || 'medium_term')}`) },
  { id: 'sp_recent', group: 'spotify', title: 'Recently played', params: ['limit'], build: (p) => get(`${SP}/me/player/recently-played?limit=${num(p, 'limit', 10, 50)}`) },
  { id: 'sp_my_playlists', group: 'spotify', title: 'My playlists', params: ['limit'], build: (p) => get(`${SP}/me/playlists?limit=${num(p, 'limit', 10, 50)}`) },
  { id: 'sp_library_contains', group: 'spotify', title: 'Liked-songs check', params: ['tracks'], build: (p) => get(`${SP}/me/library/contains?uris=${need(p, 'tracks').split(',').map((x) => enc(`spotify:track:${x.trim()}`)).join(',')}`) },
  { id: 'sp_track', group: 'spotify', title: 'Track', params: ['track'], build: (p) => get(`${SP}/tracks/${need(p, 'track')}`) },
  { id: 'sp_artist', group: 'spotify', title: 'Artist', params: ['artist'], build: (p) => get(`${SP}/artists/${need(p, 'artist')}`) },
  { id: 'sp_artist_albums', group: 'spotify', title: 'Artist albums', params: ['artist', 'includeGroups', 'limit'], build: (p) => get(`${SP}/artists/${need(p, 'artist')}/albums?include_groups=${enc(p.includeGroups || 'album,single')}&limit=${num(p, 'limit', 10, 50)}`) },
  { id: 'sp_album_tracks', group: 'spotify', title: 'Album tracks', params: ['album', 'limit'], build: (p) => get(`${SP}/albums/${need(p, 'album')}/tracks?limit=${num(p, 'limit', 10, 50)}`) },
  { id: 'sp_search', group: 'spotify', title: 'Search tracks', params: ['q', 'limit'], build: (p) => get(`${SP}/search?type=track&limit=${num(p, 'limit', 5, 10)}&q=${enc(need({ q: p.q || (p.trackName && p.artistName ? `track:"${p.trackName}" artist:"${p.artistName}"` : '') }, 'q'))}`) },
  { id: 'sp_playlist', group: 'spotify', title: 'Playlist', params: ['playlist', 'fields'], build: (p) => get(`${SP}/playlists/${need(p, 'playlist')}${p.fields ? `?fields=${enc(p.fields)}` : ''}`) },
  { id: 'sp_playlist_items', group: 'spotify', title: 'Playlist items', params: ['playlist', 'limit'], build: (p) => get(`${SP}/playlists/${need(p, 'playlist')}/items?limit=${num(p, 'limit', 10, 100)}`) },

  { id: 'rb_recommend', group: 'reccobeats', title: 'Recommendations', params: ['tracks', 'size'], build: (p) => get(`${RB}/track/recommendation?size=${num(p, 'size', 5, 100)}&seeds=${enc(need(p, 'tracks'))}`) },
  { id: 'rb_features', group: 'reccobeats', title: 'Audio features', params: ['track'], build: (p) => get(`${RB}/audio-features?ids=${enc(need(p, 'track'))}`) },
  { id: 'rb_track', group: 'reccobeats', title: 'Track lookup', params: ['track'], build: (p) => get(`${RB}/track?ids=${enc(need(p, 'track'))}`) },

  { id: 'lf_similar', group: 'lastfm', title: 'Similar tracks (Last.fm)', params: ['artistName', 'trackName', 'limit'], secrets: ['lastfm'], build: (p, c) => {
    if (!c.secrets.lastfm) throw new Error('No Last.fm key set (server settings)');
    const q = new URLSearchParams({ method: 'track.getsimilar', artist: need(p, 'artistName'), track: need(p, 'trackName'), api_key: c.secrets.lastfm, format: 'json', autocorrect: '1', limit: String(num(p, 'limit', 10, 50)) });
    return get(`https://ws.audioscrobbler.com/2.0/?${q}`);
  } },

  { id: 'lb_validate', group: 'listenbrainz', title: 'Validate token', params: [], secrets: ['lbToken'], build: (p, c) => get(`${LB}/validate-token`, { headers: lbHeaders(c) }) },
  { id: 'lb_map', group: 'listenbrainz', title: 'MusicBrainz mapping', params: ['trackName', 'artistName'], build: (p, c) => get(`${LBL}/mbid-mapping/json?${new URLSearchParams({ recording_name: need(p, 'trackName'), artist_credit_name: need(p, 'artistName') })}`, { headers: lbHeaders(c) }) },
  { id: 'lb_similar_rec', group: 'listenbrainz', title: 'Similar recordings', params: ['recordingMbid'], build: (p, c) => get(`${LBL}/similar-recordings/json?recording_mbids=${enc(need(p, 'recordingMbid'))}&algorithm=${ALGO_REC}`, { headers: lbHeaders(c) }) },
  { id: 'lb_similar_art', group: 'listenbrainz', title: 'Similar artists', params: ['artistMbid'], build: (p, c) => get(`${LBL}/similar-artists/json?artist_mbids=${enc(need(p, 'artistMbid'))}&algorithm=${ALGO_ART}`, { headers: lbHeaders(c) }) },
  { id: 'lb_top_artist', group: 'listenbrainz', title: 'Top recordings of an artist', params: ['artistMbid'], build: (p, c) => get(`${LB}/popularity/top-recordings-for-artist/${enc(need(p, 'artistMbid'))}`, { headers: lbHeaders(c) }) },
  { id: 'lb_user_top', group: 'listenbrainz', title: 'Your top recordings', params: ['lbUser'], build: (p, c) => get(`${LB}/stats/user/${enc(need({ lbUser: p.lbUser || c.lbUser }, 'lbUser'))}/recordings?range=month&count=${num(p, 'limit', 10, 50)}`, { headers: lbHeaders(c) }) },

  { id: 'mb_artist', group: 'musicbrainz', title: 'Artist search', params: ['artistName'], build: (p) => get(`https://musicbrainz.org/ws/2/artist/?${new URLSearchParams({ query: `artist:"${need(p, 'artistName').replace(/"/g, '')}"`, fmt: 'json', limit: '3' })}`, { headers: { 'User-Agent': UA } }) },
  { id: 'lrc_get', group: 'lrclib', title: 'Lyrics lookup', params: ['trackName', 'artistName', 'albumName', 'durationSec'], build: (p) => {
    const q = new URLSearchParams({ track_name: need(p, 'trackName'), artist_name: need(p, 'artistName') });
    if (p.albumName) q.set('album_name', p.albumName);
    if (p.durationSec) q.set('duration', String(parseInt(p.durationSec, 10) || 0));
    return get(`https://lrclib.net/api/get?${q}`, { headers: { 'User-Agent': UA } });
  } },
  { id: 'dz_track', group: 'deezer', title: 'Track by ISRC', params: ['isrc'], build: (p) => get(`https://api.deezer.com/track/isrc:${enc(need(p, 'isrc'))}`) },
  { id: 'dz_album', group: 'deezer', title: 'Album', params: ['deezerAlbum'], build: (p) => get(`https://api.deezer.com/album/${enc(need(p, 'deezerAlbum'))}`) },
  { id: 'gm_models', group: 'gemini', title: 'List models (checks the key)', params: [], secrets: ['gemini'], build: (p, c) => {
    if (!c.secrets.gemini) throw new Error('No Gemini key set (server settings)');
    return get(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=5&key=${enc(c.secrets.gemini)}`);
  } },
];

function lbHeaders(c) {
  return c.secrets.lbToken ? { Authorization: `Token ${c.secrets.lbToken}` } : {};
}

function list() {
  return {
    requests: CATALOG.map(({ id, group, title, params }) => ({ id, group, title, params })),
    params: PARAMS,
    defaults: PARAM_DEFAULTS,
    notOffered: 'Requests that change something are not offered: creating or filling playlists, cover and description updates, token refresh, notifications, Gemini prompts (they cost money).',
  };
}

// ---- test values from SQLite (no Spotify calls) ----

const joinNames = (artists) => (artists || []).map((a) => a.name).filter(Boolean).join(', ');

async function samples(userId) {
  const user = await UserController.getUser(userId);
  const tracks = new Map();
  const addTrack = (t, from) => {
    if (!t || !t.id || tracks.has(t.id)) return;
    tracks.set(t.id, {
      id: t.id, name: t.name, album: t.album, artistId: t.artists && t.artists[0] && t.artists[0].id,
      artistName: t.artists && t.artists[0] && t.artists[0].name,
      label: `${t.name || t.id} — ${joinNames(t.artists)}`, from,
    });
  };
  (user.recentTracks || []).forEach((t) => addTrack(t, 'today'));
  (user.extraPlaylists || []).forEach((e) => (e.recentTracks || []).forEach((t) => addTrack(t, e.name || 'extra')));
  ((user.taste && user.taste.likedSeeds) || []).forEach((id) => addTrack({ id, name: id }, 'liked seed'));

  const artists = new Map();
  tracks.forEach((t) => t.artistId && !artists.has(t.artistId) && artists.set(t.artistId, { id: t.artistId, label: `${t.artistName} (from your songs)` }));
  try {
    (await ArtistCache.find({})).forEach((a) => !artists.has(a.artistId) && artists.set(a.artistId, { id: a.artistId, label: `${a.name || a.artistId} (looked up before)` }));
  } catch (e) { /* optional */ }
  Object.entries((user.taste && user.taste.artistScores) || {}).forEach(([id, score]) => !artists.has(id) && artists.set(id, { id, label: `${id} (taste score ${score})` }));

  const playlists = [];
  const addPl = (id, label) => id && !playlists.some((p) => p.id === id) && playlists.push({ id, label });
  addPl(user.playlistId, 'Discover Daily');
  addPl(user.archive && user.archive.playlistId, 'Archive');
  addPl(user.bonus && user.bonus.playlistId, 'More like this');
  (user.extraPlaylists || []).forEach((e) => addPl(e.playlistId, e.name || 'Extra playlist'));
  Object.entries(user.moods || {}).forEach(([k, v]) => addPl(v && v.playlistId, `Mood ${k}`));

  const first = [...tracks.values()][0] || null;
  const lb = (user.listenbrainz && user.listenbrainz.username) || '';
  return {
    tracks: [...tracks.values()].slice(0, 200),
    artists: [...artists.values()].slice(0, 300),
    playlists,
    defaults: {
      track: first && first.id, tracks: [...tracks.keys()].slice(0, 3).join(','),
      trackName: first && first.name, artistName: first && first.artistName, albumName: first && first.album,
      artist: first && first.artistId, playlist: (playlists[0] || {}).id, lbUser: lb,
    },
  };
}

// ---- ids found inside an answer, so they can be used as test values ----

function extractFound(body) {
  const out = [];
  const seen = new Set();
  const add = (kind, value, label) => {
    const k = `${kind}:${value}`;
    if (!value || seen.has(k) || out.length >= 60) return;
    seen.add(k);
    out.push({ kind, value: String(value), label: label || String(value) });
  };
  const spotifyId = (href) => (/open\.spotify\.com\/(track|artist|album|playlist)\/([A-Za-z0-9]+)/.exec(href || '') || []);
  (function walk(o, depth) {
    if (!o || typeof o !== 'object' || depth > 7) return;
    if (Array.isArray(o)) { o.forEach((x) => walk(x, depth + 1)); return; }
    if (typeof o.id === 'string' && ['track', 'artist', 'album', 'playlist'].includes(o.type) && idOk(o.id)) add(o.type, o.id, o.name);
    if (o.external_ids && o.external_ids.isrc) add('isrc', o.external_ids.isrc, `${o.name || ''} ISRC`);
    if (typeof o.isrc === 'string') add('isrc', o.isrc, `${o.trackTitle || o.title || ''} ISRC`);
    const m = spotifyId(o.href);
    if (m[1] && m[1] !== 'playlist') add(m[1], m[2], o.trackTitle || o.name);
    ['recording_mbid', 'artist_mbid'].forEach((key) => typeof o[key] === 'string' && add(key === 'recording_mbid' ? 'recordingMbid' : 'artistMbid', o[key], o.recording_name || o.name || o[key]));
    (o.artist_mbids || []).forEach((x) => add('artistMbid', x, o.artist_credit_name));
    if (o.album && o.album.id && typeof o.album.id === 'number' && o.album.title) add('deezerAlbum', o.album.id, o.album.title);
    Object.values(o).forEach((v) => walk(v, depth + 1));
  }(body, 0));
  return out;
}

// ---- running one request ----

async function run(id, params, { userId, accessToken }) {
  const def = CATALOG.find((c) => c.id === id);
  if (!def) throw new Error('Unknown request');
  const user = await UserController.getUser(userId);
  const lb = (user && user.listenbrainz) || {};
  const ctx = {
    lbUser: (lb.username || '').trim(),
    secrets: { lastfm: settings.get('LASTFM_API_KEY') || '', gemini: settings.get('GEMINI_API_KEY') || '', lbToken: secretBox.open(lb.token) || '' },
  };
  const spec = def.build(params || {}, ctx);
  const mask = (text) => Object.values(ctx.secrets).filter(Boolean).reduce((t, s) => t.split(s).join('***'), String(text));
  const shown = { method: spec.method, url: mask(spec.url) };

  const isSpotify = def.group === 'spotify';
  if (isSpotify && limiter.status().limited) {
    return { request: shown, skipped: true, reason: `Spotify has paused this app for another ${limiter.humanWait(limiter.status().retryAfterSec)}. Nothing was sent.` };
  }
  const headers = { ...(spec.headers || {}), ...(isSpotify ? { Authorization: `Bearer ${accessToken}` } : { Accept: 'application/json' }) };
  const started = Date.now();
  let res;
  try {
    res = isSpotify
      ? await limitedFetch(spec.url, { method: spec.method, headers })
      : await nodeFetch(spec.url, { method: spec.method, headers, timeout: 15000 });
  } catch (e) {
    return { request: shown, error: mask(e.message), ms: Date.now() - started };
  }
  const text = await res.text().catch(() => '');
  let body = null;
  try { body = JSON.parse(text); } catch (e) { body = null; }
  const keep = ['content-type', 'retry-after', 'cache-control', 'date', 'etag'];
  const outHeaders = {};
  if (res.headers && typeof res.headers.forEach === 'function') {
    res.headers.forEach((v, k) => { if (keep.includes(k) || k.startsWith('x-ratelimit')) outHeaders[k] = mask(v); });
  } else if (res.headers && res.headers.get && res.headers.get('retry-after')) {
    outHeaders['retry-after'] = res.headers.get('retry-after');
  }
  const raw = mask(body !== null ? JSON.stringify(body, null, 2) : text);
  return {
    request: shown,
    status: res.status,
    ok: res.ok,
    ms: Date.now() - started,
    headers: outHeaders,
    truncated: raw.length > MAX_BODY,
    body: raw.slice(0, MAX_BODY),
    isJson: body !== null,
    found: body !== null ? extractFound(body) : [],
  };
}

module.exports = { list, samples, run, extractFound, CATALOG };
