// SMTP sending for the weekly mail. Configured on /admin or through env variables.
const nodemailer = require('nodemailer');
const settings = require('./settings');

function configured() {
  return !!(settings.get('SMTP_HOST') && (settings.get('MAIL_FROM') || settings.get('SMTP_USER')));
}

let transport = null;
settings.events.on('change', () => {
  transport = null; // pick up new SMTP settings
});
function getTransport() {
  if (!transport) {
    const port = Number(settings.get('SMTP_PORT')) || 587;
    transport = nodemailer.createTransport({
      host: settings.get('SMTP_HOST'),
      port,
      secure: settings.get('SMTP_SECURE') ? settings.get('SMTP_SECURE') === 'true' : port === 465,
      auth: settings.get('SMTP_USER')
        ? { user: settings.get('SMTP_USER'), pass: settings.get('SMTP_PASS') || '' }
        : undefined,
    });
  }
  return transport;
}

async function sendMail({ to, subject, html, text }) {
  if (!configured()) throw new Error('SMTP is not configured (SMTP_HOST, MAIL_FROM)');
  return getTransport().sendMail({
    from: settings.get('MAIL_FROM') || settings.get('SMTP_USER'),
    to,
    subject,
    html,
    text,
  });
}

module.exports = { configured, sendMail };
