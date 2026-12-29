const bodyparser = require('body-parser');
const express = require('express');

const UserController = require('../controllers/userController');
const SpotifyHelper = require('../helpers/spotifyHelper');
const { decryptUserId } = require('../helpers/userIdCrypto');
const logger = require('../helpers/logger');
const { notify, channels } = require('../helpers/notifier');
const { buildStats } = require('../helpers/stats');
const { preview } = require('../helpers/preview');
const moods = require('../helpers/moods');
const weeklyMail = require('../helpers/weeklyMail');
const { verifyRatingToken } = require('../helpers/ratingToken');
const historyStore = require('../helpers/historyStore');
const { testListenbrainz, lbConfig } = require('../helpers/similarSources');
const jobs = require('../helpers/jobs');
const gemini = require('../helpers/gemini');
const limiter = require('../helpers/spotifyLimiter');
const usage = require('../helpers/usage');
const debugChecks = require('../helpers/debug');
const debugRequests = require('../helpers/debugRequests');
const settings = require('../helpers/settings');
const skipLog = require('../helpers/skipLog');
const { songInfo } = require('../helpers/songInfo');
const userExport = require('../helpers/userExport');
const spotifyExport = require('../helpers/spotifyExport');
const ArtistCache = require('../models/artistCacheSchema');
const { summarizeCache } = require('../helpers/artistGenres');
const tasteFit = require('../helpers/tasteFit');

const router = express.Router();

// Tag every Spotify call with the feature that caused it (shown in /admin).
const FEATURE_BY_PATH = [
  [/^\/preview/, 'preview'],
  [/^\/mood/, 'mood'],
  [/^\/updateNow/, 'manualUpdate'],
  [/^\/admin\/update/, 'adminUpdate'],
  [/^\/songInfo/, 'songInfo'],
  [/^\/explainTracks/, 'explain'],
  [/^\/stats/, 'stats'],
  [/^\/admin\/debug/, 'debug'],
];
router.use((req, res, next) => {
  const hit = FEATURE_BY_PATH.find(([re]) => re.test(req.path));
  return limiter.withFeature(hit ? hit[1] : 'pageLoad', next);
});
const app = express();

app.use(bodyparser.json());
app.use(bodyparser.urlencoded({ extended: true }));

const CLIENT_SECRET = process.env.SPOTIFY_API_CLIENT_SECRET;
// Checking a token costs a Spotify /me call. A running preview is polled every
// 2s while the server is already busy against Spotify's rate limit, so a failed
// /me made the status endpoint answer 403. Remember good tokens for a while.
// Spotify tokens live an hour; a longer cache means far fewer /me calls.
const VALID_TTL_MS = 50 * 60 * 1000;
const validTokens = new Map(); // `${userId}:${token}` -> expiry

// Why the last validate() call failed, per user, so the UI can show the real
// reason (e.g. Spotify answering 403 / rate limit) instead of "no account".
const lastAuthFailure = new Map();

function authFailure(userId) {
  return lastAuthFailure.get(userId) || 'Spotify did not confirm the login';
}

async function validate(userId, accessToken) {
  if (!userId || !accessToken) return false;
  const key = `${userId}:${accessToken}`;
  const until = validTokens.get(key);
  if (until && until > Date.now()) return true;
  try {
    const user = await SpotifyHelper.getMe(accessToken);
    const ok = !!user && user.id === userId;
    if (ok) {
      if (validTokens.size > 500) validTokens.clear();
      validTokens.set(key, Date.now() + VALID_TTL_MS);
      lastAuthFailure.delete(userId);
    } else {
      const lim = limiter.status();
      const reason = lim.limited
        ? `Spotify is rate-limiting this app (429). Try again in about ${limiter.humanWait(lim.retryAfterSec)}.`
        : user && user.error
          ? `Spotify /me: ${user.error.status || ''} ${user.error.message || user.error}`.trim()
          : 'Spotify /me returned a different user';
      lastAuthFailure.set(userId, reason);
      logger.warn({ event: 'auth_validate_failed', userId, reason }, 'Token check failed');
    }
    return ok;
  } catch (e) {
    const lim = limiter.status();
    lastAuthFailure.set(
      userId,
      lim.limited
        ? `Spotify is rate-limiting this app (429). Try again in about ${limiter.humanWait(lim.retryAfterSec)}.`
        : `Spotify /me failed: ${e.message}`
    );
    logger.warn({ event: 'auth_validate_failed', userId, err: e.message }, 'Token check failed');
    return false;
  }
}

