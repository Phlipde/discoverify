const UserController = require('../controllers/userController');
const history = require('./historyStore');
const skipLog = require('./skipLog');
const { MAX_EXTRA } = require('./profiles');
const { MIN_SCORE, MAX_SCORE } = require('./taste');

const FORMAT = 'discoverify-export';
const VERSION = 1;

/** The part of a user record that an import can restore. No ids, tokens or learned data. */
function pickSettings(obj) {
  const lb = obj.listenbrainz || {};
  return {
    playlistOptions: obj.playlistOptions,
    filters: obj.filters,
    seedSource: obj.seedSource || { type: 'top', playlistId: null },
    discovery: typeof obj.discovery === 'number' ? obj.discovery : 50,
    features: obj.features,
    mail: {
      enabled: !!(obj.mail && obj.mail.enabled),
      address: (obj.mail && obj.mail.address) || '',
      day: obj.mail && Number.isInteger(obj.mail.day) ? obj.mail.day : 0,
    },
    // the token is a secret and stays out of every export
    listenbrainz: { username: lb.username || '', useAsSeed: !!lb.useAsSeed },
    extraPlaylists: (obj.extraPlaylists || []).map((e) => ({
      name: e.name,
      playlistOptions: e.playlistOptions,
      seedSource: e.seedSource || { type: 'top', playlistId: null },
      discovery: typeof e.discovery === 'number' ? e.discovery : 50,
    })),
  };
}

function allSkipped(userKey) {
  const out = [];
  for (let offset = 0; ; offset += 200) {
    const page = skipLog.list(userKey, { limit: 200, offset }).items;
    out.push(...page);
    if (page.length < 200) break;
  }
  return out;
}

/** Everything stored about one user, as a JSON-able object. */
function buildExport(user, displayId) {
  const obj = user.toObject();
  const {
    userId, refreshToken, listenbrainz, ...rest
  } = obj;
  return {
    format: FORMAT,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    spotifyUserId: displayId,
    note: 'Contains no Spotify login and no ListenBrainz token. Only "settings" is read by an import.',
    settings: pickSettings(obj),
    // everything else, for your own records; an import ignores it
    data: {
      ...rest,
      listenbrainz: { username: (listenbrainz && listenbrainz.username) || '' },
      trackHistory: history.recent(userId, 1e9),
      skippedTracks: allSkipped(userId),
    },
  };
}

function isObj(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}

const ID = /^[A-Za-z0-9]{10,30}$/;
const strList = (v, max) => (Array.isArray(v) ? v : []).filter((x) => typeof x === 'string' && ID.test(x)).slice(-max);

function restoreLearned(user, data, applied) {
  const d = isObj(data) ? data : {};
  const stats = { artists: 0, ratings: 0, history: 0 };
  if (isObj(d.taste)) {
    const scores = {};
    for (const [id, v] of Object.entries(isObj(d.taste.artistScores) ? d.taste.artistScores : {})) {
      const n = Number(v);
      if (ID.test(id) && Number.isFinite(n)) scores[id] = Math.max(MIN_SCORE, Math.min(MAX_SCORE, n));
    }
    const last = new Date(d.taste.lastLearnedAt).getTime();
    user.taste = {
      artistScores: scores,
      likedSeeds: strList(d.taste.likedSeeds, 100),
      skipped: strList(d.taste.skipped, 100),
      lastLearnedAt: Number.isFinite(last) ? new Date(last).toISOString() : null,
    };
    stats.artists = Object.keys(scores).length;
    applied.push('taste');
  }
  if (isObj(d.ratings)) {
    const ratings = {};
    for (const [id, v] of Object.entries(d.ratings)) {
      if (!ID.test(id) || !isObj(v) || ![1, -1].includes(Number(v.r))) continue;
      ratings[id] = {
        r: Number(v.r),
        at: Number.isFinite(Number(v.at)) ? Number(v.at) : Date.now(),
        name: String(v.name || '').slice(0, 300),
        artists: (Array.isArray(v.artists) ? v.artists : [])
          .filter((a) => a && typeof a.id === 'string')
          .slice(0, 10)
          .map((a) => ({ id: a.id, name: String(a.name || '').slice(0, 200) })),
      };
    }
    const kept = Object.entries(ratings).sort((a, b) => b[1].at - a[1].at).slice(0, 1000);
    user.ratings = Object.fromEntries(kept);
    stats.ratings = kept.length;
    applied.push('ratings');
  }
  if (Array.isArray(d.trackHistory)) {
    stats.history = history.restore(user.userId, d.trackHistory.slice(0, 100000));
    applied.push('history');
  }
  return stats;
}

/**
 * Applies the settings of an export file to a user. Everything goes through
 * the same sanitizers as the settings pages, so a bad file cannot store junk.
 * With `learned`, taste, ratings and suggestion history in doc.data are restored too
 * (taste and ratings replace the current ones, history rows are added).
 * @returns {Promise<{applied: string[], extraPlaylists: {updated: number, added: number, skipped: number}}>}
 */
