// Encrypts small user secrets (e.g. the ListenBrainz token) at rest with the
// Spotify client secret as key. Never send the plain value to the frontend.
const CryptoJS = require('crypto-js');

const PREFIX = 'enc:';

function key() {
  return process.env.SPOTIFY_API_CLIENT_SECRET || '';
}

function seal(plain) {
  if (!plain) return '';
  if (!key()) return `plain:${plain}`;
  return PREFIX + CryptoJS.AES.encrypt(String(plain), key()).toString();
}

function open(stored) {
  if (!stored) return '';
  if (stored.startsWith('plain:')) return stored.slice(6);
  if (!stored.startsWith(PREFIX) || !key()) return '';
  try {
    return CryptoJS.AES.decrypt(stored.slice(PREFIX.length), key()).toString(CryptoJS.enc.Utf8);
  } catch (e) {
    return '';
  }
}

module.exports = { seal, open };