// Optional: comma-separated Spotify user ids that may sign up. Empty = anyone
// who can log in to your Spotify app.
function isAllowedUser(userId) {
  const allowed = settings.get('ALLOWED_SPOTIFY_USERS')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  return allowed.length === 0 || allowed.includes(userId);
}

// The Spotify user id in ADMIN_USERID gets the admin menu (manual updates,
// user management). Everyone else can sign up unless ALLOWED_SPOTIFY_USERS
// restricts it.
function isAdminId(userId) {
  const admin = (process.env.ADMIN_USERID || '').trim();
  return !!admin && userId === admin;
}

async function isAdmin(userId, refreshToken) {
  if (!isAdminId(userId)) return false;

  const accessToken = await SpotifyHelper.getNewAccessToken(refreshToken);
  return validate(userId, accessToken);
}

router.get('/', function (req, res) {
  return res.send('You hit playlist gen');
});

router.post('/migration', async function (req, res) {
  const { userId, refreshToken } = req.body;
  if (!(await isAdmin(userId, refreshToken))) {
    return res.status(403).send('Invalid credentials');
  }

  const users = await UserController.getAllUsers();

  logger.info(
    { event: 'migration_start', userCount: users.length },
    `Running ${users.length} migrations`
  );
  for (let i = 0; i < users.length; i += 1) {
    logger.info(
      { event: 'migration_user', index: i + 1, userId: users[i].userId },
      `${i + 1}. Running migration for user: ${users[i].userId}`
    );

    // Place migration here

    // Migration #1
    // users[i].userId = CryptoJS.AES.encrypt(
    //   users[i].userId,
    //   CryptoJS.enc.Base64.parse(CLIENT_SECRET),
    //   { mode: CryptoJS.mode.ECB }
    // ).toString();

    await users[i].save();
  }

  return res.send('Migration complete');
});

router.post('/force', async function (req, res) {
  const { clientSecret } = req.body;
  if (!CLIENT_SECRET || clientSecret !== CLIENT_SECRET) {
    return res.status(403).send('Invalid credentials');
  }

  const users = await UserController.getAllUsers();
  SpotifyHelper.updatePlaylists(users);
  return res.send('Playlist Generation has been started');
});

router.post('/forceNoUpdate', async function (req, res) {
  const { userId, refreshToken, count } = req.body;
  if (!(await isAdmin(userId, refreshToken))) {
    return res.status(403).send('Invalid credentials');
  }

  const users = await UserController.getAllUsers();

  for (let i = 0; i < count; i += 1) {
    await SpotifyHelper.updatePlaylistsNoUpdate(users);
  }

  return res.send('Playlist Generation has been started');
});

router.post('/forceSingle', async function (req, res) {
  const { userId, refreshToken, target } = req.body;
  if (!(await isAdmin(userId, refreshToken))) {
    return res.status(403).send('Invalid credentials');
  }

  const user = await UserController.getUser(target);

  if (!user) {
    return res.status(403).send('User does not exist');
  }

  await SpotifyHelper.updatePlaylist(user, null);

  return res.send(`Playlist updated for user: ${target}`);
});

router.post('/forceUnsubscribeUser', async function (req, res) {
  const { userId, refreshToken, target } = req.body;
  if (!(await isAdmin(userId, refreshToken))) {
    return res.status(403).send('Invalid credentials');
  }

  const user = await UserController.getUser(target);

  if (!user) {
    return res.status(403).send('User does not exist');
  }

  const deleteStatus = await UserController.deleteUser(target);
  return res.send(deleteStatus);
});

router.post('/count', async function (req, res) {
  const { userId, refreshToken } = req.body;
  if (!(await isAdmin(userId, refreshToken))) {
    return res.status(403).send('Invalid credentials');
  }

  const users = await UserController.getAllUsers();
  return res.send(`Total users: ${users.length}`);
});

router.post('/cleanCorrupted', async function (req, res) {
  const { userId, refreshToken } = req.body;
  if (!(await isAdmin(userId, refreshToken))) {
    return res.status(403).send('Invalid credentials');
  }

  const users = await UserController.getAllUsers();
  const now = new Date();
  let deletedCount = 0;

  for (let i = 0; i < users.length; i += 1) {
    const user = users[i];

    const userIdToDelete = decryptUserId(user.userId);

    if ((now - user.lastUpdated) / 36e5 >= 48) {
      try {
        await SpotifyHelper.getNewAccessToken(user.refreshToken);
      } catch (e) {
        if (e.deleteUser) {
          logger.info(
            { event: 'user_deleted_corrupted', userId: userIdToDelete },
            `Deleting corrupted user: ${userIdToDelete}`
          );
          await UserController.deleteUser(userIdToDelete);
          deletedCount += 1;
        }
      }
    }
  }

  return res.send(`Total users deleted: ${deletedCount}`);
});

