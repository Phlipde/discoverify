// Admin debug page: checks the assumptions this app makes about Spotify,
// ReccoBeats and Deezer. Each check costs at most one request per service,
// and Spotify checks are skipped while Spotify has paused the app.
const { limitedFetch } = require('./spotifyLimiter');
const limiter = require('./spotifyLimiter');
const usage = require('./usage');
const recs = require('./recommendations');
const UserController = require('../controllers/userController');

const RECCO = 'https://api.reccobeats.com/v1/track/recommendation';

const keysOf = (o) => (o && typeof o === 'object' ? Object.keys(o).sort() : []);
const result = (status, detail, data) => ({ status, detail, data });

async function seedOf(userId) {
  const user = await UserController.getUser(userId);
  const t = user && (user.recentTracks || [])[0];
  if (!t || !t.id) return null;
  return { trackId: t.id, name: t.name, artistId: t.artists && t.artists[0] && t.artists[0].id };
}

async function spotifyJson(url, accessToken) {
  const res = await limitedFetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  let body = null;
  try {
    body = await res.json();
  } catch (e) {
    body = null;
  }
  return { status: res.status, ok: res.ok, body };
}

async function recco(seedId) {
  const res = await limitedFetch(`${RECCO}?size=5&seeds=${seedId}`, {});
  let body = null;
  try {
    body = await res.json();
  } catch (e) {
    body = null;
  }
  return { status: res.status, ok: res.ok, body };
}

