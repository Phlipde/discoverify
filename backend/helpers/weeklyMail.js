/* eslint-disable no-restricted-syntax, no-await-in-loop */
// Weekly mail: the week's discoveries with covers and one-tap 👍/👎 links.
const history = require('./historyStore');
const { createRatingToken } = require('./ratingToken');
const { configured, sendMail } = require('./mailer');
const { decryptUserId } = require('./userIdCrypto');
const logger = require('./logger');

const DAY = 24 * 3600 * 1000;
const MAX_TRACKS = 15;

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function baseUrl() {
  try {
    return process.env.PUBLIC_URL ? new URL(process.env.PUBLIC_URL).origin : '';
  } catch (e) {
    return '';
  }
}

/** Songs of the last 7 days in the main playlist that have not been rated yet. */
function pickTracks(user, now = Date.now()) {
  const rated = user.ratings || {};
  const seen = new Set();
  return history
    .recent(user.userId, 400)
    .filter((r) => r.profile === 'main' && r.name && r.suggestedAt >= now - 7 * DAY)
    .filter((r) => !rated[r.id] && !seen.has(r.id) && seen.add(r.id))
    .slice(0, MAX_TRACKS);
}

function build(user, now = Date.now()) {
  const tracks = pickTracks(user, now);
  if (!tracks.length) return null;
  const plainId = decryptUserId(user.userId);
  const base = baseUrl();
  const link = (t, r) =>
    `${base}/api/discover-daily/mail/rate?t=${createRatingToken(plainId, t.id, r, now)}`;

  const rows = tracks
    .map((t) => {
      const artists = (t.artists || []).map((a) => a.name).join(', ');
      const cover = t.image
        ? `<img src="${esc(t.image)}" width="64" height="64" alt="" style="display:block;border-radius:4px">`
        : '<div style="width:64px;height:64px;background:#e5e5e5;border-radius:4px"></div>';
      return `<tr>
  <td style="padding:8px 12px 8px 0;width:64px">${cover}</td>
  <td style="padding:8px 0;font:14px/1.35 Arial,sans-serif">
    <a href="https://open.spotify.com/track/${esc(t.id)}" style="color:#111;text-decoration:none"><b>${esc(t.name)}</b></a><br>
    <span style="color:#666">${esc(artists)}</span>
  </td>
  <td style="padding:8px 0 8px 12px;white-space:nowrap;font:20px Arial,sans-serif;text-align:right">
    <a href="${esc(link(t, 1))}" style="text-decoration:none" title="Gefällt mir">&#128077;</a>&nbsp;&nbsp;
    <a href="${esc(link(t, -1))}" style="text-decoration:none" title="Gefällt mir nicht">&#128078;</a>
  </td>
</tr>`;
    })
    .join('\n');

  const html = `<!doctype html><html><body style="margin:0;padding:16px;background:#f4f4f4">
<table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;padding:16px">
<tr><td colspan="3" style="font:bold 18px Arial,sans-serif;padding-bottom:4px">Deine Entdeckungen der Woche</td></tr>
<tr><td colspan="3" style="font:13px Arial,sans-serif;color:#666;padding-bottom:12px">
  ${tracks.length} Songs aus Discover Daily. Ein Tipp auf &#128077; oder &#128078; merkt sich die Bewertung und
  beeinflusst die nächsten Vorschläge.</td></tr>
${rows}
<tr><td colspan="3" style="font:12px Arial,sans-serif;color:#999;padding-top:12px">
  Die Links gelten 30 Tage. Abbestellen: in Discoverify unter „Filter &amp; Playlist“ → „Wochenmail“.</td></tr>
</table></body></html>`;

  const text =
    `Deine Entdeckungen der Woche\n\n` +
    tracks
      .map(
        (t) =>
          `${t.name} - ${(t.artists || []).map((a) => a.name).join(', ')}\n` +
          `  gut:    ${link(t, 1)}\n  nicht:  ${link(t, -1)}`
      )
      .join('\n\n');

  return { subject: `Discoverify: ${tracks.length} neue Songs der Woche`, html, text, count: tracks.length };
}

async function sendFor(user, { force = false, now = Date.now() } = {}) {
  const m = user.mail || {};
  if (!m.address) throw new Error('Keine E-Mail-Adresse eingetragen');
  if (!baseUrl()) throw new Error('PUBLIC_URL ist nicht gesetzt, die Links in der Mail würden nicht funktionieren');
  const mail = build(user, now);
  if (!mail) {
    if (force) throw new Error('In den letzten 7 Tagen gibt es keine unbewerteten Songs');
    return false;
  }
  await sendMail({ to: m.address, ...mail });
  return mail.count;
}

function isDue(user, now = Date.now()) {
  const m = user.mail || {};
  if (!m.enabled || !m.address) return false;
  if (new Date(now).getDay() !== Number(m.day || 0)) return false;
  return !m.lastSentAt || now - new Date(m.lastSentAt).getTime() > 5 * DAY;
}

/** Called by the cron job after the daily run. */
async function runDue(users, now = Date.now()) {
  if (!configured()) return 0;
  let sent = 0;
  for (const user of users) {
    if (!isDue(user, now)) continue;
    try {
      const n = await sendFor(user, { now });
      if (n) {
        user.mail.lastSentAt = new Date(now);
        await user.save();
        sent += 1;
      }
    } catch (e) {
      logger.error({ event: 'weekly_mail_failed', err: e.message }, 'Weekly mail failed');
    }
  }
  return sent;
}

module.exports = { build, pickTracks, sendFor, isDue, runDue, esc };