// Only the user themselves may read their record (it contains the refresh
// token), so this needs a Spotify access token for that user.
router.post('/getUser', async function (req, res) {
  const { userId, accessToken } = req.body;
  if (!(await validate(userId, accessToken))) {
    return res.status(403).send({ success: false, reason: authFailure(userId), error: authFailure(userId), retryAfterSec: limiter.status().retryAfterSec });
  }
  const user = await UserController.getUser(userId);
  if (user && user.userId) {
    return res.status(200).send({
      user: {
        userId,
        playlistId: user.playlistId,
        lastUpdated: user.lastUpdated,
        refreshToken: user.refreshToken,
        playlistOptions: user.playlistOptions,
      },
      now: new Date(),
      isAdmin: isAdminId(userId),
    });
  }

  return res.status(200).send({ success: false });
});

router.get('/now', async function (req, res) {
  return res.status(200).send({ now: new Date() });
});

router.post('/subscribe', async function (req, res) {
  const { userId, refreshToken, options, playlistId } = req.body;

  // The refresh token must belong to the user being signed up.
  let tokenOwner = null;
  let me = null;
  let accessToken = null;
  try {
    accessToken = await SpotifyHelper.getNewAccessToken(refreshToken);
    me = await SpotifyHelper.getMe(accessToken);
    tokenOwner = me.id;
  } catch (e) {
    tokenOwner = null;
  }
  if (!userId || tokenOwner !== userId) {
    return res.status(403).send({ success: false });
  }
  if (!isAllowedUser(userId)) {
    logger.warn(
      { event: 'user_subscribe_not_allowed', userId },
      'Sign-up refused: not in ALLOWED_SPOTIFY_USERS'
    );
    return res.status(403).send({ success: false, notAllowed: true });
  }

  logger.info(
    { event: 'user_subscribe_request', userId },
    `Subscribe request for user: ${userId}`
  );

  let chosenPlaylist = null;
  if (playlistId) {
    const playlist = await SpotifyHelper.getPlaylist(
      userId,
      String(playlistId),
      accessToken
    );
    if (!playlist) {
      return res.status(400).send({ success: false, badPlaylist: true });
    }
    chosenPlaylist = playlist.id;
  }

  const returnUser = await UserController.subscribeUser(
    userId,
    refreshToken,
    options,
    { playlistId: chosenPlaylist, displayName: me && me.display_name }
  );

  return res.send({ user: returnUser, now: new Date() });
});

router.post('/unsubscribe', async function (req, res) {
  const { userId, accessToken } = req.body;
  if (!(await validate(userId, accessToken))) {
    return res.send({ success: false });
  }
  logger.info(
    { event: 'user_unsubscribe_request', userId },
    `Unsubscribe request for user: ${userId}`
  );

  try {
    await UserController.deleteUser(userId);
    return res.send({ success: true });
  } catch (err) {
    logger.error(
      { event: 'user_unsubscribe_route_error', userId, err },
      `Failed to unsubscribe user ${userId}`
    );
    return res.status(500).send({ success: false });
  }
});

router.post('/restorePlaylistOptions', async function (req, res) {
  const { userId, accessToken } = req.body;
  if (!(await validate(userId, accessToken))) {
    return res.send({ success: false });
  }

  logger.info(
    { event: 'restore_playlist_options', userId },
    `Restoring playlist options for user: ${userId}`
  );

  const user = await UserController.restorePlaylistOptions(userId);

  const returnUser = user.toObject();
  returnUser.userId = userId;

  return res.send({ user: returnUser });
});

router.post('/updatePlaylistOptions', async function (req, res) {
  const { userId, accessToken, options } = req.body;
  if (!(await validate(userId, accessToken))) {
    return res.send({ success: false });
  }

  logger.info(
    { event: 'update_playlist_options', userId },
    `Updating playlist options for user: ${userId}`
  );

  const user = await UserController.updatePlaylistOptions(userId, options);

  const returnUser = user.toObject();
  returnUser.userId = userId;

  return res.send({ user: returnUser });
});

// ---- Filters (blocklist + AI filter) ----

