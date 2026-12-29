const UserModel = require('../models/userSchema');
const SpotifyHelper = require('../helpers/spotifyHelper');
const {
  encryptUserId,
  decryptUserId,
  getEncryptedUserIdCandidates,
} = require('../helpers/userIdCrypto');
const logger = require('../helpers/logger');

const crypto = require('crypto');
const history = require('../helpers/historyStore');
const skipLog = require('../helpers/skipLog');
const spotifyExport = require('../helpers/spotifyExport');
const mixStats = require('../helpers/mixStats');
const { emptyTaste, DROP_BELOW, applyRating } = require('../helpers/taste');
const { MAX_EXTRA, PRESETS } = require('../helpers/profiles');
const { LANGUAGES } = require('../helpers/language');
const { sanitizeCountry } = require('../helpers/country');
const { sanitizeRegions } = require('../helpers/regions');
const tasteFit = require('../helpers/tasteFit');
const rules = require('../helpers/rules');
const { configured: mailConfigured } = require('../helpers/mailer');
const secretBox = require('../helpers/secretBox');
const { clampShare } = require('../helpers/deepCuts');

class UserController {
  static async subscribeUser(userId, refreshToken, options, extra = {}) {
    let user = await UserController.getUser(userId);

    if (user) {
      user.refreshToken = refreshToken;
      if (extra.displayName) user.displayName = extra.displayName;
      await user.save();
    } else {
      user = await UserController.createUser(userId, refreshToken, options);
      if (extra.displayName) user.displayName = extra.displayName;
      // chosen during onboarding; empty = create a new "Discover Daily"
      if (extra.playlistId) user.playlistId = extra.playlistId;
      await user.save();
      await SpotifyHelper.updatePlaylist(user, null);
      logger.info(
        { event: 'user_subscribed', userId, playlistId: user.playlistId },
        'New user subscribed'
      );
    }

    const returnUser = user.toObject();
    returnUser.userId = userId;

    return returnUser;
  }

  static async getUser(userId) {
    return UserModel.findOne({
      userId: { $in: getEncryptedUserIdCandidates(userId) },
    });
  }

  static async getUserByRefreshToken(refreshToken) {
    return UserModel.findOne({ refreshToken });
  }

  static async getAllUsers() {
    return UserModel.find();
  }

  static async createUser(userId, refreshToken, playlistOptions) {
    return UserModel.create({
      userId: encryptUserId(userId),
      refreshToken,
      playlistOptions,
    });
  }

  static async deleteUser(userId) {
    logger.info({ event: 'user_unsubscribe', userId }, 'User unsubscribed');

    const existing = await UserController.getUser(userId);
    if (existing) {
      history.forget(existing.userId);
      skipLog.forget(existing.userId);
      spotifyExport.forget(existing.userId);
    }

    const deleteResponse = await UserModel.deleteOne({
      userId: { $in: getEncryptedUserIdCandidates(userId) },
    });

    if (deleteResponse.deletedCount > 0) {
      logger.info(
        { event: 'user_deleted_from_db', userId },
        'User record deleted'
      );
    }

    return deleteResponse;
  }

  static async setUserPlaylistId(userId, playListId) {
    const user = await this.getUser(userId);
    user.playListId = playListId;
    return user.save();
  }

  static async restorePlaylistOptions(userId) {
    const user = await this.getUser(userId);

    user.playlistOptions = {
      seeds: ['ST', 'ST', 'MT', 'MT', 'MT'],
      acousticness: [10, 90],
      danceability: [10, 90],
      energy: [10, 90],
      instrumentalness: [10, 90],
      popularity: [50, 100],
      valence: [10, 90],
    };

    return user.save();
  }

