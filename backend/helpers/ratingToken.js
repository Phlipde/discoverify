// Signed links for the 👍/👎 buttons in the weekly mail. The link works
// without a Spotify session, so it must be unforgeable: HMAC over user,
// track, rating and expiry. Not stored anywhere; it simply expires.
const crypto = require('crypto');

const TTL_MS = 30 * 24 * 3600 * 1000;

function secret() {
  const base = process.env.MAIL_TOKEN_SECRET || process.env.SPOTIFY_API_CLIENT_SECRET || '';
  if (!base) throw new Error('No secret for rating links (set MAIL_TOKEN_SECRET)');
  return crypto.createHash('sha256').update(`discoverify-mail-rating:${base}`).digest();
}

const b64 = (buf) => Buffer.from(buf).toString('base64url');

function sign(payload) {
  const body = b64(JSON.stringify(payload));
  const mac = crypto.createHmac('sha256', secret()).update(body).digest();
  return `${body}.${b64(mac)}`;
}

/** @returns {string} token for one user (plain Spotify id), track and rating (1 or -1) */
function createRatingToken(userId, trackId, rating, now = Date.now()) {
  return sign({ u: userId, t: trackId, r: rating === -1 ? -1 : 1, e: now + TTL_MS });
}

/** @returns {{u:string,t:string,r:number,e:number}|null} */
function verifyRatingToken(token, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 600) return null;
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const expected = crypto.createHmac('sha256', secret()).update(body).digest();
  let given;
  try {
    given = Buffer.from(mac, 'base64url');
  } catch (e) {
    return null;
  }
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof p.u !== 'string' || typeof p.t !== 'string' || ![1, -1].includes(p.r)) return null;
    if (!(p.e > now)) return null;
    return p;
  } catch (e) {
    return null;
  }
}

module.exports = { createRatingToken, verifyRatingToken, TTL_MS };