function filterRoute(handler) {
  return async function (req, res) {
    const { userId, accessToken } = req.body;
    try {
      if (!(await validate(userId, accessToken))) {
        return res.status(403).send({ success: false, reason: authFailure(userId), error: authFailure(userId), retryAfterSec: limiter.status().retryAfterSec });
      }
      if (!(await UserController.getUser(userId))) {
        return res.status(404).send({ success: false });
      }
      const state = await handler(userId, req.body);
      return res.send({ success: true, ...state });
    } catch (err) {
      logger.error(
        { event: 'filter_route_error', userId, err: err.message },
        'Filter route failed'
      );
      return res.status(err.limitReached ? 429 : 500).send({ success: false, error: err.message });
    }
  };
}

router.post(
  '/filters',
  filterRoute(async (userId) => {
    const u = await UserController.getUser(userId);
    return {
      ...UserController.filterState(u),
      isAdmin: isAdminId(userId),
      geminiConfigured: gemini.configured(),
      genreStatus: summarizeCache(await ArtistCache.find({})),
      tasteProfile: await tasteFit.loadSummary(u.userId),
    };
  })
);

router.post(
  '/artistRule',
  filterRoute((userId, body) => {
    const artist = body.artist || {};
    if (typeof artist.id !== 'string' || !artist.id) throw new Error('artist.id is required');
    if (!['never', 'always', 'none'].includes(body.action)) throw new Error('action must be never, always or none');
    return UserController.setArtistRule(userId, artist, body.action);
  })
);

router.post(
  '/updateFilters',
  filterRoute((userId, body) =>
    UserController.updateFilters(userId, body.filters)
  )
);

router.post(
  '/explainTracks',
  filterRoute(async (userId, body) => {
    const user = await UserController.getUser(userId);
    const profile = body.profileId && body.profileId !== 'main'
      ? (user.extraPlaylists || []).find((e) => e.id === body.profileId)
      : null;
    const tracks = (profile ? profile.recentTracks : user.recentTracks) || [];
    usage.consume(userId, 'explain');
    return { explanations: await gemini.explainTracks(user, tracks) };
  })
);

// AI editor: history of the last 10 days, today's request counters, the chat
const aiEditor = require('../helpers/aiEditor');
const aiChat = require('../helpers/aiChat');

function aiState(user) {
  const key = user.userId;
  return {
    configured: gemini.configured(),
    history: aiEditor.history(key),
    chat: aiChat.messages(key),
    usage: {
      editor: { used: usage.count(key, 'aiEditor'), limit: usage.limitFor('aiEditor') },
      chat: { used: usage.count(key, 'aiChat'), limit: usage.limitFor('aiChat') },
      gemini: require('../helpers/geminiBudget').status(),
    },
  };
}

router.post(
  '/aiEditor',
  filterRoute(async (userId, body) => {
    const user = await UserController.getUser(userId);
    if (body.action === 'ask') {
      await aiChat.ask(user, user.userId, body.message);
    } else if (body.action === 'reset') {
      aiChat.reset(user.userId);
    }
    return { ai: aiState(user) };
  })
);

router.post(
  '/updateListenbrainz',
  filterRoute((userId, body) =>
    UserController.updateListenbrainz(userId, body.listenbrainz || {})
  )
);

// "Verbindung testen": uses the typed values, falling back to the saved ones
router.post(
  '/testListenbrainz',
  filterRoute(async (userId, body) => {
    const saved = lbConfig(await UserController.getUser(userId));
    const given = body.listenbrainz || {};
    const username = given.username !== undefined ? String(given.username).trim() : saved.username;
    const token = given.token ? String(given.token).trim() : saved.token;
    return { result: await testListenbrainz({ username, token }) };
  })
);

router.post(
  '/blockArtist',
  filterRoute((userId, body) => {
    if (!body.artist || typeof body.artist.id !== 'string') {
      throw new Error('artist.id missing');
    }
    return UserController.blockArtist(userId, body.artist);
  })
);

router.post(
  '/unblockArtist',
  filterRoute((userId, body) =>
    UserController.unblockArtist(userId, String(body.artistId))
  )
);

router.post(
  '/dismissFlag',
  filterRoute((userId, body) =>
    UserController.dismissFlag(userId, String(body.artistId))
  )
);

// ---- Choose which playlist Discover Daily writes to ----

// Works before sign-up too, so onboarding can offer the list.
router.post('/playlists', async function (req, res) {
  const { userId, accessToken } = req.body;
  try {
    if (!(await validate(userId, accessToken))) {
      return res.status(403).send({ success: false, error: authFailure(userId) });
    }
    const user = await UserController.getUser(userId);
    const playlists = await SpotifyHelper.getOwnPlaylists(userId, accessToken);
    return res.send({
      success: true,
      playlistId: (user && user.playlistId) || null,
      archivePlaylistId: (user && user.archive && user.archive.playlistId) || null,
      playlists,
    });
  } catch (err) {
    logger.error({ event: 'playlists_failed', userId, err: err.message }, 'Listing playlists failed');
    return res.status(500).send({ success: false, error: err.message });
  }
});

