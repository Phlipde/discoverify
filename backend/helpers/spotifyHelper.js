/* eslint-disable no-restricted-syntax */
require('dotenv').config();
const { limitedFetch: fetch } = require('./spotifyLimiter');
const fs = require('fs');

const UserController = require('../controllers/userController');
const { filterTracks, trackSummary } = require('./playlistFilter');
const rules = require('./rules');
const { getCandidates, loadTracks, hydrateTracks } = require('./recommendations');
const { checkTrack } = require('./trackFilter');
const { listenbrainzSeedTracks } = require('./similarSources');
const { radarTrackIds } = require('./releaseRadar');
const { decryptUserId } = require('./userIdCrypto');
const logger = require('./logger');
const history = require('./historyStore');
const exportSignals = require('./exportSignals');
const mixStats = require('./mixStats');
const { diversify, mixSeeds } = require('./diversity');
const aiEditor = require('./aiEditor');
const { pickCluster } = require('./seedCluster');
const skipLog = require('./skipLog');
const taste = require('./taste');
const alerts = require('./alerts');
const archive = require('./archive');
const feedbackPlaylists = require('./feedbackPlaylists');
const { profilesOf, MAIN_PROFILE } = require('./profiles');

const CLIENT_ID = process.env.SPOTIFY_API_CLIENT_ID;
const CLIENT_SECRET = process.env.SPOTIFY_API_CLIENT_SECRET;

const PLAYLIST_NAME = 'Discover Daily';
const PLAYLIST_DESCRIPTION =
  'Daily music, curated for you based on your listening history by your self-hosted Discoverify.';

// known artists per user object, for the length of one run
const knownCache = new WeakMap();

function who(user, userId) {
  return user.displayName ? `${user.displayName} (${userId})` : userId;
}

function SpotifyAPIException(deleteUser) {
  this.deleteUser = deleteUser;
}

// playlistId -> { snapshotId, ids }: see getPlaylistItemIds
const playlistIdCache = new Map();