  static filterState(user) {
    const obj = user.toObject();
    const t = obj.taste || {};
    const scores = Object.values(t.artistScores || {});
    return {
      filters: rules.normalize(obj.filters),
      flaggedArtists: obj.flaggedArtists || [],
      recentTracks: obj.recentTracks || [],
      recentlyBlocked: obj.recentlyBlocked || [],
      lastRun: obj.lastRun || null,
      playlistId: obj.playlistId || null,
      playlistOptions: obj.playlistOptions,
      seedSource: obj.seedSource || { type: 'top', playlistId: null },
      discovery: typeof obj.discovery === 'number' ? obj.discovery : 50,
      features: {
        ...obj.features,
        geminiCurator: UserController.sanitizeCurator(obj.features && obj.features.geminiCurator),
      },
      feedback: require('../helpers/feedbackPlaylists').publicState(obj.feedback),
      historySync: (() => {
        try { return { ...spotifyExport.pollState(obj.userId), plays: spotifyExport.stats(obj.userId).plays }; } catch (e) { return null; }
      })(),
      taste: {
        lastLearnedAt: t.lastLearnedAt || null,
        likedArtists: scores.filter((v) => v > 0).length,
        avoidedArtists: scores.filter((v) => v <= DROP_BELOW).length,
        likedSeeds: (t.likedSeeds || []).length,
        skipped: (t.skipped || []).length,
      },
      archive: obj.archive,
      mail: {
        enabled: !!(obj.mail && obj.mail.enabled),
        address: (obj.mail && obj.mail.address) || '',
        day: obj.mail && Number.isInteger(obj.mail.day) ? obj.mail.day : 0,
        lastSentAt: (obj.mail && obj.mail.lastSentAt) || null,
        smtpConfigured: mailConfigured(),
      },
      listenbrainz: UserController.publicListenbrainz(obj.listenbrainz),
      bonus: obj.bonus || null,
      moods: obj.moods || {},
      ratings: Object.fromEntries(
        Object.entries(obj.ratings || {}).map(([id, v]) => [id, v.r])
      ),
      historyCount: history.count(obj.userId),
      mixStats: mixStats.stats(obj.userId),
      extraPlaylists: (obj.extraPlaylists || []).map((e) => ({
        id: e.id,
        name: e.name,
        playlistId: e.playlistId || null,
        playlistOptions: e.playlistOptions,
        seedSource: e.seedSource || { type: 'top', playlistId: null },
        discovery: typeof e.discovery === 'number' ? e.discovery : 50,
        recentTracks: e.recentTracks || [],
        lastRun: e.lastRun || null,
      })),
      maxExtraPlaylists: MAX_EXTRA,
      presets: Object.keys(PRESETS),
    };
  }

  static sanitizeCurator(c) {
    const n = Math.round(Number(c && c.count));
    return {
      enabled: !!(c && c.enabled),
      count: Number.isFinite(n) ? Math.max(10, Math.min(50, n)) : 30,
    };
  }

  static sanitizeFeatures(input, current) {
    const f = { ...(current || {}), ...(input || {}) };
    return {
      noRepeat: f.noRepeat !== false,
      learning: f.learning !== false,
      releaseRadar: f.releaseRadar !== false,
      moods: f.moods === true,
      archive: ['daily', 'weekly', 'off'].includes(f.archive) ? f.archive : 'daily',
      deepCuts: {
        enabled: !!(f.deepCuts && f.deepCuts.enabled),
        share: clampShare(f.deepCuts && f.deepCuts.share),
      },
      geminiCurator: UserController.sanitizeCurator(f.geminiCurator),
      aiEditor: require('../helpers/aiEditor').sanitize(f.aiEditor),
      dailyMix: require('../helpers/dailyMix').sanitize(f.dailyMix),
      feedbackPlaylists: f.feedbackPlaylists === true,
      historySync: f.historySync !== false,
    };
  }

  static async updateFeatures(userId, features) {
    const user = await this.getUser(userId);
    user.features = UserController.sanitizeFeatures(features, user.features);
    await user.save();
    return UserController.filterState(user);
  }

  static async resetTaste(userId) {
    const user = await this.getUser(userId);
    user.taste = emptyTaste();
    await user.save();
    return UserController.filterState(user);
  }

  static sanitizeRange(v, fallback) {
    if (!Array.isArray(v) || v.length !== 2) return fallback;
    const a = Math.max(0, Math.min(100, Math.round(Number(v[0]))));
    const b = Math.max(0, Math.min(100, Math.round(Number(v[1]))));
    if (Number.isNaN(a) || Number.isNaN(b)) return fallback;
    return [Math.min(a, b), Math.max(a, b)];
  }