router.post(
  '/setPlaylist',
  filterRoute(async (userId, body) => {
    const { playlistId, accessToken, profileId } = body;
    const user = await UserController.getUser(userId);
    const profile = profileId && profileId !== 'main' ? String(profileId) : 'main';
    if (profile === 'archive') {
      user.archive = { ...(user.archive || {}) };
    }
    const target =
      profile === 'main'
        ? user
        : profile === 'archive'
          ? user.archive
          : (user.extraPlaylists || []).find((e) => e.id === profile);
    if (!target) throw new Error('Unknown playlist profile');

    if (playlistId) {
      const playlist = await SpotifyHelper.getPlaylist(
        userId,
        String(playlistId),
        accessToken
      );
      if (!playlist) throw new Error('Playlist not found or not yours');
      const owner = UserController.playlistOwner(user, playlist.id);
      if (owner && owner !== profile) {
        // two profiles writing into one playlist would overwrite each other
        throw new Error('Playlist is already used by another profile');
      }
    }
    // null = let the next run create a fresh playlist
    target.playlistId = playlistId ? String(playlistId) : undefined;
    await user.save();
    return UserController.filterState(user);
  })
);

// ---- Extras: features, more playlists, manual run ----

router.post(
  '/updateSourcing',
  filterRoute(async (userId, body) => {
    const src = body.seedSource;
    if (src && src.type === 'playlist' && src.playlistId) {
      // must be readable by this user (own or followed)
      const ok = await SpotifyHelper.getPlaylistItemIds(String(src.playlistId), body.accessToken)
        .then((ids) => ids.length > 0)
        .catch(() => false);
      if (!ok) throw new Error('That playlist is empty or not readable');
    }
    return UserController.updateSourcing(userId, body.profileId, {
      seedSource: src,
      discovery: body.discovery,
    });
  })
);

router.post(
  '/stats',
  filterRoute(async (userId, body) => {
    limiter.assertAvailable();
    const user = await UserController.getUser(userId);
    return { stats: await buildStats(user, body.accessToken) };
  })
);

// The dry run takes minutes, longer than proxies wait for a response, so it
// runs as a background job: POST starts it, GET .../status/:jobId polls it.
// Admin only: a preview is a whole update plus an optional comparison run,
// far too many Spotify requests to offer to everyone. It also runs at the slow
// background pace.
router.post(
  '/preview',
  adminRoute(async (body) => {
    const { userId } = body;
    limiter.assertAvailable();
    const user = await UserController.getUser(userId);
    if (!user) throw new Error('User not found');
    usage.consume(userId, 'preview');
    const o = body.overrides;
    const overrides = o
      ? {
          playlistOptions: o.playlistOptions
            ? UserController.sanitizePlaylistOptions(o.playlistOptions, user.toObject().playlistOptions)
            : undefined,
          discovery: typeof o.discovery === 'number' ? Math.max(0, Math.min(100, Math.round(o.discovery))) : undefined,
          seedSource:
            o.seedSource && o.seedSource.type === 'playlist' && typeof o.seedSource.playlistId === 'string'
              ? { type: 'playlist', playlistId: o.seedSource.playlistId }
              : o.seedSource
                ? { type: 'top', playlistId: null }
                : undefined,
        }
      : null;
    const started = jobs.start(`preview:${userId}`, async (setProgress) => ({
      preview: await limiter.runBackground(() =>
        preview(user, userId, body.profileId, body.accessToken, overrides, setProgress)
      ),
    }));
    return started;
  })
);

// GET: credentials in headers (x-user-id + Authorization: Bearer <token>)
async function getAuth(req, res) {
  const userId = req.get('x-user-id');
  const m = /^Bearer (.+)$/.exec(req.get('authorization') || '');
  if (!(await validate(userId, m && m[1]))) {
    res.status(403).send({ success: false });
    return null;
  }
  return userId;
}

function jobStatus(prefix, requireAdmin) {
  return async function (req, res) {
    try {
      const userId = await getAuth(req, res);
      if (!userId) return undefined;
      if (requireAdmin && !isAdminId(userId)) return res.status(403).send({ success: false });
      const status = jobs.get(`${prefix}:${userId}`, req.params.jobId);
      if (!status) return res.status(404).send({ success: false, error: 'Job nicht gefunden (abgelaufen?)' });
      return res.send({ success: true, ...status });
    } catch (err) {
      return res.status(500).send({ success: false, error: err.message });
    }
  };
}