class SpotifyHelper {
  static async getNewAccessToken(refreshToken) {
    const details = {
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
    };

    let formBody = [];
    // eslint-disable-next-line guard-for-in
    for (const property in details) {
      const encodedKey = encodeURIComponent(property);
      const encodedValue = encodeURIComponent(details[property]);
      formBody.push(`${encodedKey}=${encodedValue}`);
    }
    formBody = formBody.join('&');

    const result = await fetch(`https://accounts.spotify.com/api/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formBody,
    });

    const resultJSON = await result.json();

    if (resultJSON.error === 'invalid_grant') {
      throw new SpotifyAPIException(true);
    }

    return resultJSON.access_token;
  }

  static async getRefreshToken(code, redirectUri) {
    const details = {
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
    };

    let formBody = [];
    // eslint-disable-next-line guard-for-in
    for (const property in details) {
      const encodedKey = encodeURIComponent(property);
      const encodedValue = encodeURIComponent(details[property]);
      formBody.push(`${encodedKey}=${encodedValue}`);
    }
    formBody = formBody.join('&');

    const response = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formBody,
    });

    return response.json();
  }

  static async getTop(type, range, accessToken) {
    try {
      const result = await fetch(
        `https://api.spotify.com/v1/me/top/${type}?limit=20&time_range=${range}`,
        {
          Accepts: 'application/json',
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
      );

      const resultJSON = await result.json();

      // Standard fallback for older Node versions:
      const items = resultJSON && resultJSON.items ? resultJSON.items : [];
      return items.map((x) => x.id);
    } catch (e) {
      const result = await fetch(
        `https://api.spotify.com/v1/me/top/${type}?limit=20&time_range=${range}`,
        {
          Accepts: 'application/json',
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
      );

      const resultJSON = await result.json();

      // Standard fallback for older Node versions:
      const items = resultJSON && resultJSON.items ? resultJSON.items : [];
      return items.map((x) => x.id);
    }
  }

  // eslint-disable-next-line camelcase
  static async getAllTop(playlistOptions, access_token) {
    const allTimeArtists = playlistOptions.seeds.includes('AA')
      ? await this.getTop('artists', 'long_term', access_token)
      : null;
    const allTimeTracks = playlistOptions.seeds.includes('AT')
      ? await this.getTop('tracks', 'long_term', access_token)
      : null;

    const mediumTermArtists = playlistOptions.seeds.includes('MA')
      ? await this.getTop('artists', 'medium_term', access_token)
      : null;
    const mediumTermTracks = playlistOptions.seeds.includes('MT')
      ? await this.getTop('tracks', 'medium_term', access_token)
      : null;

    const shortTermArtists = playlistOptions.seeds.includes('SA')
      ? await this.getTop('artists', 'short_term', access_token)
      : null;
    const shortTermTracks = playlistOptions.seeds.includes('ST')
      ? await this.getTop('tracks', 'short_term', access_token)
      : null;

    return {
      allTime: { artists: allTimeArtists, tracks: allTimeTracks },
      mediumTerm: { artists: mediumTermArtists, tracks: mediumTermTracks },
      shortTerm: { artists: shortTermArtists, tracks: shortTermTracks },
    };
  }

  static getSeeds(playlistOptions, top) {
    const artists = [];
    const tracks = [];

    for (let i = 0; i < playlistOptions.seeds.length; i += 1) {
      switch (playlistOptions.seeds[i]) {
        case 'AT':
          if (top.allTime.tracks.length > 0) {
            const index = Math.floor(Math.random() * top.allTime.tracks.length);
            tracks.push(top.allTime.tracks[index]);
            top.allTime.tracks.splice(index, 1);
          }
          break;
        case 'MT':
          if (top.mediumTerm.tracks.length > 0) {
            const index = Math.floor(
              Math.random() * top.mediumTerm.tracks.length
            );
            tracks.push(top.mediumTerm.tracks[index]);
            top.mediumTerm.tracks.splice(index, 1);
          }
          break;
        case 'ST':
          if (top.shortTerm.tracks.length > 0) {
            const index = Math.floor(
              Math.random() * top.shortTerm.tracks.length
            );
            tracks.push(top.shortTerm.tracks[index]);
            top.shortTerm.tracks.splice(index, 1);
          }
          break;
        case 'AA':
          if (top.allTime.artists.length > 0) {
            const index = Math.floor(
              Math.random() * top.allTime.artists.length
            );
            artists.push(top.allTime.artists[index]);
            top.allTime.artists.splice(index, 1);
          }
          break;
        case 'MA':
          if (top.mediumTerm.artists.length > 0) {
            const index = Math.floor(
              Math.random() * top.mediumTerm.artists.length
            );
            artists.push(top.mediumTerm.artists[index]);
            top.mediumTerm.artists.splice(index, 1);
          }
          break;
        case 'SA':
          if (top.shortTerm.artists.length > 0) {
            const index = Math.floor(
              Math.random() * top.shortTerm.artists.length
            );
            artists.push(top.shortTerm.artists[index]);
            top.shortTerm.artists.splice(index, 1);
          }
          break;
        default:
          throw new Error(
            `Unexpected seed value found: ${playlistOptions.seeds[i]}`
          );
      }
    }

    return { artists, tracks };
  }

  // Spotify removed GET /me/tracks/contains in Feb 2026; /me/library/contains
  // takes full URIs, max 40 per request.
  static async getLiked(trackIds, accessToken) {
    const result = [];
    for (let i = 0; i < trackIds.length; i += 40) {
      const uris = trackIds
        .slice(i, i + 40)
        .map((id) => encodeURIComponent(`spotify:track:${id}`))
        .join(',');
      const response = await fetch(
        `https://api.spotify.com/v1/me/library/contains?uris=${uris}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
      );
      const json = await response.json();
      if (!Array.isArray(json)) {
        throw new Error(
          `Unexpected /me/library/contains response: ${JSON.stringify(json)}`
        );
      }
      result.push(...json);
    }
    return result;
  }

  /**
   * Picks the tracks for one profile's playlist.
   * Order: new tracks, then yesterday's (backfill), then older suggestions,
   * then tracks you already liked.
   */
  static async getTracks(
    user,
    userId,
    tracksInPlaylist,
    seeds,
    accessToken,
    profile = null,
    taken = new Set(),
    dryRun = false,
    opts = {}
  ) {
    const PLAYLIST_SIZE = 30;
    const target = profile ? profile.target : user;
    const profileKey = profile ? profile.key : MAIN_PROFILE;
    const features = user.features || {};
    const learning = features.learning !== false;
    const noRepeat = features.noRepeat !== false;

    let options = target.playlistOptions;
    if (!options && target === user) {
      options = (await UserController.restorePlaylistOptions(userId))
        .playlistOptions;
    }
    options = options || user.playlistOptions;

    const negativeSeeds = learning
      ? taste.pickRandom((user.taste && user.taste.skipped) || [], 5)
      : [];
    const { explain } = opts;
    const mixSources = new Map();
    // lazy: candidates are light objects from ReccoBeats; only the songs that
    // end up in the playlist are loaded in full from Spotify (see below)
    const candidates = await getCandidates(options, seeds, accessToken, {
      negativeSeeds,
      explain,
      noShuffle: opts.noShuffle,
      user,
      lazy: true,
      dailyMix: profileKey === MAIN_PROFILE,
      mixSources,
    });

    const filtered = await filterTracks(user, candidates, accessToken);
    let pool = filtered.kept.filter((t) => !taken.has(t.id));
    const blocked = [...filtered.blocked];
    // artists with an "always" rule are never dropped by what was learned or imported (rules.js)
    const allowRules = rules.normalize((user.filters && user.filters.toObject ? user.filters.toObject() : user.filters) || {}).allow;
    const rescue = (res) => {
      const saved = res.dropped.filter((d) => rules.artistAllowed(d.track, allowRules));
      return {
        kept: [...res.kept, ...saved.map((d) => d.track)],
        dropped: res.dropped.filter((d) => !saved.includes(d)),
      };
    };
    if (learning) {
      const ranked = rescue(taste.rank(pool, user.taste));
      pool = ranked.kept;
      blocked.push(...ranked.dropped);
    }
    const disc = await this.applyDiscovery(user, pool, target.discovery, accessToken);
    pool = disc.pool;
    blocked.push(...disc.dropped);

    // artists the imported listening history says you skip almost every time
    const dmCfg = (features.dailyMix || {});
    if (profileKey === MAIN_PROFILE && dmCfg.enabled && dmCfg.useHistory !== false) {
      const hist = exportSignals.forMix(user.userId);
      if (hist) {
        const r = rescue(exportSignals.dropSkipped(pool, hist.skippedArtists));
        pool = r.kept;
        blocked.push(...r.dropped);
      }
    }

    // thumbs down in the app: never again
    const ratings = user.ratings || {};
    const disliked = (t) => ratings[t.id] && ratings[t.id].r === -1;
    pool.filter(disliked).forEach((t) => blocked.push({ track: t, reason: 'you gave it a thumbs down' }));
    pool = pool.filter((t) => !disliked(t));

    if (profileKey === MAIN_PROFILE && learning && features.releaseRadar !== false && (!dryRun || explain)) {
      const radar = await this.releaseRadarTracks(user, accessToken);
      const fresh = radar.filter((t) => !taken.has(t.id) && !disliked(t));
      if (explain) fresh.forEach((t) => explain.set(t.id, { source: 'radar' }));
      const ids = new Set(fresh.map((t) => t.id));
      pool = [...fresh, ...pool.filter((t) => !ids.has(t.id))];
    }

    const summaries = new Map(pool.map((t) => [t.uri, trackSummary(t)]));
    const trackIds = pool.map((t) => t.id);
    const liked =
      pool.length === 0 ? [] : await this.getLiked(trackIds, accessToken);
    const seen = noRepeat
      ? history.seenBefore(user.userId, trackIds)
      : new Set();

    const fresh = [];
    const yesterday = [];
    const older = [];
    const likedTracks = [];
    pool.forEach((t, i) => {
      if (liked[i]) likedTracks.push(t);
      else if (tracksInPlaylist.has(t.id)) yesterday.push(t);
      else if (seen.has(t.id)) older.push(t);
      else fresh.push(t);
    });

    // spread over artists and label countries before the first 30 are cut
    const ordered = [...fresh, ...yesterday, ...older, ...likedTracks];
    const spread =
      features.diversity === false ? { list: ordered, deferred: 0 } : diversify(ordered, PLAYLIST_SIZE);
    if (spread.deferred) {
      logger.info({ event: 'diversity', deferred: spread.deferred }, 'Moved songs back to keep the list varied');
    }
    // AI editor (opt-in, real runs only): one Gemini request reorders the list and drops misfits;
    // on any problem the list stays as it is
    let editorTheme = '';
    let finalList = spread.list;
    const aiCfg = aiEditor.config(user);
    if (aiCfg.enabled && profileKey === MAIN_PROFILE && !dryRun) {
      const edited = await aiEditor.edit(user, spread.list, { size: PLAYLIST_SIZE, userKey: user.userId });
      finalList = edited.list;
      editorTheme = edited.entry.status === 'ok' ? edited.entry.theme || '' : '';
    }
    const chosen = await this.hydrateChosen(
      finalList,
      PLAYLIST_SIZE,
      accessToken,
      blocked,
      summaries,
      (user.filters && user.filters.toObject ? user.filters.toObject() : user.filters) || {}
    );
    if (explain) {
      const known = await this.knownArtists(user, accessToken);
      const bucketOf = new Map([
        ...fresh.map((t) => [t.id, 'new']),
        ...yesterday.map((t) => [t.id, 'yesterday']),
        ...older.map((t) => [t.id, 'older']),
        ...likedTracks.map((t) => [t.id, 'liked']),
      ]);
      chosen.forEach((t, i) => {
        explain.set(t.id, {
          ...(explain.get(t.id) || {}),
          position: i + 1,
          bucket: bucketOf.get(t.id),
          artistScore: taste.artistScore(user.taste, t),
          knownArtist: (t.artists || []).some((a) => known.has(a.id)),
        });
      });
      explain.blocked = blocked.map((b) => ({ ...trackSummary(b.track), reason: b.reason }));
      explain.candidateCount = candidates.length;
    }
    chosen.forEach((t) => taken.add(t.id));
    if (!dryRun) {
      history.record(user.userId, profileKey, chosen);
      try {
        mixStats.record(user.userId, chosen, mixSources);
      } catch (e) {
        logger.warn({ event: 'mixstats_failed', err: e.message }, 'Could not record mix sources');
      }
      skipLog.record(user.userId, profileKey, blocked);
    }

    target.recentTracks = chosen
      .map((t) => summaries.get(t.uri))
      .filter(Boolean);
    target.recentlyBlocked = blocked.map((b) => ({
      ...b.track,
      reason: b.reason,
    }));
    target.lastRun = {
      at: Date.now(),
      count: chosen.length,
      fresh: Math.min(fresh.length, PLAYLIST_SIZE),
      repeatsSkipped: seen.size,
      ...(editorTheme ? { theme: editorTheme } : {}),
    };

    return chosen.map((t) => t.uri);
  }

  /**
   * Takes the first `size` tracks of the ordered list in full Spotify form.
   * Light tracks are loaded now (one request each, only for songs that would
   * really be chosen) and checked against the album-name audiobook pattern,
   * which needs the album; rejected ones are replaced by the next in line.
   */
  static async hydrateChosen(ordered, size, accessToken, blocked, summaries, userFilters = {}) {
    const chosen = [];
    let next = 0;
    while (chosen.length < size && next < ordered.length) {
      const batch = ordered.slice(next, next + (size - chosen.length));
      next += batch.length;
      const full = await hydrateTracks(batch, accessToken);
      for (const t of full) {
        const verdict = t.album ? checkTrack(t, { blockAudiobookPatterns: userFilters.blockAudiobookPatterns }) : { blocked: false };
        if (verdict.blocked) {
          blocked.push({ track: trackSummary(t), reason: verdict.reason });
        } else {
          chosen.push(t);
          summaries.set(t.uri, trackSummary(t));
        }
      }
    }
    return chosen;
  }

  static async updatePlaylistTracks(playlistId, tracks, accessToken) {
    const res = await fetch(`https://api.spotify.com/v1/playlists/${playlistId}/items`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        uris: tracks,
      }),
    });
    if (res && res.ok === false) {
      throw new Error(`Spotify rejected the playlist update (HTTP ${res.status})`);
    }
  }

  static async getPlaylist(userId, playlistId, accessToken) {
    if (!playlistId) return null;

    let resultJSON;
    try {
      const result = await fetch(
        `https://api.spotify.com/v1/playlists/${playlistId}`,
        {
          Accepts: 'application/json',
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
      );

      resultJSON = await result.json();

      return resultJSON && resultJSON.owner && resultJSON.owner.id === userId
        ? resultJSON
        : null;
    } catch (e) {
      logger.warn(
        { event: 'spotify_playlist_fetch_retry', err: e.message },
        'Retrying Spotify playlist fetch'
      );

      const result = await fetch(
        `https://api.spotify.com/v1/playlists/${playlistId}`,
        {
          Accepts: 'application/json',
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
      );

      resultJSON = await result.json();

      return resultJSON && resultJSON.owner && resultJSON.owner.id === userId
        ? resultJSON
        : null;
    }
  }

  // Spotify renamed playlist.tracks to playlist.items (and track to item) in
  // Feb 2026; accept both shapes.
  static getPlaylistTrackIds(playlist) {
    const page = (playlist && (playlist.items || playlist.tracks)) || {};
    return new Set(
      (page.items || [])
        .map((x) => x.item || x.track)
        .filter(Boolean)
        .map((t) => t.id)
    );
  }

  static async createNamedPlaylist(name, description, accessToken) {
    const response = await fetch(
      // POST /users/{id}/playlists was removed in Feb 2026
      'https://api.spotify.com/v1/me/playlists',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ name, public: false, description }),
      }
    );
    const json = await response.json();
    if (!json || !json.id) {
      throw new Error(`Could not create playlist "${name}"`);
    }
    return json;
  }

  /** Creates the playlist for a profile and remembers its id on target. */
  static async createPlaylist(target, name, accessToken) {
    const playlist = await this.createNamedPlaylist(
      name || PLAYLIST_NAME,
      PLAYLIST_DESCRIPTION,
      accessToken
    );
    target.playlistId = playlist.id;
    return playlist;
  }

  static async getMe(accessToken) {
    const response = await fetch('https://api.spotify.com/v1/me', {
      Accepts: 'application/json',
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    return response.json();
  }

  static async getUserPlaylists(accessToken) {
    const response = await fetch(
      'https://api.spotify.com/v1/me/playlists?limit=50',
      {
        Accepts: 'application/json',
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );

    return response.json();
  }

  // Playlists the user owns (only those can be written to).
  static playlistInfo(p) {
    const images = (p.images || []).filter((i) => i && i.url);
    const page = p.items || p.tracks || {};
    return {
      id: p.id,
      name: p.name,
      image: images.length ? images[0].url : null,
      thumb: images.length ? images[images.length - 1].url : null,
      trackCount: typeof page.total === 'number' ? page.total : null,
      owner: (p.owner && (p.owner.display_name || p.owner.id)) || null,
      public: p.public === true,
      collaborative: p.collaborative === true,
      description: String(p.description || '')
        .replace(/<[^>]*>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#x27;|&#39;/g, "'")
        .trim(),
      url: (p.external_urls && p.external_urls.spotify) || null,
    };
  }

  static async getOwnPlaylists(userId, accessToken) {
    const result = [];
    let page = await this.getUserPlaylists(accessToken);
    // An error answer (rate limit, missing scope...) is not "no playlists":
    // callers would offer an empty list or re-create the playlist.
    if (page && page.error) {
      throw new Error(`Spotify playlists: ${page.error.status || ''} ${page.error.message || ''}`.trim());
    }
    while (page && page.items) {
      page.items
        .filter((p) => p && p.owner && p.owner.id === userId)
        .forEach((p) => result.push(this.playlistInfo(p)));
      page = page.next ? await this.getGenericFetch(page.next, accessToken) : null;
    }
    return result;
  }

  static async getGenericFetch(uri, accessToken) {
    const response = await fetch(uri, {
      Accepts: 'application/json',
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    return response.json();
  }

  static async doesMyPlaylistExists(playlistId, accessToken) {
    let playlists = await this.getUserPlaylists(accessToken);

    if (!playlists || !playlists.items) {
      return false;
    }

    let { next } = playlists;

    do {
      for (let i = 0; i < playlists.items.length; i += 1) {
        if (playlists.items[i].id === playlistId) {
          return true;
        }
      }

      if (next) {
        playlists = await this.getGenericFetch(next, accessToken);
        next = playlists.next;
      }
    } while (next);

    return false;
  }

  static async addPlaylistCover(playlistId, encodedImage, accessToken) {
    await fetch(`https://api.spotify.com/v1/playlists/${playlistId}/images`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'image/jpeg',
        Authorization: `Bearer ${accessToken}`,
      },
      body: fs.createReadStream(encodedImage),
    });
  }

  /** New releases from artists you like, filtered like any other candidate. */
  static async releaseRadarTracks(user, accessToken) {
    try {
      const ids = await radarTrackIds(user.taste, accessToken);
      if (!ids.length) return [];
      const tracks = await loadTracks(ids, accessToken);
      const { kept } = await filterTracks(user, tracks, accessToken);
      logger.info({ event: 'release_radar', found: ids.length, kept: kept.length }, 'Release radar');
      return kept;
    } catch (e) {
      logger.warn({ event: 'release_radar_failed', err: e.message }, 'Release radar failed');
      return [];
    }
  }

  /**
   * "More like this": fills the bonus playlist with songs around one track,
   * right away. Uses your filters, learning and thumbs, prefers songs you
   * haven't been suggested yet.
   */
  static async buildBonusPlaylist(user, userId, trackId, accessToken) {
    const seedTrack = (await loadTracks([trackId], accessToken))[0];
    if (!seedTrack) throw new Error('Song not found');
    const negativeSeeds = taste.pickRandom((user.taste && user.taste.skipped) || [], 5);
    const candidates = await getCandidates(
      user.playlistOptions,
      { tracks: [trackId], artists: [] },
      accessToken,
      { negativeSeeds, user }
    );
    const { kept } = await filterTracks(user, candidates, accessToken);
    const ratings = user.ratings || {};
    let pool = taste.rank(kept, user.taste).kept.filter(
      (t) => !(ratings[t.id] && ratings[t.id].r === -1)
    );
    const seen = history.seenBefore(user.userId, pool.map((t) => t.id));
    pool = [...pool.filter((t) => !seen.has(t.id)), ...pool.filter((t) => seen.has(t.id))];
    const chosen = [seedTrack, ...pool.filter((t) => t.id !== trackId)].slice(0, 30);

    user.bonus = { ...(user.bonus || {}) };
    let playlist = await this.getPlaylist(userId, user.bonus.playlistId, accessToken);
    if (!playlist) {
      playlist = await this.createNamedPlaylist(
        'Discover Daily Bonus',
        'Songs around one track you picked in Discoverify.',
        accessToken
      );
      user.bonus.playlistId = playlist.id;
    }
    await this.updatePlaylistTracks(playlist.id, chosen.map((t) => t.uri), accessToken);
    const artist = (seedTrack.artists || []).map((a) => a.name).join(', ');
    await fetch(`https://api.spotify.com/v1/playlists/${playlist.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ description: `Mehr wie: ${seedTrack.name} – ${artist}` }),
    }).catch(() => null);
    history.record(user.userId, 'bonus', chosen.slice(1));
    user.bonus.seed = { id: seedTrack.id, name: seedTrack.name, artist };
    user.bonus.builtAt = Date.now();
    user.bonus.count = chosen.length;
    await user.save();
    return user.bonus;
  }

  /**
   * Track ids of a playlist (first 300), for playlist-based seeds.
   * One cheap request asks for the playlist's snapshot_id; while it is
   * unchanged the ids from the last read are reused (saves up to 3 requests
   * per run for a seed playlist of 300 songs).
   */
  static async getPlaylistItemIds(playlistId, accessToken) {
    const snapshot = await this.getGenericFetch(
      `https://api.spotify.com/v1/playlists/${playlistId}?fields=snapshot_id`,
      accessToken
    ).catch(() => null);
    const snapshotId = snapshot && snapshot.snapshot_id;
    const hit = snapshotId && playlistIdCache.get(playlistId);
    if (hit && hit.snapshotId === snapshotId) return [...hit.ids];

    const ids = [];
    let page = await this.getGenericFetch(
      `https://api.spotify.com/v1/playlists/${playlistId}/items?limit=100`,
      accessToken
    );
    for (let i = 0; i < 3 && page && Array.isArray(page.items); i += 1) {
      page.items.forEach((x) => {
        const t = x && (x.item || x.track);
        if (t && t.id && (!t.type || t.type === 'track')) ids.push(t.id);
      });
      page = page.next ? await this.getGenericFetch(page.next, accessToken) : null;
    }
    if (snapshotId && ids.length) {
      if (playlistIdCache.size >= 50) playlistIdCache.delete(playlistIdCache.keys().next().value);
      playlistIdCache.set(playlistId, { snapshotId, ids: [...ids] });
    }
    return ids;
  }

  /**
   * Seeds for one profile: from your top tracks/artists (the seed slots in
   * Playlist options) or from a playlist you picked.
   */
  static async seedsFor(user, options, accessToken, target = user) {
    const src = target.seedSource || {};
    let seeds = null;
    let coherent = [];
    if (src.type === 'playlist' && src.playlistId) {
      try {
        const ids = await this.getPlaylistItemIds(src.playlistId, accessToken);
        if (ids.length) seeds = { tracks: taste.pickRandom(ids, 5), artists: [] };
      } catch (e) {
        logger.warn({ event: 'seed_playlist_failed', err: e.message }, 'Seed playlist unreadable');
      }
    }
    if (!seeds) {
      const allTop = await this.getAllTop(options, accessToken);
      // pool of top tracks, taken before getSeeds removes the picked ones
      const pool = [
        ...new Set(
          ['allTime', 'mediumTerm', 'shortTerm'].flatMap((r) => (allTop[r] && allTop[r].tracks) || [])
        ),
      ];
      seeds = this.getSeeds(options, allTop);
      coherent = (user.features || {}).coherentSeeds !== false ? await pickCluster(pool, 5) : [];
      if (coherent.length) seeds = { tracks: coherent, artists: [] };
    }
    // learned/extra seeds are capped (see diversity.mixSeeds) so liked songs
    // from earlier playlists can't crowd out the user's own seed slots
    const extra = [];
    const lb = user.listenbrainz || {};
    if (lb.useAsSeed && lb.username) {
      // recent top recordings from ListenBrainz stats (fails soft to [])
      extra.push(...(await listenbrainzSeedTracks(user, accessToken, 2)));
    }
    const features = user.features || {};
    const likedSeeds = (user.taste && user.taste.likedSeeds) || [];
    if (features.learning !== false && likedSeeds.length) {
      // Tracks you liked from earlier playlists steer the next one.
      extra.push(...taste.pickRandom(likedSeeds, 1));
    }
    // a matching set of seeds stays as it is; learned songs still count through the artist scores
    if (extra.length && !coherent.length) seeds.tracks = mixSeeds(seeds.tracks, extra, 5, 2);
    return seeds;
  }

  /** Artists you already know: your top artists of all three time ranges. */
  static async knownArtists(user, accessToken) {
    if (knownCache.has(user)) return knownCache.get(user);
    const known = new Set();
    for (const range of ['short_term', 'medium_term', 'long_term']) {
      try {
        const res = await this.getGenericFetch(
          `https://api.spotify.com/v1/me/top/artists?limit=50&time_range=${range}`,
          accessToken
        );
        ((res && res.items) || []).forEach((a) => a && known.add(a.id));
        const tr = await this.getGenericFetch(
          `https://api.spotify.com/v1/me/top/tracks?limit=50&time_range=${range}`,
          accessToken
        );
        ((tr && tr.items) || []).forEach((t) =>
          ((t && t.artists) || []).forEach((a) => known.add(a.id))
        );
      } catch (e) {
        // fewer known artists only weakens the discovery slider
      }
    }
    knownCache.set(user, known);
    return known;
  }

  /**
   * Discovery slider: 0-33 puts artists you know first, 34-66 leaves the
   * order alone, 67-100 keeps artists you know out (they only fill up when
   * fewer than 10 new-artist tracks are left).
   */
  static async applyDiscovery(user, pool, discovery, accessToken) {
    const d = typeof discovery === 'number' ? discovery : 50;
    if (d > 33 && d < 67) return { pool, dropped: [] };
    const known = await this.knownArtists(user, accessToken);
    const isKnown = (t) => (t.artists || []).some((a) => known.has(a.id));
    const knownTracks = pool.filter(isKnown);
    const newTracks = pool.filter((t) => !isKnown(t));
    if (d <= 33) return { pool: [...knownTracks, ...newTracks], dropped: [] };
    if (newTracks.length >= 10) {
      return {
        pool: newTracks,
        dropped: knownTracks.map((t) => ({ track: t, reason: 'artist you already know' })),
      };
    }
    return { pool: [...newTracks, ...knownTracks], dropped: [] };
  }

  static async updateProfile(user, userId, profile, accessToken, taken, cover) {
    const { target } = profile;
    const options = target.playlistOptions || user.playlistOptions;
    const seeds = await this.seedsFor(user, options, accessToken, target);

    let playlist = await this.getPlaylist(userId, target.playlistId, accessToken);
    if (
      !playlist ||
      !(await this.doesMyPlaylistExists(target.playlistId, accessToken))
    ) {
      playlist = await this.createPlaylist(target, profile.name, accessToken);
      logger.info(
        { event: 'playlist_created', userId, profile: profile.key },
        `Created playlist "${profile.name}"`
      );
    }

    const tracks = await this.getTracks(
      user,
      userId,
      this.getPlaylistTrackIds(playlist),
      seeds,
      accessToken,
      profile,
      taken
    );
    await this.updatePlaylistTracks(playlist.id, tracks, accessToken);
    if (cover) {
      await this.addPlaylistCover(playlist.id, cover, accessToken);
    }
    return {
      profile: profile.key,
      name: profile.name,
      playlistId: playlist.id,
      count: tracks.length,
    };
  }

  /** Reads the "Mehr davon" / "Nie wieder" playlists and learns from them. */
  static async syncFeedback(user, accessToken) {
    return feedbackPlaylists.sync(user, accessToken, this, UserController);
  }

  static async learnFromLastRun(user, accessToken) {
    if ((user.features || {}).learning === false) return null;
    const byId = new Map();
    profilesOf(user, PLAYLIST_NAME).forEach((p) =>
      (p.target.recentTracks || []).forEach((t) => t && byId.set(t.id, t))
    );
    try {
      return await taste.learn(
        user,
        [...byId.values()],
        accessToken,
        (ids, t) => this.getLiked(ids, t),
        (outcomes) => mixStats.settle(user.userId, outcomes)
      );
    } catch (e) {
      logger.warn({ event: 'taste_learn_failed', err: e.message }, 'Learning step failed');
      return null;
    }
  }

  /**
   * Updates every playlist of a user (main + extra ones), learns from the
   * last run, archives, and sends a notification when something goes wrong.
   * @returns {Promise<{ok: boolean, results: object[], problems: string[]}>}
   */
  static async updatePlaylist(user, playlistCover) {
    const start = Date.now();
    let userId = 'UNKNOWN';
    const problems = [];
    const results = [];

    try {
      userId = decryptUserId(user.userId);
      logger.info(
        { event: 'playlist_update_started', userId },
        `Starting playlist update for user: ${userId}`
      );

      const accessToken = await this.getNewAccessToken(user.refreshToken);
      if (!user.displayName) {
        try {
          const me = await this.getMe(accessToken);
          user.displayName = (me && (me.display_name || me.id)) || undefined;
        } catch (e) {
          // only cosmetic
        }
      }
      if ((user.features || {}).feedbackPlaylists === true) {
        try {
          await this.syncFeedback(user, accessToken);
        } catch (e) {
          if (e.deleteUser) throw e;
          logger.warn({ event: 'feedback_sync_failed', err: e.message }, 'Feedback playlists could not be read');
          problems.push(`Feedback playlists: ${e.message}`);
        }
      }
      await this.learnFromLastRun(user, accessToken);

      const taken = new Set();
      for (const profile of profilesOf(user, PLAYLIST_NAME)) {
        try {
          const r = await this.updateProfile(
            user,
            userId,
            profile,
            accessToken,
            taken,
            profile.key === MAIN_PROFILE ? playlistCover : null
          );
          results.push(r);
          if (r.count === 0) {
            problems.push(`„${profile.name}“: keine passenden Songs gefunden.`);
          }
        } catch (e) {
          if (e.deleteUser) throw e;
          logger.error(
            { event: 'profile_update_failed', userId, profile: profile.key, err: e.message },
            `Update of "${profile.name}" failed`
          );
          problems.push(`„${profile.name}“: ${e.message}`);
        }
      }

      if (archive.isDue(user)) {
        try {
          await archive.run(user, userId, accessToken, this);
        } catch (e) {
          problems.push(`Archiv: ${e.message}`);
        }
      }

      user.lastUpdated = new Date();
      await user.save();

      logger.info(
        {
          event: 'playlist_updated',
          userId,
          playlists: results.length,
          trackCount: results.reduce((n, r) => n + r.count, 0),
          durationMs: Date.now() - start,
        },
        `Playlists updated for user: ${userId}`
      );
    } catch (e) {
      const durationMs = Date.now() - start;
      if (e.deleteUser) {
        logger.warn(
          { event: 'playlist_update_failed', userId, reason: 'token_expired', durationMs },
          `Playlist update failed — token expired for user: ${userId}`
        );
        const url = process.env.PUBLIC_URL ? ` unter ${process.env.PUBLIC_URL}` : '';
        await alerts.raise(
          `login:${userId}`,
          'Discoverify: Spotify-Login abgelaufen',
          `${who(user, userId)}: Der Spotify-Zugang ist nicht mehr gültig. Bitte melde dich${url} neu an, sonst bleibt deine Playlist stehen.`
        );
        return { ok: false, results, problems: ['Spotify-Login abgelaufen'] };
      }

      logger.error(
        { event: 'playlist_update_failed', userId, reason: 'unknown', err: e.message, durationMs },
        `Playlist update failed for user: ${userId}`
      );
      problems.push(e.message);
    }

    if (problems.length) {
      // once per user, then again after 3 days if it keeps failing
      await alerts.raise(
        `update:${userId}`,
        'Discoverify: Problem beim Update',
        `${who(user, userId)}\n${problems.join('\n')}`
      );
    } else {
      alerts.clear(`update:${userId}`);
      alerts.clear(`login:${userId}`);
    }
    return { ok: problems.length === 0, results, problems };
  }

  static async updatePlaylists(users) {
    logger.info(
      { event: 'cron_batch_started', userCount: users.length },
      `Starting playlist batch for ${users.length} users`
    );

    const failures = [];
    let notOk = 0; // users whose update reported problems, retries included
    for (let i = 0; i < users.length; i += 1) {
      try {
        logger.info(
          { event: 'cron_batch_progress', current: i + 1, total: users.length },
          `Processing user ${i + 1}/${users.length}`
        );
        const r = await this.updatePlaylist(users[i], null);
        if (r && r.ok === false) notOk += 1;
      } catch (e) {
        logger.error(
          { event: 'cron_batch_user_error', err: e.message },
          'Unexpected error processing user in batch'
        );
        failures.push(users[i]);
        notOk += 1;
      }
    }

    if (failures.length > 0) {
      logger.info(
        {
          event: 'cron_batch_retrying_failures',
          failureCount: failures.length,
        },
        `Retrying ${failures.length} failed users`
      );
      for (let i = 0; i < failures.length; i += 1) {
        try {
          await this.updatePlaylist(failures[i], null);
        } catch (e) {
          logger.error(
            { event: 'cron_batch_retry_failed', err: e.message },
            'Retry also failed for user'
          );
        }
      }
    }

    logger.info(
      {
        event: 'cron_batch_complete',
        userCount: users.length,
        failureCount: failures.length,
      },
      `Playlist batch complete: ${users.length} users, ${failures.length} failures`
    );
    return { users: users.length, notOk };
  }

  static async updatePlaylistsNoUpdate() {
    const users = await UserController.getAllUsers();
    logger.info(
      {
        event: 'no_update_batch_started',
        userCount: users.length,
        timestamp: new Date().toISOString(),
      },
      `Running ${users.length} jobs`
    );
    // const playlistCover = 'images/playlistCover.jpeg';
    // await Promise.all(users.map(user => this.updatePlaylist(user, null)));

    for (let i = 0; i < users.length; i += 1) {
      try {
        const user = users[i];
        logger.info(
          { event: 'no_update_processing_user', userId: user.userId },
          `Processing no update for user: ${user.userId}`
        );

        const userId = decryptUserId(user.userId);

        const accessToken = await this.getNewAccessToken(user.refreshToken);

        const seeds = this.getAllTop(
          user.playlistOptions,
          accessToken
        ).then((allTop) => this.getSeeds(user.playlistOptions, allTop));

        const playlist = this.getPlaylist(userId, user.playlistId, accessToken);

        const doesMyPlaylistExist = this.doesMyPlaylistExists(
          user.playlistId,
          accessToken
        );

        if (!(await playlist) || !(await doesMyPlaylistExist)) {
          logger.info(
            {
              event: 'no_update_playlist_created',
              userId: user.userId,
              playlistId: user.playlistId,
            },
            'Had to create new playlist'
          );
        }

        const playlistId = (await playlist).id;
        const tracksAlreadyInPlaylist = this.getPlaylistTrackIds(
          await playlist
        );

        const tracks = await this.getTracks(
          user,
          userId,
          tracksAlreadyInPlaylist,
          await seeds,
          accessToken,
          null,
          new Set(),
          true
        );

        logger.info(
          {
            event: 'no_update_tracks_found',
            userId: user.userId,
            trackCount: tracks.length,
            playlistId,
          },
          `${tracks.length} tracks found`
        );
        logger.info(
          {
            event: 'no_update_playlist_info',
            userId: user.userId,
            playlistId,
            playlistExists: await doesMyPlaylistExist,
          },
          'Playlist info'
        );
      } catch (e) {
        logger.warn(
          { event: 'no_update_error', error: e.message, stack: e.stack },
          'Error during no update processing'
        );
      }
    }

    logger.info(
      {
        event: 'no_update_batch_complete',
        userCount: users.length,
        timestamp: new Date().toISOString(),
      },
      `${users.length} jobs complete`
    );
  }
}

module.exports = SpotifyHelper;
