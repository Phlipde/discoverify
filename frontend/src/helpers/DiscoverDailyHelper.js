function DiscoverifyAPIException(deletedUser) {
  this.deletedUser = deletedUser;
}
class DiscoverDailyHelper {
  static async signupUser(userId, refreshToken, options, playlistId = null) {
    const response = await fetch('/api/discover-daily/subscribe', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        userId,
        refreshToken,
        options,
        playlistId,
      }),
    });

    return response.json();
  }

  static async unsubscribeUser(userId, refreshToken) {
    const accessToken = await DiscoverDailyHelper.getAccessToken(refreshToken);

    const response = await fetch('/api/discover-daily/unsubscribe', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        userId,
        accessToken,
      }),
    });

    return response.json();
  }

  static async restorePlaylistOptions(userId, refreshToken) {
    const accessToken = await DiscoverDailyHelper.getAccessToken(refreshToken);

    const response = await fetch('/api/discover-daily/restorePlaylistOptions', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        userId,
        accessToken,
      }),
    });

    return (await response.json()).user;
  }

  static async updatePlaylistOptions(options, userId, refreshToken) {
    const accessToken = await DiscoverDailyHelper.getAccessToken(refreshToken);

    const response = await fetch('/api/discover-daily/updatePlaylistOptions', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        userId,
        accessToken,
        options,
      }),
    });

    return (await response.json()).user;
  }

  // POST to an authenticated filter/playlist route with a fresh access token.
  static async authedPost(path, userId, refreshToken, body = {}) {
    const accessToken = await DiscoverDailyHelper.getAccessToken(refreshToken);
    const response = await fetch(`/api/discover-daily/${path}`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ userId, accessToken, ...body }),
    });
    const json = await response.json();
    if (!json.success) {
      throw new Error(json.error || `${path} failed (${response.status})`);
    }
    return json;
  }

  static getFilters(userId, refreshToken) {
    return DiscoverDailyHelper.authedPost('filters', userId, refreshToken);
  }

  static updateFilters(userId, refreshToken, filters) {
    return DiscoverDailyHelper.authedPost('updateFilters', userId, refreshToken, {
      filters,
    });
  }

  static updateListenbrainz(userId, refreshToken, listenbrainz) {
    return DiscoverDailyHelper.authedPost('updateListenbrainz', userId, refreshToken, {
      listenbrainz,
    });
  }

  static testListenbrainz(userId, refreshToken, listenbrainz) {
    return DiscoverDailyHelper.authedPost('testListenbrainz', userId, refreshToken, {
      listenbrainz,
    });
  }

  static blockArtist(userId, refreshToken, artist) {
    return DiscoverDailyHelper.authedPost('blockArtist', userId, refreshToken, {
      artist,
    });
  }

  static unblockArtist(userId, refreshToken, artistId) {
    return DiscoverDailyHelper.authedPost('unblockArtist', userId, refreshToken, {
      artistId,
    });
  }

  static dismissFlag(userId, refreshToken, artistId) {
    return DiscoverDailyHelper.authedPost('dismissFlag', userId, refreshToken, {
      artistId,
    });
  }

  static getOwnPlaylists(userId, refreshToken) {
    return DiscoverDailyHelper.authedPost('playlists', userId, refreshToken);
  }

  static setPlaylist(userId, refreshToken, playlistId, profileId = 'main') {
    return DiscoverDailyHelper.authedPost('setPlaylist', userId, refreshToken, {
      playlistId,
      profileId,
    });
  }

  static updateFeatures(userId, refreshToken, features) {
    return DiscoverDailyHelper.authedPost('updateFeatures', userId, refreshToken, {
      features,
    });
  }

  static resetTaste(userId, refreshToken) {
    return DiscoverDailyHelper.authedPost('resetTaste', userId, refreshToken);
  }

  static addExtraPlaylist(userId, refreshToken, name, preset) {
    return DiscoverDailyHelper.authedPost('addExtraPlaylist', userId, refreshToken, {
      name,
      preset,
    });
  }

  static updateExtraPlaylist(userId, refreshToken, id, changes) {
    return DiscoverDailyHelper.authedPost('updateExtraPlaylist', userId, refreshToken, {
      id,
      ...changes,
    });
  }

  static removeExtraPlaylist(userId, refreshToken, id) {
    return DiscoverDailyHelper.authedPost('removeExtraPlaylist', userId, refreshToken, {
      id,
    });
  }

  static updateSourcing(userId, refreshToken, profileId, changes) {
    return DiscoverDailyHelper.authedPost('updateSourcing', userId, refreshToken, {
      profileId,
      ...changes,
    });
  }

  static rateTrack(userId, refreshToken, track, rating) {
    return DiscoverDailyHelper.authedPost('rateTrack', userId, refreshToken, {
      track,
      rating,
    });
  }

  static moreLikeThis(userId, refreshToken, trackId) {
    return DiscoverDailyHelper.authedPost('moreLikeThis', userId, refreshToken, {
      trackId,
    });
  }

  static preview(userId, refreshToken, profileId, overrides = null) {
    return DiscoverDailyHelper.authedPost('preview', userId, refreshToken, {
      profileId,
      overrides,
    });
  }

  static getStats(userId, refreshToken) {
    return DiscoverDailyHelper.authedPost('stats', userId, refreshToken);
  }

  static updateNow(userId, refreshToken) {
    return DiscoverDailyHelper.authedPost('updateNow', userId, refreshToken);
  }

  static admin(action, userId, refreshToken, body = {}) {
    return DiscoverDailyHelper.authedPost(`admin/${action}`, userId, refreshToken, body);
  }

  static async getUser(userId, accessToken) {
    const response = await fetch('/api/discover-daily/getUser', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ userId, accessToken }),
    });

    return response.json();
  }

  static async getNow() {
    const response = await fetch('/api/discover-daily/now', {
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
    });

    return response.json();
  }

  static async getAlbums(refreshToken) {
    const accessToken = await DiscoverDailyHelper.getAccessToken(refreshToken);

    const albums = [];
    let next = `https://api.spotify.com/v1/me/tracks?limit=50`;

    while (next) {
      const response = await fetch(next, {
        Accepts: 'application/json',
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });

      const j = await response.json();
      console.log(`got ${j.items.length} items`);
      j.items.forEach((x) => {
        albums.push(x.track.album.images[0].url);
      });

      next = j.next;
    }
    // for (let i = 0; i < 10; i += 1) {
    //   const response = await fetch(next, {
    //     Accepts: 'application/json',
    //     method: 'GET',
    //     headers: {
    //       Authorization: `Bearer ${accessToken}`,
    //     },
    //   });

    //   const j = await response.json();
    //   j.items.forEach((x) => {
    //     albums.push(x.track.album.images[0].url);
    //   });

    //   next = j.next;
    // }

    const set = [...new Set(albums)];

    for (let i = 0; i < set.length; i += 1) {
      console.log(`"${set[i]}",`);
    }
  }

  static async getAccessToken(refreshToken) {
    const response = await fetch('/api/discover-daily/accessToken', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        refreshToken,
      }),
    });

    const responseJSON = await response.json();

    if (response.status === 500) {
      throw new DiscoverifyAPIException(responseJSON.deletedUser);
    }

    return responseJSON.accessToken;
  }

  static async getRefreshToken(code, redirectUri) {
    const response = await fetch('/api/discover-daily/refreshToken', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        code,
        redirectUri,
      }),
    });

    return response.json();
  }
}

export default DiscoverDailyHelper;