  static sanitizePlaylistOptions(input, base) {
    const out = { ...base };
    const seeds = input && Array.isArray(input.seeds) ? input.seeds : base.seeds;
    out.seeds = seeds
      .filter((x) => ['AT', 'MT', 'ST', 'AA', 'MA', 'SA'].includes(x))
      .slice(0, 5);
    if (!out.seeds.length) out.seeds = [...base.seeds];
    for (const k of [
      'acousticness',
      'danceability',
      'energy',
      'instrumentalness',
      'popularity',
      'valence',
    ]) {
      out[k] = UserController.sanitizeRange(input && input[k], base[k]);
    }
    return out;
  }

  static async addExtraPlaylist(userId, name, preset) {
    const user = await this.getUser(userId);
    const extras = user.extraPlaylists || [];
    if (extras.length >= MAX_EXTRA) {
      throw new Error(`At most ${MAX_EXTRA} extra playlists`);
    }
    const base = user.toObject().playlistOptions;
    const options = UserController.sanitizePlaylistOptions(
      { ...base, ...(PRESETS[preset] || {}) },
      base
    );
    extras.push({
      id: crypto.randomBytes(6).toString('hex'),
      name: String(name || 'Discover Daily 2').trim().slice(0, 80) || 'Discover Daily 2',
      playlistId: null,
      playlistOptions: options,
      recentTracks: [],
      recentlyBlocked: [],
      lastRun: null,
    });
    user.extraPlaylists = extras;
    await user.save();
    return UserController.filterState(user);
  }

  static async updateExtraPlaylist(userId, id, changes) {
    const user = await this.getUser(userId);
    const entry = (user.extraPlaylists || []).find((e) => e.id === id);
    if (!entry) throw new Error('Unknown playlist profile');
    if (changes.name !== undefined) {
      entry.name = String(changes.name).trim().slice(0, 80) || entry.name;
    }
    if (changes.playlistOptions) {
      entry.playlistOptions = UserController.sanitizePlaylistOptions(
        changes.playlistOptions,
        entry.playlistOptions || user.toObject().playlistOptions
      );
    }
    await user.save();
    return UserController.filterState(user);
  }

  static async removeExtraPlaylist(userId, id) {
    const user = await this.getUser(userId);
    user.extraPlaylists = (user.extraPlaylists || []).filter((e) => e.id !== id);
    await user.save();
    return UserController.filterState(user);
  }

  /**
   * Applies a thumb to the user object (no save): taste score, ratings list.
   * Shared by the app's thumbs and the Spotify feedback playlists.
   */
  static applyRatingTo(user, track, rating) {
    const r = [1, -1].includes(Number(rating)) ? Number(rating) : 0;
    const ratings = { ...(user.ratings || {}) };
    const prev = ratings[track.id] ? ratings[track.id].r : 0;
    const artists = (track.artists || [])
      .filter((a) => a && typeof a.id === 'string')
      .map((a) => ({ id: a.id, name: String(a.name || '') }));
    user.taste = applyRating(user.taste, { id: track.id, artists }, r, prev);
    if (r === 0) delete ratings[track.id];
    else ratings[track.id] = { r, at: Date.now(), name: String(track.name || ''), artists };
    // keep the newest 1000
    const entries = Object.entries(ratings).sort((a, b) => b[1].at - a[1].at).slice(0, 1000);
    user.ratings = Object.fromEntries(entries);
    // a thumb is the strongest verdict on a daily-mix source
    if (r !== 0) {
      try {
        mixStats.settle(user.userId, new Map([[track.id, r === 1]]), { override: true });
      } catch (e) {
        logger.warn({ event: 'mixstats_failed', err: e.message }, 'Could not record the verdict for the mix statistics');
      }
    }
  }

  /** Thumbs up (1), down (-1) or removed (0) for a track. */
  static async rateTrack(userId, track, rating) {
    const user = await this.getUser(userId);
    UserController.applyRatingTo(user, track, rating);
    await user.save();
    return UserController.filterState(user);
  }

