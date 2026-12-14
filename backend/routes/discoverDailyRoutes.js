const bodyparser = require('body-parser');
const express = require('express');

const UserController = require('../controllers/userController');
const SpotifyHelper = require('../helpers/spotifyHelper');
const { decryptUserId } = require('../helpers/userIdCrypto');
const logger = require('../helpers/logger');

const router = express.Router();
const app = express();

app.use(bodyparser.json());
app.use(bodyparser.urlencoded({ extended: true }));

const { ADMIN_USERID } = process.env;
const CLIENT_SECRET = process.env.SPOTIFY_API_CLIENT_SECRET;
async function validate(userId, accessToken) {
  if (!userId || !accessToken) return false;
  try {
    const user = await SpotifyHelper.getMe(accessToken);
    return !!user && user.id === userId;
  } catch (e) {
    return false;
  }
}

// Optional: comma-separated Spotify user ids that may sign up. Empty = anyone
// who can log in to your Spotify app.
function isAllowedUser(userId) {
  const allowed = (process.env.ALLOWED_SPOTIFY_USERS || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  return allowed.length === 0 || allowed.includes(userId);
}

async function isAdmin(userId, refreshToken) {
  if (userId !== ADMIN_USERID) return false;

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
    return res.status(403).send({ success: false });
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
    });
  }

  return res.status(200).send({ success: false });
});

router.get('/now', async function (req, res) {
  return res.status(200).send({ now: new Date() });
});

router.post('/subscribe', async function (req, res) {
  const { userId, refreshToken, options } = req.body;

  // The refresh token must belong to the user being signed up.
  let tokenOwner = null;
  try {
    const accessToken = await SpotifyHelper.getNewAccessToken(refreshToken);
    tokenOwner = (await SpotifyHelper.getMe(accessToken)).id;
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

  const returnUser = await UserController.subscribeUser(
    userId,
    refreshToken,
    options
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
        return res.status(403).send({ success: false });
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
      return res.status(500).send({ success: false });
    }
  };
}

router.post(
  '/filters',
  filterRoute(async (userId) =>
    UserController.filterState(await UserController.getUser(userId))
  )
);

router.post(
  '/updateFilters',
  filterRoute((userId, body) =>
    UserController.updateFilters(userId, body.filters)
  )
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

router.post(
  '/playlists',
  filterRoute(async (userId, body) => {
    const user = await UserController.getUser(userId);
    const playlists = await SpotifyHelper.getOwnPlaylists(
      userId,
      body.accessToken
    );
    return { playlistId: user.playlistId || null, playlists };
  })
);

router.post(
  '/setPlaylist',
  filterRoute(async (userId, body) => {
    const { playlistId, accessToken } = body;
    if (playlistId) {
      const playlist = await SpotifyHelper.getPlaylist(
        userId,
        String(playlistId),
        accessToken
      );
      if (!playlist) throw new Error('Playlist not found or not yours');
    }
    const user = await UserController.getUser(userId);
    // null = let the next run create a fresh "Discover Daily" playlist
    user.playlistId = playlistId ? String(playlistId) : undefined;
    await user.save();
    return { playlistId: user.playlistId || null };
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