// id, title, the assumption it tests, whether it calls Spotify, the check.
const CHECKS = [
  {
    id: 'ban',
    title: 'Spotify pause (429)',
    assumption: 'Spotify is not rate-limiting this app right now.',
    spotify: false,
    run: async () => {
      const st = limiter.status();
      const last = limiter.lastRateLimit();
      const data = { ...st, lastRateLimit: last, gaps: { note: 'see SPOTIFY_MIN_INTERVAL_MS / SPOTIFY_BG_INTERVAL_MS' } };
      return st.limited
        ? result('warn', `Paused for another ${limiter.humanWait(st.retryAfterSec)}. Spotify checks below are skipped.`, data)
        : result('ok', last ? `Not paused. Last 429: Retry-After ${last.header} s.` : 'Not paused; no 429 seen since the last restart.', data);
    },
  },
  {
    id: 'usage',
    title: 'Request counter and budget',
    assumption: 'Daily Spotify requests stay below the budget.',
    spotify: false,
    run: async () => {
      const s = usage.summary();
      const ratio = s.spotify.budget ? s.spotify.used / s.spotify.budget : 0;
      return result(ratio >= 1 ? 'fail' : ratio > 0.7 ? 'warn' : 'ok', `${s.spotify.used} of ${s.spotify.budget || 'no'} budget today.`, s.spotify);
    },
  },
  {
    id: 'light',
    title: 'Light candidates in the last run',
    assumption: 'ReccoBeats data replaces per-song Spotify requests (light > 0).',
    spotify: false,
    run: async () => {
      const s = recs.lastCandidates();
      if (!s) return result('skipped', 'No run since the last restart. Run an update or a preview first.');
      if (!s.lazy) return result('skipped', 'The last run did not use the light path.', s);
      return s.light > 0
        ? result('ok', `${s.light} of ${s.total} candidates came without a Spotify request.`, s)
        : result('fail', 'light is 0: the ReccoBeats fields are not what the code expects (see the ReccoBeats check).', s);
    },
  },
  {
    id: 'reccobeats',
    title: 'ReccoBeats response shape',
    assumption: 'Items have trackTitle, isrc, href and artists[].href, so they can be turned into light tracks.',
    spotify: false,
    run: async ({ seed }) => {
      if (!seed) return result('skipped', 'No recent song to use as a seed yet.');
      const r = await recco(seed.trackId);
      const items = (r.body && r.body.content) || [];
      if (!r.ok || !items.length) return result('fail', `ReccoBeats answered HTTP ${r.status} with ${items.length} items.`, { body: r.body });
      const first = items[0];
      const lightable = items.filter((i) => recs.lightTrackOf(i)).length;
      const data = {
        itemKeys: keysOf(first),
        artistKeys: keysOf(first.artists && first.artists[0]),
        hasIsrc: items.filter((i) => i.isrc).length,
        lightable,
        of: items.length,
        sample: { trackTitle: first.trackTitle, href: first.href, isrc: first.isrc, durationMs: first.durationMs },
        isrc: first.isrc || null,
      };
      return lightable === items.length
        ? result('ok', `All ${items.length} items can be used as light tracks.`, data)
        : result(lightable ? 'warn' : 'fail', `${lightable} of ${items.length} items can be used as light tracks. Keys: ${data.itemKeys.join(', ')}`, data);
    },
  },
  {
    id: 'genres',
    title: 'Artist genres from Spotify',
    assumption: 'GET /artists/{id} still returns a genres list (otherwise genre filters and 290 lookups are wasted).',
    spotify: true,
    run: async ({ seed, accessToken }) => {
      if (!seed || !seed.artistId) return result('skipped', 'No recent song to take an artist from.');
      const r = await spotifyJson(`https://api.spotify.com/v1/artists/${seed.artistId}`, accessToken);
      if (!r.ok) return result('fail', `Spotify answered HTTP ${r.status}.`, { body: r.body });
      const data = { keys: keysOf(r.body), genres: r.body.genres };
      return Array.isArray(r.body.genres)
        ? result(r.body.genres.length ? 'ok' : 'warn', r.body.genres.length ? `Genres present: ${r.body.genres.join(', ')}` : 'genres exists but is empty for this artist (try another).', data)
        : result('fail', 'No genres field: Spotify no longer sends it. Genre filters cannot work.', data);
    },
  },
  {
    id: 'track',
    title: 'Track fields from Spotify',
    assumption: 'GET /tracks/{id} returns album images and ISRC; popularity is gone.',
    spotify: true,
    run: async ({ seed, accessToken }) => {
      if (!seed) return result('skipped', 'No recent song.');
      const r = await spotifyJson(`https://api.spotify.com/v1/tracks/${seed.trackId}`, accessToken);
      if (!r.ok) return result('fail', `Spotify answered HTTP ${r.status}.`, { body: r.body });
      const b = r.body;
      const data = {
        keys: keysOf(b),
        popularity: b.popularity,
        isrc: b.external_ids && b.external_ids.isrc,
        albumImages: ((b.album && b.album.images) || []).length,
        previewUrl: b.preview_url,
      };
      const missing = [!data.isrc && 'isrc', !data.albumImages && 'album images'].filter(Boolean);
      return missing.length
        ? result('warn', `Missing: ${missing.join(', ')}.`, data)
        : result('ok', `ISRC and cover present; popularity ${typeof b.popularity === 'number' ? `still sent (${b.popularity})` : 'not sent'}.`, data);
    },
  },
  {
    id: 'library',
    title: 'Liked-songs check',
    assumption: 'GET /me/library/contains takes spotify: URIs and answers a list of booleans.',
    spotify: true,
    run: async ({ seed, accessToken }) => {
      if (!seed) return result('skipped', 'No recent song.');
      const r = await spotifyJson(`https://api.spotify.com/v1/me/library/contains?uris=${encodeURIComponent(`spotify:track:${seed.trackId}`)}`, accessToken);
      return r.ok && Array.isArray(r.body)
        ? result('ok', `Answered ${JSON.stringify(r.body)}.`, { body: r.body })
        : result('fail', `HTTP ${r.status}: ${JSON.stringify(r.body)}`, { body: r.body });
    },
  },
  {
    id: 'snapshot',
    title: 'Playlist snapshot_id',
    assumption: 'GET /playlists/{id}?fields=snapshot_id works, so unchanged seed playlists are not re-read.',
    spotify: true,
    run: async ({ user, accessToken }) => {
      const id = user && user.playlistId;
      if (!id) return result('skipped', 'No target playlist yet.');
      const r = await spotifyJson(`https://api.spotify.com/v1/playlists/${id}?fields=snapshot_id`, accessToken);
      return r.ok && r.body && r.body.snapshot_id
        ? result('ok', 'snapshot_id is returned.', { snapshot_id: r.body.snapshot_id })
        : result('fail', `HTTP ${r.status}: ${JSON.stringify(r.body)}`, { body: r.body });
    },
  },
  {
    id: 'deezer',
    title: 'Deezer AI label',
    assumption: 'Deezer\'s public track data has a field that marks AI-generated music.',
    spotify: false,
    run: async ({ seed }) => {
      if (!seed) return result('skipped', 'No recent song to get an ISRC from.');
      const r = await recco(seed.trackId);
      const isrc = r.body && r.body.content && r.body.content.map((i) => i.isrc).find(Boolean);
      if (!isrc) return result('skipped', 'ReccoBeats gave no ISRC to look up.');
      // eslint-disable-next-line global-require
      const fetch = require('node-fetch');
      const res = await fetch(`https://api.deezer.com/track/isrc:${encodeURIComponent(isrc)}`);
      const body = await res.json().catch(() => null);
      if (!res.ok || !body || body.error) return result('fail', `Deezer answered HTTP ${res.status}: ${JSON.stringify(body && body.error)}`, { isrc });
      const hits = [...keysOf(body), ...keysOf(body.album)].filter((k) => /\bai\b|artificial|generated|synthetic/i.test(k));
      const data = { isrc, trackKeys: keysOf(body), albumKeys: keysOf(body.album), possibleAiFields: hits };
      return hits.length
        ? result('ok', `Possible AI fields: ${hits.join(', ')}`, data)
        : result('warn', 'Deezer answered, but no field looks like an AI label. The AI check cannot work with this data.', data);
    },
  },
];

function list() {
  return CHECKS.map(({ id, title, assumption, spotify }) => ({ id, title, assumption, spotify }));
}

async function runCheck(id, { userId, accessToken }) {
  const check = CHECKS.find((c) => c.id === id);
  if (!check) throw new Error('Unknown check');
  const base = { id: check.id, title: check.title, assumption: check.assumption, spotify: check.spotify, at: Date.now() };
  try {
    if (check.spotify && limiter.status().limited) {
      return { ...base, ...result('skipped', `Spotify has paused this app for another ${limiter.humanWait(limiter.status().retryAfterSec)}; not asked.`) };
    }
    const ctx = { userId, accessToken, user: await UserController.getUser(userId), seed: await seedOf(userId) };
    return { ...base, ...(await check.run(ctx)) };
  } catch (e) {
    return { ...base, ...result('fail', `Check crashed: ${e.message}`) };
  }
}

module.exports = { list, runCheck };
