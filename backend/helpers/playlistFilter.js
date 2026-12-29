/* eslint-disable no-restricted-syntax, no-await-in-loop */
// Applies the user's blocklist and AI filter to candidate tracks before they
// are written to the playlist.
const { limitedFetch: fetch, withFeature } = require('./spotifyLimiter');

const ArtistCache = require('../models/artistCacheSchema');
const { checkTrack } = require('./trackFilter');
const { countRecentReleases, isHeuristicSuspicious } = require('./aiDetector');
const { resolveLanguages } = require('./language');
const { applyRegions } = require('./regions');
const { ensureGenres } = require('./artistGenres');
const tasteFit = require('./tasteFit');
const rules = require('./rules');
const logger = require('./logger');

const DAY_MS = 24 * 60 * 60 * 1000;
const CACHE_DAYS = 30;

function isStale(date, days = CACHE_DAYS) {
  return !date || Date.now() - new Date(date).getTime() > days * DAY_MS;
}

async function spotifyGet(url, accessToken, attempt = 0) {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  // No retry loop here: the shared limiter already pauses every Spotify call
  // after a 429 (a loop sleeping a ban's Retry-After would hang for hours).
  if (!res.ok) return null;
  return res.json();
}

async function loadCache(artistIds) {
  const docs = await ArtistCache.find({ artistId: { $in: artistIds } });
  return new Map(docs.map((d) => [d.artistId, d]));
}

async function getOrCreate(cache, artist) {
  let doc = cache.get(artist.id);
  if (!doc) {
    doc = new ArtistCache({ artistId: artist.id, name: artist.name });
    cache.set(artist.id, doc);
  }
  return doc;
}

function trackSummary(track) {
  // Mid-size album cover (about 300px) for the preview and song lists.
  const imgs = (track.album && track.album.images) || [];
  const cover = imgs[1] || imgs[0];
  return {
    id: track.id,
    name: track.name,
    album: track.album ? track.album.name : undefined,
    image: cover && cover.url ? cover.url : undefined,
    artists: (track.artists || []).map((a) => ({ id: a.id, name: a.name })),
  };
}

/**
 * @returns {Promise<{ kept: object[], blocked: {track: object, reason: string}[] }>}
 */