async function applyImport(userId, doc, { learned = false } = {}) {
  if (!isObj(doc) || doc.format !== FORMAT) {
    throw new Error('This is not a Discoverify export file');
  }
  if (!Number.isInteger(doc.version) || doc.version > VERSION) {
    throw new Error('This file comes from a newer version of Discoverify');
  }
  const s = doc.settings;
  if (!isObj(s)) throw new Error('The file has no settings');

  const user = await UserController.getUser(userId);
  if (!user) throw new Error('Unknown user');
  const cur = user.toObject();
  const applied = [];

  if (isObj(s.playlistOptions)) {
    user.playlistOptions = UserController.sanitizePlaylistOptions(s.playlistOptions, cur.playlistOptions);
    applied.push('playlistOptions');
  }
  if (isObj(s.filters)) {
    user.filters = UserController.sanitizeFilters(s.filters, cur.filters || {});
    applied.push('filters');
  }
  if (isObj(s.seedSource)) {
    const src = s.seedSource;
    user.seedSource = src.type === 'playlist' && typeof src.playlistId === 'string' && src.playlistId
      ? { type: 'playlist', playlistId: src.playlistId }
      : { type: 'top', playlistId: null };
    applied.push('seedSource');
  }
  if (s.discovery !== undefined) {
    const d = Math.round(Number(s.discovery));
    if (!Number.isNaN(d)) {
      user.discovery = Math.max(0, Math.min(100, d));
      applied.push('discovery');
    }
  }
  if (isObj(s.features)) {
    user.features = UserController.sanitizeFeatures(s.features, cur.features);
    applied.push('features');
  }
  if (isObj(s.mail)) {
    const address = String(s.mail.address || '').trim();
    const okAddress = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(address);
    const day = Number(s.mail.day);
    user.mail = {
      enabled: !!s.mail.enabled && okAddress,
      address: okAddress ? address : '',
      day: Number.isInteger(day) && day >= 0 && day <= 6 ? day : 0,
      lastSentAt: (cur.mail && cur.mail.lastSentAt) || null,
    };
    applied.push('mail');
  }
  if (isObj(s.listenbrainz)) {
    const username = String(s.listenbrainz.username || '').trim().slice(0, 64);
    // keep the token already stored here; an export never carries one
    user.listenbrainz = {
      ...(cur.listenbrainz || { token: '' }),
      username,
      useAsSeed: !!username && !!s.listenbrainz.useAsSeed,
    };
    applied.push('listenbrainz');
  }

  // Extra playlists: matched by name. Existing ones get the new settings, new
  // ones are added (up to the limit). Nothing is deleted, Spotify playlists are kept.
  const extraStats = { updated: 0, added: 0, skipped: 0 };
  if (Array.isArray(s.extraPlaylists)) {
    const extras = [...(user.extraPlaylists || [])];
    for (const e of s.extraPlaylists.filter(isObj)) {
      const name = String(e.name || '').trim().slice(0, 80);
      if (!name) { extraStats.skipped += 1; continue; }
      const seedSource = isObj(e.seedSource) && e.seedSource.type === 'playlist'
        && typeof e.seedSource.playlistId === 'string' && e.seedSource.playlistId
        ? { type: 'playlist', playlistId: e.seedSource.playlistId }
        : { type: 'top', playlistId: null };
      const d = Math.round(Number(e.discovery));
      const discovery = Number.isNaN(d) ? 50 : Math.max(0, Math.min(100, d));
      const existing = extras.find((x) => x.name === name);
      if (existing) {
        existing.playlistOptions = UserController.sanitizePlaylistOptions(
          e.playlistOptions, existing.playlistOptions || cur.playlistOptions
        );
        existing.seedSource = seedSource;
        existing.discovery = discovery;
        extraStats.updated += 1;
      } else if (extras.length < MAX_EXTRA) {
        extras.push({
          id: require('crypto').randomBytes(6).toString('hex'),
          name,
          playlistId: null,
          playlistOptions: UserController.sanitizePlaylistOptions(e.playlistOptions, cur.playlistOptions),
          seedSource,
          discovery,
          recentTracks: [],
          recentlyBlocked: [],
          lastRun: null,
        });
        extraStats.added += 1;
      } else {
        extraStats.skipped += 1;
      }
    }
    user.extraPlaylists = extras;
    applied.push('extraPlaylists');
  }

  const learnedStats = learned ? restoreLearned(user, doc.data, applied) : null;

  await user.save();
  return { applied, learned: learnedStats, extraPlaylists: extraStats, state: UserController.filterState(user) };
}

module.exports = { buildExport, applyImport, FORMAT, VERSION };