  /** Seed source and discovery slider for the main or an extra playlist. */
  static async updateSourcing(userId, profileId, input) {
    const user = await this.getUser(userId);
    const target =
      !profileId || profileId === 'main'
        ? user
        : (user.extraPlaylists || []).find((e) => e.id === profileId);
    if (!target) throw new Error('Unknown playlist profile');
    if (input.seedSource) {
      const src = input.seedSource;
      target.seedSource =
        src.type === 'playlist' && typeof src.playlistId === 'string' && src.playlistId
          ? { type: 'playlist', playlistId: src.playlistId }
          : { type: 'top', playlistId: null };
    }
    if (input.discovery !== undefined) {
      const d = Math.round(Number(input.discovery));
      target.discovery = Number.isNaN(d) ? 50 : Math.max(0, Math.min(100, d));
    }
    await user.save();
    return UserController.filterState(user);
  }

  /** Overview for the admin menu. */
  static adminUserSummary(user) {
    const obj = user.toObject();
    let spotifyId = null;
    try {
      spotifyId = decryptUserId(obj.userId);
    } catch (e) {
      spotifyId = null;
    }
    return {
      spotifyId,
      displayName: obj.displayName || null,
      lastUpdated: obj.lastUpdated || null,
      playlistId: obj.playlistId || null,
      extraPlaylists: (obj.extraPlaylists || []).length,
      lastRun: obj.lastRun || null,
      historyCount: history.count(obj.userId),
    };
  }

  /** Which profile already writes to playlistId (to avoid two writers). */
  static playlistOwner(user, playlistId) {
    if (!playlistId) return null;
    if (user.playlistId === playlistId) return 'main';
    if (user.archive && user.archive.playlistId === playlistId) return 'archive';
    const e = (user.extraPlaylists || []).find((x) => x.playlistId === playlistId);
    return e ? e.id : null;
  }

  static sanitizeLanguage(input, current) {
    const l = { enabled: false, allowed: [], unknown: 'keep', useLyrics: true, useMusicBrainz: true, maxLookups: 40, ...current, ...input };
    const codes = (list) => [...new Set((list || []).map((x) => String(x).toLowerCase()).filter((x) => LANGUAGES[x]))];
    const blocked = codes(l.blocked);
    const allowed = codes(l.allowed).filter((c) => !blocked.includes(c));
    return {
      enabled: !!l.enabled,
      // "always keep" languages; with `exclusive` they also mean "only these"
      allowed,
      blocked,
      exclusive: l.exclusive === undefined ? allowed.length > 0 : !!l.exclusive,
      unknown: l.unknown === 'drop' ? 'drop' : 'keep',
      useLyrics: l.useLyrics !== false,
      useMusicBrainz: l.useMusicBrainz !== false,
      maxLookups: Math.min(200, Math.max(5, Number(l.maxLookups) || 40)),
    };
  }

  static sanitizeFilters(input, current) {
    const cur = rules.normalize(current);
    const inp = input || {};
    const ai = { ...(cur.ai || {}), ...(inp.ai || {}) };
    const merged = { ...cur, ...inp };
    // old clients may still send the taste filter's "also fine" lists: they
    // are folded into the always-lists, and a name is never both blocked and allowed
    const norm = rules.normalize({
      ...merged,
      allow: { ...cur.allow, ...(inp.allow || {}) },
      tasteFit: { ...cur.tasteFit, ...(inp.tasteFit || {}) },
    });
    return {
      blockedArtists: (merged.blockedArtists || [])
        .filter((a) => a && typeof a.id === 'string')
        .map((a) => ({ id: a.id, name: String(a.name || a.id) })),
      blockedGenres: rules.lowerWords(merged.blockedGenres, 200),
      allow: norm.allow,
      blockAudiobookPatterns: merged.blockAudiobookPatterns !== false,
      maxDurationMinutes: Math.max(0, Number(merged.maxDurationMinutes) || 0),
      country: sanitizeCountry(inp.country || {}, cur.country || {}),
      tasteFit: tasteFit.sanitize(norm.tasteFit),
      regions: sanitizeRegions(inp.regions || {}, cur.regions || {}),
      language: UserController.sanitizeLanguage(inp.language || {}, cur.language || {}),
      ai: {
        heuristics: !!ai.heuristics,
        heuristicAction: ai.heuristicAction === 'block' ? 'block' : 'flag',
        heuristicReleaseThreshold: Math.max(
          1,
          Number(ai.heuristicReleaseThreshold) || 12
        ),
      },
    };
  }