async function filterTracksImpl(user, tracks, accessToken) {
  // old saved shapes are read as the current one (rules.js)
  const filters = rules.normalize((user.filters && user.filters.toObject
    ? user.filters.toObject()
    : user.filters) || {});
  const ai = filters.ai || {};
  if (!tracks.length) return { kept: [], blocked: [] };

  const artists = new Map();
  for (const t of tracks) {
    for (const a of t.artists || []) artists.set(a.id, a);
  }

  const tasteFitOn = tasteFit.sanitize(filters.tasteFit).enabled && !!user.userId;
  const needGenres =
    (filters.blockedGenres && filters.blockedGenres.length > 0) ||
    filters.allow.genres.length > 0 ||
    ai.heuristics ||
    tasteFitOn ||
    (filters.regions && (filters.regions.indian === 'block' || ['block', 'demote'].includes(filters.regions.turkish))) ||
    (filters.language && filters.language.enabled);
  const cache = await loadCache([...artists.keys()]);
  const dirty = new Set();

  let genreInfo = null;
  if (needGenres) {
    genreInfo = await ensureGenres(artists, (artist) => getOrCreate(cache, artist), dirty);
    if (genreInfo.pending > 0) {
      logger.info(
        { event: 'genres_pending', ...genreInfo },
        `Genre data still missing for ${genreInfo.pending} of ${genreInfo.total} artists`
      );
    }
  }

  const aiArtistIds = new Set();

  if (ai.heuristics) {
    const threshold = ai.heuristicReleaseThreshold || 12;
    const flagged = new Set((user.flaggedArtists || []).map((a) => a.id));
    for (const artist of artists.values()) {
      const doc = await getOrCreate(cache, artist);
      if ((doc.genres || []).length > 0) continue;
      // no verdict before the genre lookup has answered for this artist
      if (!doc.genresFetchedAt) continue;
      if (isStale(doc.heuristicCheckedAt)) {
        const albums = await spotifyGet(
          `https://api.spotify.com/v1/artists/${artist.id}/albums?include_groups=album,single&limit=50`,
          accessToken
        );
        if (albums) {
          doc.releasesLastYear = countRecentReleases(albums.items);
          doc.heuristicCheckedAt = new Date();
          dirty.add(doc);
        }
      }
      if (isHeuristicSuspicious(doc.genres, doc.releasesLastYear || 0, threshold)) {
        if (ai.heuristicAction === 'block') aiArtistIds.add(artist.id);
        if (!flagged.has(artist.id)) {
          flagged.add(artist.id);
          if (!user.flaggedArtists) user.flaggedArtists = [];
          user.flaggedArtists.push({
            id: artist.id,
            name: artist.name,
            reason: `no genre tags, ${doc.releasesLastYear} releases in 12 months`,
            flaggedAt: new Date(),
          });
        }
      }
    }
  }

  await Promise.all([...dirty].map((d) => d.save().catch(() => null)));

  const artistGenres = new Map(
    [...cache.values()].map((d) => [d.artistId, d.genres || []])
  );

  let languages = null;
  if (
    filters.language &&
    filters.language.enabled &&
    ((filters.language.allowed || []).length || (filters.language.blocked || []).length)
  ) {
    languages = await resolveLanguages(tracks, artistGenres, filters.language);
  }

  const kept = [];
  const blocked = [];
  // songs an "always" rule keeps are not touched by the softer rules below
  const exempt = new Set();
  for (const t of tracks) {
    const verdict = checkTrack(t, filters, { artistGenres, aiArtistIds, languages });
    if (verdict.blocked) blocked.push({ track: trackSummary(t), reason: verdict.reason });
    else {
      kept.push(t);
      if (verdict.exempt) exempt.add(t.id);
    }
  }
  // run a soft rule on the songs that are not exempt, exempt ones keep their place
  const softly = (list, run) => {
    if (!exempt.size) return run(list);
    const rest = run(list.filter((t) => !exempt.has(t.id)));
    const merged = [...rest.kept];
    list.forEach((t, i) => {
      if (exempt.has(t.id)) merged.splice(Math.min(i, merged.length), 0, t);
    });
    return { ...rest, kept: merged };
  };

  // Indian / Turkish music: works on what the tracks carry, see regions.js
  const artistCountries = new Map(
    [...cache.values()].filter((d) => d.country).map((d) => [d.artistId, d.country])
  );
  // far from what the user listens to: see tasteFit.js
  let fitStats = null;
  if (tasteFitOn) {
    const summary = await tasteFit.ensureProfile(user, accessToken, {
      loadDocs: async (ids) => {
        const missing = ids.filter((id) => !cache.has(id));
        (await ArtistCache.find({ artistId: { $in: missing } })).forEach((d) => cache.set(d.artistId, d));
        return new Map(ids.filter((id) => cache.has(id)).map((id) => [id, cache.get(id)]));
      },
      create: (a) => getOrCreate(cache, a),
    }).catch((e) => {
      logger.warn({ event: 'taste_profile_failed', err: e.message }, 'Taste profile failed');
      return null;
    });
    if (summary) {
      const docsById = new Map([...cache.entries()]);
      // "also fine" genres and countries are the always-lists (rules.js)
      const tfCfg = {
        ...filters.tasteFit,
        extraGenres: filters.allow.genres,
        extraCountries: filters.allow.artistCountries,
      };
      const fit = softly(kept, (list) => tasteFit.apply(list, docsById, tasteFit.effective(summary, tfCfg), tfCfg));
      fit.blocked.forEach((b) => blocked.push({ track: trackSummary(b.track), reason: b.reason }));
      kept.splice(0, kept.length, ...fit.kept);
      fitStats = fit.stats;
    }
  }

  const regional = softly(kept, (list) => applyRegions(list, filters.regions, artistGenres, artistCountries));
  regional.blocked.forEach((b) => blocked.push({ track: trackSummary(b.track), reason: b.reason }));
  kept.splice(0, kept.length, ...regional.kept);

  if (blocked.length) {
    logger.info(
      {
        event: 'tracks_filtered',
        blockedCount: blocked.length,
        blocked: blocked.map((b) => `${b.track.name} — ${b.reason}`),
      },
      `Filtered out ${blocked.length} tracks`
    );
  }

  return { kept, blocked, genres: genreInfo, tasteFit: fitStats };
}

const filterTracks = (...args) => withFeature('filters', () => filterTracksImpl(...args));

module.exports = { filterTracks, trackSummary };
