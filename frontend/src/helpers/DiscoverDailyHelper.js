function DiscoverifyAPIException(deletedUser) {
  this.deletedUser = deletedUser;
}
const TOKEN_TTL_MS = 40 * 60 * 1000;
const tokenCache = new Map();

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

  static async authedGet(path, userId, refreshToken, knownAccessToken) {
    const accessToken = knownAccessToken || (await DiscoverDailyHelper.getAccessToken(refreshToken));
    const response = await fetch(`/api/discover-daily/${path}`, {
      headers: {
        Accept: 'application/json',
        'x-user-id': userId,
        Authorization: `Bearer ${accessToken}`,
      },
    });
    const json = await response.json().catch(() => ({}));
    if (!json.success) {
      throw new Error(json.error || `${path} failed (${response.status})`);
    }
    return json;
  }

  // Polls a background job every 2s until it is done; onProgress(text).
  static async pollJob(statusPath, jobId, userId, refreshToken, onProgress = () => {}) {
    // one token for the whole job instead of a refresh + Spotify check per poll
    let token = await DiscoverDailyHelper.getAccessToken(refreshToken);
    let failures = 0;
    for (;;) {
      // eslint-disable-next-line no-await-in-loop
      await new Promise((r) => setTimeout(r, 2000));
      let st;
      try {
        // eslint-disable-next-line no-await-in-loop
        st = await DiscoverDailyHelper.authedGet(`${statusPath}/${jobId}`, userId, refreshToken, token);
      } catch (e) {
        // a hiccup (rate limit, expired token) must not kill a job that is still running
        failures += 1;
        if (failures > 5) throw e;
        try {
          // eslint-disable-next-line no-await-in-loop
          token = await DiscoverDailyHelper.getAccessToken(refreshToken);
        } catch (err) {
          // keep the old token and try again on the next round
        }
        continue;
      }
      failures = 0;
      if (st.state === 'done') return st.result;
      if (st.state === 'error') throw new Error(st.error || 'Failed');
      onProgress(st.progress);
    }
  }

  static async runPreview(userId, refreshToken, profileId, overrides, onProgress) {
    const { jobId } = await DiscoverDailyHelper.preview(userId, refreshToken, profileId, overrides);
    return DiscoverDailyHelper.pollJob('preview/status', jobId, userId, refreshToken, onProgress);
  }

  static getMoods(userId, refreshToken) {
    return DiscoverDailyHelper.authedGet('mood/list', userId, refreshToken);
  }

  static async buildMood(userId, refreshToken, mood, onProgress) {
    const { jobId } = await DiscoverDailyHelper.authedPost('mood', userId, refreshToken, { mood });
    return DiscoverDailyHelper.pollJob('mood/status', jobId, userId, refreshToken, onProgress);
  }

  static getSkipped(userId, refreshToken, { reason, offset = 0, limit = 50 } = {}) {
    const q = new URLSearchParams({ offset, limit });
    if (reason) q.set('reason', reason);
    return DiscoverDailyHelper.authedGet(`skipped?${q}`, userId, refreshToken);
  }

  static async exportData(userId, refreshToken) {
    return (await DiscoverDailyHelper.authedPost('export', userId, refreshToken)).export;
  }

  // Settings are always sent. Taste, ratings and history only with learned=true
  // (they can be large, so they stay out of the request otherwise).
  static importSettings(userId, refreshToken, file, learned = false) {
    const data = { format: file.format, version: file.version, settings: file.settings };
    if (learned && file.data) {
      data.data = {
        taste: file.data.taste,
        ratings: file.data.ratings,
        trackHistory: file.data.trackHistory,
      };
    }
    return DiscoverDailyHelper.authedPost('import', userId, refreshToken, { data, learned });
  }

  // Files from Spotify's "download your data", sent one by one (parsed JSON).
  static importSpotifyFile(userId, refreshToken, file) {
    return DiscoverDailyHelper.authedPost('spotifyExport/import', userId, refreshToken, { file });
  }

  static spotifyExportStatus(userId, refreshToken) {
    return DiscoverDailyHelper.authedPost('spotifyExport/status', userId, refreshToken);
  }

  static deleteSpotifyExport(userId, refreshToken) {
    return DiscoverDailyHelper.authedPost('spotifyExport/delete', userId, refreshToken);
  }

  static getFilters(userId, refreshToken) {
    return DiscoverDailyHelper.authedPost('filters', userId, refreshToken);
  }

  static updateFilters(userId, refreshToken, filters) {
    return DiscoverDailyHelper.authedPost('updateFilters', userId, refreshToken, {
      filters,
    });
  }

  static updateMail(userId, refreshToken, mail) {
    return DiscoverDailyHelper.authedPost('updateMail', userId, refreshToken, {
      mail,
    });
  }

  static sendTestMail(userId, refreshToken) {
    return DiscoverDailyHelper.authedPost('sendTestMail', userId, refreshToken);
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

  // action: 'never' | 'always' | 'none'
  static artistRule(userId, refreshToken, artist, action) {
    return DiscoverDailyHelper.authedPost('artistRule', userId, refreshToken, {
      artist,
      action,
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

  static explainTracks(userId, refreshToken, profileId) {
    return DiscoverDailyHelper.authedPost('explainTracks', userId, refreshToken, { profileId });
  }

  static syncFeedback(userId, refreshToken) {
    return DiscoverDailyHelper.authedPost('syncFeedback', userId, refreshToken);
  }

  /** AI editor: state (history, chat, counters); action 'ask' (message) or 'reset'. */
  static aiEditor(userId, refreshToken, action = null, message = '') {
    return DiscoverDailyHelper.authedPost('aiEditor', userId, refreshToken, { action, message });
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

  // One page load asks for a token many times (filters, playlists, covers...).
  // Each used to be a Spotify refresh plus a /me check on the server, which
  // trips Spotify's rate limit. Share one token for 40 minutes instead.
  static async getAccessToken(refreshToken) {
    const hit = tokenCache.get(refreshToken);
    if (hit && hit.until > Date.now()) return hit.promise;
    const promise = DiscoverDailyHelper.fetchAccessToken(refreshToken);
    tokenCache.set(refreshToken, { promise, until: Date.now() + TOKEN_TTL_MS });
    try {
      const token = await promise;
      if (!token) tokenCache.delete(refreshToken);
      return token;
    } catch (e) {
      tokenCache.delete(refreshToken);
      throw e;
    }
  }

  static async fetchAccessToken(refreshToken) {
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
