// Gemini as an extra candidate source ("curator"). Opt-in per user
// (features.geminiCurator) and only when the server has a Gemini key. Sends
// titles/artists of the user's top songs and rated songs to Google, gets back
// ~count songs as [{title, artist}], resolves each through Spotify search.
// One answer per user per day is cached so a dry run and the real run share it.
const { limitedFetch: fetch } = require('./spotifyLimiter');
const gemini = require('./gemini');
const logger = require('./logger');

const CONCURRENCY = 4;
const cache = new Map(); // `${userId}:${day}:${count}` -> Promise<string[]>

const day = () => new Date().toISOString().slice(0, 10);
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Top items with names (SpotifyHelper.getTop only returns ids). Fails soft. */
async function topNames(type, range, accessToken) {
  try {
    const res = await fetch(`https://api.spotify.com/v1/me/top/${type}?limit=20&time_range=${range}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: 15000,
    });
    const body = res.ok ? await res.json() : null;
    return ((body && body.items) || []).filter((x) => x && x.id);
  } catch (e) {
    return [];
  }
}

function buildPrompt(taste, want) {
  return [
    `You are a music curator. Suggest ${want} songs this listener has probably not heard yet but would enjoy, based on their taste.`,
    'Prefer a mix of well-known and lesser-known artists, no more than two songs per artist, and only real songs that exist on Spotify.',
    `Top artists: ${taste.artists.join('; ') || 'unknown'}`,
    `Top songs: ${taste.tracks.join('; ') || 'unknown'}`,
    `Songs the listener liked: ${taste.liked.join('; ') || 'none yet'}`,
    `Songs the listener disliked: ${taste.disliked.join('; ') || 'none yet'}`,
    `Never suggest these artists: ${taste.blocked.join('; ') || 'none'}`,
    'Do not suggest any of the songs listed above.',
    'Answer with JSON only: an array of objects {"title": "...", "artist": "..."}.',
  ].join('\n');
}

/** Pure: [{title, artist}] out of a generateContent response; drops junk and repeats. */
function parsePicks(body) {
  let arr;
  try {
    arr = JSON.parse(gemini.responseText(body));
  } catch (e) {
    throw new Error('Gemini answer was not valid JSON');
  }
  if (arr && !Array.isArray(arr) && Array.isArray(arr.songs)) arr = arr.songs;
  if (!Array.isArray(arr)) throw new Error('Gemini answer was not a list');
  const seen = new Set();
  const out = [];
  arr.forEach((x) => {
    const title = x && typeof x.title === 'string' ? x.title.trim().slice(0, 150) : '';
    const artist = x && typeof x.artist === 'string' ? x.artist.trim().slice(0, 150) : '';
    const k = `${norm(artist)}|${norm(title)}`;
    if (!title || !artist || seen.has(k)) return;
    seen.add(k);
    out.push({ title, artist });
  });
  return out;
}

async function run(user, accessToken, count) {
  const { searchTrack } = require('./recommendations'); // lazy: recommendations requires us
  const [topTracks, topArtists, shortTracks] = await Promise.all([
    topNames('tracks', 'medium_term', accessToken),
    topNames('artists', 'medium_term', accessToken),
    topNames('tracks', 'short_term', accessToken),
  ]);
  const own = new Set([...topTracks, ...shortTracks].map((t) => t.id));
  const t = gemini.tasteSummary(user);
  const taste = {
    artists: topArtists.slice(0, 15).map((a) => a.name),
    tracks: [...shortTracks, ...topTracks].slice(0, 25).map(gemini.line),
    ...t,
    blocked: t.blockedArtists,
  };
  const want = Math.min(60, Math.ceil(count * 1.4));
  const body = await gemini.generate(buildPrompt(taste, want), 0.9);
  const blocked = new Set(t.blockedArtists.map(norm));
  const picks = parsePicks(body).filter((p) => !blocked.has(norm(p.artist)));

  const ids = [];
  const seen = new Set();
  for (let i = 0; i < picks.length && ids.length < count; i += CONCURRENCY) {
    const chunk = picks.slice(i, i + CONCURRENCY);
    // eslint-disable-next-line no-await-in-loop
    const found = await Promise.all(chunk.map((p) => searchTrack(p.title, p.artist, accessToken).catch(() => null)));
    found.forEach((id) => {
      if (id && !seen.has(id) && !own.has(id) && ids.length < count) {
        seen.add(id);
        ids.push(id);
      }
    });
  }
  logger.info({ event: 'gemini_curator', asked: picks.length, found: ids.length }, 'Gemini curator resolved songs');
  return ids;
}

/**
 * @returns {Promise<string[]>} Spotify track ids; [] on any failure (never throws)
 */
function curate(user, accessToken, count = 30) {
  if (!gemini.configured()) return Promise.resolve([]);
  const n = Math.max(10, Math.min(50, Math.round(Number(count)) || 30));
  const key = `${user.userId}:${day()}:${n}`;
  if (!cache.has(key)) {
    if (cache.size > 100) cache.clear();
    const p = run(user, accessToken, n).catch((err) => {
      logger.warn({ event: 'gemini_curator_failed', err: err.message }, 'Gemini curator failed');
      cache.delete(key); // do not pin a failure for the whole day
      return [];
    });
    cache.set(key, p);
  }
  return cache.get(key);
}

function clearCache() {
  cache.clear();
}

module.exports = { curate, parsePicks, buildPrompt, clearCache };
