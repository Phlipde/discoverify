/* eslint-disable no-restricted-syntax */
// Filled at runtime by /config.js (served by the backend); the build-time
// variable is only a fallback for `yarn start` during development.
function clientId() {
  return (
    (window.DISCOVERIFY_CONFIG && window.DISCOVERIFY_CONFIG.clientId) ||
    process.env.REACT_APP_DISCOVER_DAILY_API_CLIENT_ID
  );
}

export function getRedirectUri() {
  const cfg = window.DISCOVERIFY_CONFIG || {};
  if (cfg.publicUrl) return `${cfg.publicUrl}/redirect`;
  return (
    process.env.REACT_APP_REDIRECT_URI || `${window.location.origin}/redirect`
  );
}

class SpotifyHelper {
  static generateRandomString(length) {
    let text = '';
    const possible =
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

    for (let i = 0; i < length; i += 1) {
      text += possible.charAt(Math.floor(Math.random() * possible.length));
    }
    return text;
  }

  static getOAuthCodeUrl(redirectUri) {
    const scope =
      'user-top-read user-read-recently-played user-library-read playlist-modify-private playlist-modify-public playlist-read-private';

    let url = 'https://accounts.spotify.com/authorize';
    url += '?response_type=code';
    url += `&client_id=${encodeURIComponent(clientId())}`;
    url += `&scope=${encodeURIComponent(scope)}`;
    url += `&state=${encodeURIComponent(this.generateRandomString(16))}`;
    url += `&redirect_uri=${encodeURIComponent(redirectUri)}`;

    return url;
  }

  static async getUserInfo(accessToken) {
    const response = await fetch('https://api.spotify.com/v1/me', {
      Accepts: 'application/json',
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.id) {
      // Keep the real answer so the UI can say why (429 rate limit, 403...).
      const err = body.error || {};
      const retry = response.headers && response.headers.get('Retry-After');
      return {
        error: `Spotify /me answered ${response.status}${
          err.message ? `: ${err.message}` : ''
        }${retry ? ` (retry after ${retry}s)` : ''}`,
      };
    }
    return body;
  }
}
export default SpotifyHelper;
