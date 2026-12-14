const UserModel = require('../models/userSchema');
const SpotifyHelper = require('../helpers/spotifyHelper');
const {
  encryptUserId,
  getEncryptedUserIdCandidates,
} = require('../helpers/userIdCrypto');
const logger = require('../helpers/logger');

class UserController {
  static async subscribeUser(userId, refreshToken, options) {
    let user = await UserController.getUser(userId);

    if (user) {
      user.refreshToken = refreshToken;
      await user.save();
    } else {
      user = await UserController.createUser(userId, refreshToken, options);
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
    return {
      filters: obj.filters,
      flaggedArtists: obj.flaggedArtists || [],
      recentTracks: obj.recentTracks || [],
      recentlyBlocked: obj.recentlyBlocked || [],
    };
  }

  static sanitizeFilters(input, current) {
    const f = { ...current, ...(input || {}) };
    const ai = { ...(current.ai || {}), ...((input && input.ai) || {}) };
    return {
      blockedArtists: (f.blockedArtists || [])
        .filter((a) => a && typeof a.id === 'string')
        .map((a) => ({ id: a.id, name: String(a.name || a.id) })),
      blockedGenres: [
        ...new Set(
          (f.blockedGenres || [])
            .map((g) => String(g).trim().toLowerCase())
            .filter(Boolean)
        ),
      ],
      blockAudiobookPatterns: f.blockAudiobookPatterns !== false,
      maxDurationMinutes: Math.max(0, Number(f.maxDurationMinutes) || 0),
      ai: {
        useDeezer: !!ai.useDeezer,
        heuristics: !!ai.heuristics,
        heuristicAction: ai.heuristicAction === 'block' ? 'block' : 'flag',
        heuristicReleaseThreshold: Math.max(
          1,
          Number(ai.heuristicReleaseThreshold) || 12
        ),
      },
    };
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

  static async updatePlaylistOptions(userId, options) {
    const user = await this.getUser(userId);
    user.playlistOptions = options;
    return user.save();
  }
}

module.exports = UserController;