router.get('/preview/status/:jobId', jobStatus('preview', true));

// One-off mood playlists, built as a background job like the preview.
router.get('/mood/list', async function (req, res) {
  const userId = await getAuth(req, res);
  if (!userId) return undefined;
  return res.send({ success: true, moods: moods.listMoods() });
});

router.post(
  '/mood',
  filterRoute(async (userId, body) => {
    if (typeof body.mood !== 'string' || !moods.MOODS[body.mood]) throw new Error('Unknown mood');
    const user = await UserController.getUser(userId);
    if (!(user.features && user.features.moods)) throw new Error('Turn on mood playlists first');
    limiter.assertAvailable();
    usage.consume(userId, 'mood');
    return jobs.start(`mood:${userId}`, async (setProgress) => ({
      mood: await moods.buildMood(user, userId, body.mood, body.accessToken, setProgress),
      ...UserController.filterState(user),
    }));
  })
);

router.get('/mood/status/:jobId', jobStatus('mood', false));

// Songs the runs left out, with the reason. ?reason=<kind>&limit=&offset=
router.get('/skipped', async function (req, res) {
  try {
    const userId = await getAuth(req, res);
    if (!userId) return undefined;
    const user = await UserController.getUser(userId);
    if (!user) return res.status(404).send({ success: false });
    const out = skipLog.list(user.userId, {
      reason: req.query.reason ? String(req.query.reason) : undefined,
      limit: req.query.limit,
      offset: req.query.offset,
    });
    return res.send({ success: true, ...out, cap: skipLog.CAP });
  } catch (err) {
    logger.error({ event: 'skipped_failed', err: err.message }, 'Listing skipped tracks failed');
    return res.status(500).send({ success: false, error: err.message });
  }
});

// Song card: track basics, audio features (ReccoBeats, may be null) and notes.
router.post(
  '/songInfo',
  filterRoute(async (userId, body) => {
    const trackId = String(body.trackId || '');
    if (!/^[A-Za-z0-9]{10,30}$/.test(trackId)) throw new Error('Invalid trackId');
    limiter.assertAvailable();
    usage.consume(userId, 'songInfo');
    return songInfo(await UserController.getUser(userId), trackId, body.accessToken);
  })
);

router.post(
  '/updateMail',
  filterRoute((userId, body) => UserController.updateMail(userId, body.mail || {}))
);

router.post(
  '/sendTestMail',
  filterRoute(async (userId) => {
    const user = await UserController.getUser(userId);
    const n = await weeklyMail.sendFor(user, { force: true });
    return { sent: n, ...UserController.filterState(user) };
  })
);

