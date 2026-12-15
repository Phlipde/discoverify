// SMTP sending for the weekly mail. Configured only through env variables.
const nodemailer = require('nodemailer');

function configured() {
  return !!(process.env.SMTP_HOST && (process.env.MAIL_FROM || process.env.SMTP_USER));
}

let transport = null;
function getTransport() {
  if (!transport) {
    const port = Number(process.env.SMTP_PORT) || 587;
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' }
        : undefined,
    });
  }
  return transport;
}

async function sendMail({ to, subject, html, text }) {
  if (!configured()) throw new Error('SMTP is not configured (SMTP_HOST, MAIL_FROM)');
  return getTransport().sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to,
    subject,
    html,
    text,
  });
}

module.exports = { configured, sendMail };