  /** Never includes the token itself. */
  static publicListenbrainz(lb) {
    const c = lb || {};
    return {
      username: c.username || '',
      hasToken: !!c.token,
      useAsSeed: !!c.useAsSeed,
    };
  }

  /** @param {{username?, token?, useAsSeed?}} input  token: undefined keeps, '' clears */
  static async updateListenbrainz(userId, input = {}) {
    const user = await this.getUser(userId);
    const cur = { username: '', token: '', useAsSeed: false, ...(user.toObject().listenbrainz || {}) };
    if (input.username !== undefined) cur.username = String(input.username).trim().slice(0, 64);
    if (input.token !== undefined) cur.token = secretBox.seal(String(input.token).trim().slice(0, 128));
    if (input.useAsSeed !== undefined) cur.useAsSeed = !!input.useAsSeed;
    if (!cur.username) cur.useAsSeed = false;
    user.listenbrainz = cur;
    await user.save();
    return UserController.filterState(user);
  }

  static async updateFilters(userId, filters) {
    const user = await this.getUser(userId);
    user.filters = UserController.sanitizeFilters(
      filters,
      user.toObject().filters || {}
    );
    await user.save();
    return UserController.filterState(user);
  }

  static async blockArtist(userId, artist) {
    const user = await this.getUser(userId);
    const current = user.toObject().filters || {};
    const blocked = current.blockedArtists || [];
    if (!blocked.some((a) => a.id === artist.id)) {
      blocked.push({ id: artist.id, name: artist.name });
    }
    user.filters = UserController.sanitizeFilters(
      { blockedArtists: blocked },
      current
    );
    user.flaggedArtists = (user.flaggedArtists || []).filter(
      (a) => a.id !== artist.id
    );
    await user.save();
    return UserController.filterState(user);
  }

  /** One artist: 'never' (blocked), 'always' (kept despite softer rules) or 'none'. */
  static async setArtistRule(userId, artist, action) {
    const user = await this.getUser(userId);
    const current = rules.normalize(user.toObject().filters || {});
    const without = (list) => (list || []).filter((a) => a.id !== artist.id);
    const entry = { id: artist.id, name: String(artist.name || artist.id) };
    const blockedArtists = without(current.blockedArtists);
    const allowed = without(current.allow.artists);
    if (action === 'never') blockedArtists.push(entry);
    if (action === 'always') allowed.push(entry);
    user.filters = UserController.sanitizeFilters(
      { blockedArtists, allow: { ...current.allow, artists: allowed } },
      current
    );
    if (action !== 'none') {
      user.flaggedArtists = (user.flaggedArtists || []).filter((a) => a.id !== artist.id);
    }
    await user.save();
    return UserController.filterState(user);
  }

  static async unblockArtist(userId, artistId) {
    const user = await this.getUser(userId);
    const current = user.toObject().filters || {};
    user.filters = UserController.sanitizeFilters(
      {
        blockedArtists: (current.blockedArtists || []).filter(
          (a) => a.id !== artistId
        ),
      },
      current
    );
    await user.save();
    return UserController.filterState(user);
  }

  static async dismissFlag(userId, artistId) {
    const user = await this.getUser(userId);
    user.flaggedArtists = (user.flaggedArtists || []).filter(
      (a) => a.id !== artistId
    );
    await user.save();
    return UserController.filterState(user);
  }

  static async updateMail(userId, input) {
    const user = await this.getUser(userId);
    const cur = user.toObject().mail || {};
    const address = String((input && input.address) ?? cur.address ?? '').trim();
    if (address && !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(address)) {
      throw new Error('Ungültige E-Mail-Adresse');
    }
    const day = Number(input && input.day);
    user.mail = {
      enabled: !!(input && 'enabled' in input ? input.enabled : cur.enabled) && !!address,
      address,
      day: Number.isInteger(day) && day >= 0 && day <= 6 ? day : (cur.day || 0),
      lastSentAt: cur.lastSentAt || null,
    };
    await user.save();
    return UserController.filterState(user);
  }

  static async updatePlaylistOptions(userId, options) {
    const user = await this.getUser(userId);
    user.playlistOptions = options;
    return user.save();
  }
}

module.exports = UserController;