// --- links from the weekly mail (no Spotify session, signed token instead) ---
function mailPage(res, status, title, body, form) {
  res
    .status(status)
    .set('Cache-Control', 'no-store')
    .type('html')
    .send(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${weeklyMail.esc(title)}</title></head><body style="font:16px/1.4 Arial,sans-serif;max-width:420px;margin:15vh auto;padding:0 16px;text-align:center">
<h2>${weeklyMail.esc(title)}</h2><p>${body}</p>${form || ''}</body></html>`);
}

// GET only shows a confirmation; mail scanners that pre-open links must not rate songs.
router.get('/mail/rate', async (req, res) => {
  const p = verifyRatingToken(req.query.t);
  if (!p) return mailPage(res, 400, 'Link ungültig', 'Der Link ist abgelaufen oder beschädigt.');
  const owner = await UserController.getUser(p.u);
  const info = (owner && historyStore.find(owner.userId, p.t)) || {};
  const name = weeklyMail.esc(info.name || 'diesen Song');
  const artists = weeklyMail.esc((info.artists || []).map((a) => a.name).join(', '));
  return mailPage(
    res,
    200,
    p.r === 1 ? '👍 Gefällt dir?' : '👎 Gefällt dir nicht?',
    `<b>${name}</b>${artists ? `<br>${artists}` : ''}`,
    `<form method="post" action="mail/rate"><input type="hidden" name="t" value="${weeklyMail.esc(req.query.t)}">
<button style="font-size:18px;padding:10px 24px">${p.r === 1 ? 'Ja, mehr davon' : 'Ja, weniger davon'}</button></form>`
  );
});

router.post('/mail/rate', async (req, res) => {
  const p = verifyRatingToken(req.body && req.body.t);
  if (!p) return mailPage(res, 400, 'Link ungültig', 'Der Link ist abgelaufen oder beschädigt.');
  try {
    const user = await UserController.getUser(p.u);
    if (!user) return mailPage(res, 404, 'Nutzer nicht gefunden', '');
    const info = historyStore.find(user.userId, p.t);
    if (!info) return mailPage(res, 404, 'Song nicht gefunden', 'Er ist nicht mehr im Verlauf.');
    await UserController.rateTrack(p.u, { id: p.t, name: info.name, artists: info.artists }, p.r);
    return mailPage(res, 200, p.r === 1 ? '👍 Gemerkt' : '👎 Gemerkt', 'Danke, das fließt in die nächsten Vorschläge ein.');
  } catch (e) {
    logger.error({ event: 'mail_rate_failed', err: e.message }, 'Mail rating failed');
    return mailPage(res, 500, 'Fehler', 'Das hat leider nicht geklappt.');
  }
});

router.post(
  '/rateTrack',
  filterRoute((userId, body) => {
    const t = body.track;
    if (!t || typeof t.id !== 'string') throw new Error('track.id missing');
    return UserController.rateTrack(userId, t, body.rating);
  })
);

router.post(
  '/syncFeedback',
  filterRoute(async (userId, body) => {
    const user = await UserController.getUser(userId);
    await SpotifyHelper.syncFeedback(user, body.accessToken);
    await user.save();
    return UserController.filterState(user);
  })
);

router.post(
  '/moreLikeThis',
  filterRoute(async (userId, body) => {
    if (typeof body.trackId !== 'string' || !body.trackId) throw new Error('trackId missing');
    const user = await UserController.getUser(userId);
    const bonus = await SpotifyHelper.buildBonusPlaylist(
      user,
      userId,
      body.trackId,
      body.accessToken
    );
    return { bonus, ...UserController.filterState(user) };
  })
);

router.post(
  '/updateFeatures',
  filterRoute((userId, body) => UserController.updateFeatures(userId, body.features))
);

router.post(
  '/resetTaste',
  filterRoute((userId) => UserController.resetTaste(userId))
);

router.post(
  '/addExtraPlaylist',
  filterRoute((userId, body) =>
    UserController.addExtraPlaylist(userId, body.name, body.preset)
  )
);

router.post(
  '/updateExtraPlaylist',
  filterRoute((userId, body) =>
    UserController.updateExtraPlaylist(userId, String(body.id), {
      name: body.name,
      playlistOptions: body.playlistOptions,
    })
  )
);

router.post(
  '/removeExtraPlaylist',
  filterRoute((userId, body) =>
    UserController.removeExtraPlaylist(userId, String(body.id))
  )
);

const MIN_MANUAL_GAP_MS = 60 * 1000;
const running = new Set();

async function runUpdate(user) {
  const key = user.userId;
  if (running.has(key)) return { ok: false, problems: ['Läuft bereits'] };
  running.add(key);
  try {
    return await SpotifyHelper.updatePlaylist(user, null);
  } finally {
    running.delete(key);
  }
}

router.post(
  '/updateNow',
  filterRoute(async (userId) => {
    const user = await UserController.getUser(userId);
    const last = user.lastUpdated ? new Date(user.lastUpdated).getTime() : 0;
    if (Date.now() - last < MIN_MANUAL_GAP_MS) {
      throw new Error('Please wait a minute between manual updates');
    }
    limiter.assertAvailable();
    usage.consume(userId, 'manualUpdate');
    const result = await runUpdate(user);
    const fresh = await UserController.getUser(userId);
    return { run: result, ...UserController.filterState(fresh) };
  })
);

// ---- Export / import of one user's data ----

router.post(
  '/export',
  filterRoute(async (userId) => ({
    export: userExport.buildExport(await UserController.getUser(userId), userId),
  }))
);

// Reads the settings part of an export file (see helpers/userExport.js).
router.post(
  '/import',
  filterRoute(async (userId, body) => {
    const { state, ...summary } = await userExport.applyImport(userId, body.data, { learned: body.learned === true });
    return { ...summary, ...state };
  })
);

// ---- Spotify "download your data" files (see helpers/spotifyExport.js) ----

const exportKey = async (userId) => (await UserController.getUser(userId)).userId;

// one parsed JSON file per request
router.post(
  '/spotifyExport/import',
  filterRoute(async (userId, body) => {
    const key = await exportKey(userId);
    const r = spotifyExport.importFile(key, body.file);
    return { ...r, stats: spotifyExport.stats(key) };
  })
);

router.post(
  '/spotifyExport/status',
  filterRoute(async (userId) => {
    const key = await exportKey(userId);
    return { stats: spotifyExport.stats(key), signals: spotifyExport.getSignals(key, { limit: 12 }) };
  })
);

router.post(
  '/spotifyExport/delete',
  filterRoute(async (userId) => {
    spotifyExport.forget(await exportKey(userId));
    return { stats: spotifyExport.stats(await exportKey(userId)) };
  })
);

// ---- Admin menu (only for ADMIN_USERID) ----

function adminRoute(handler) {
  return async function (req, res) {
    const { userId, accessToken } = req.body;
    try {
      if (!isAdminId(userId) || !(await validate(userId, accessToken))) {
        return res.status(403).send({ success: false });
      }
      const out = await handler(req.body);
      return res.send({ success: true, ...out });
    } catch (err) {
      logger.error({ event: 'admin_route_error', err: err.message }, 'Admin route failed');
      return res.status(err.limitReached ? 429 : 500).send({ success: false, error: err.message });
    }
  };
}

async function adminUsers() {
  const users = await UserController.getAllUsers();
  return {
    users: users.map((u) => UserController.adminUserSummary(u)),
    notifyChannels: channels(),
  };
}

router.post('/admin/users', adminRoute(adminUsers));

router.post(
  '/admin/settings',
  adminRoute(async () => ({ settings: settings.describe() }))
);

router.post(
  '/admin/saveSettings',
  adminRoute(async (body) => {
    settings.update(body.values);
    return { settings: settings.describe() };
  })
);

router.post(
  '/admin/update',
  adminRoute(async (body) => {
    const user = await UserController.getUser(String(body.target));
    if (!user) throw new Error('User not found');
    limiter.assertAvailable();
    usage.consume(body.userId, 'adminUpdate');
    return jobs.start(`admin:${body.userId}`, async (setProgress) => {
      setProgress(`Playlist wird aktualisiert: ${body.target}`);
      const run = await runUpdate(user);
      return { run, ...(await adminUsers()) };
    });
  })
);

router.get('/admin/update/status/:jobId', jobStatus('admin', true));

router.post(
  '/admin/updateAll',
  adminRoute(async () => {
    const users = await UserController.getAllUsers();
    // runs in the background; can take a minute per user
    (async () => {
      for (const u of users) {
        try {
          await runUpdate(u);
        } catch (e) {
          logger.error({ event: 'admin_update_all_error', err: e.message }, 'Update failed');
        }
      }
    })();
    return { started: users.length };
  })
);

router.post(
  '/admin/deleteUser',
  adminRoute(async (body) => {
    const target = String(body.target || '');
    if (target === body.userId) throw new Error('You cannot delete yourself here');
    await UserController.deleteUser(target);
    return adminUsers();
  })
);

router.post(
  '/admin/usage',
  adminRoute(async () => ({ usage: { ...usage.summary(), ban: limiter.status() } }))
);

// Debug page: list the checks, or run one (each is at most one request per service).
router.post(
  '/admin/debug',
  adminRoute(async (body) => {
    if (body.action === 'catalog') return { catalog: debugRequests.list() };
    if (body.action === 'samples') return { samples: await debugRequests.samples(body.userId) };
    if (body.action === 'request') {
      return { response: await debugRequests.run(String(body.request), body.values || {}, body) };
    }
    if (!body.check) return { checks: debugChecks.list() };
    return { result: await debugChecks.runCheck(String(body.check), body) };
  })
);

router.post(
  '/admin/testNotify',
  adminRoute(async () => {
    const result = await notify(
      'Discoverify: Test',
      'Wenn du das liest, funktionieren die Benachrichtigungen.'
    );
    return result;
  })
);

router.post('/refreshToken', async function (req, res) {
  const { code, redirectUri } = req.body;
  // eslint-disable-next-line camelcase
  const { access_token, refresh_token } = await SpotifyHelper.getRefreshToken(
    code,
    redirectUri
  );
  return res.status(200).send({ access_token, refresh_token });
});

router.post('/accessToken', async function (req, res) {
  const { refreshToken } = req.body;
  try {
    const accessToken = await SpotifyHelper.getNewAccessToken(refreshToken);
    return res.status(200).send({ accessToken });
  } catch (e) {
    if (e.deleteUser) {
      // Return deletedUser: true so frontend clears local storage & redirects to Spotify,
      // but DO NOT call UserController.deleteUser() so their settings stay intact.
      return res.status(401).send({ deletedUser: true });
    }
    return res.status(500).send({ error: e.message });
  }
});

module.exports = router;
