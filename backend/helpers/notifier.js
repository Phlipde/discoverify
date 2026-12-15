// Tells you when the daily run fails. Configure any of:
//   NTFY_URL            e.g. https://ntfy.sh/my-secret-topic (or your own ntfy)
//   TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID
//   WEBHOOK_URL         receives JSON { title, message }
const fetch = require('node-fetch');
const logger = require('./logger');
const settings = require('./settings');

function channels() {
  const list = [];
  if (settings.get('NTFY_URL')) list.push('ntfy');
  if (settings.get('TELEGRAM_BOT_TOKEN') && settings.get('TELEGRAM_CHAT_ID')) list.push('telegram');
  if (settings.get('WEBHOOK_URL')) list.push('webhook');
  return list;
}

async function send(name, fn) {
  try {
    const res = await fn();
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return true;
  } catch (err) {
    logger.warn({ event: 'notify_failed', channel: name, err: err.message }, 'Notification failed');
    return false;
  }
}

async function notify(title, message) {
  const jobs = [];
  if (settings.get('NTFY_URL')) {
    jobs.push(
      send('ntfy', () =>
        fetch(settings.get('NTFY_URL'), {
          method: 'POST',
          // ntfy reads RFC 2047 encoded headers, so umlauts survive
          headers: { Title: `=?UTF-8?B?${Buffer.from(title).toString('base64')}?=`, Tags: 'musical_note' },
          body: message,
          timeout: 10000,
        })
      )
    );
  }
  if (settings.get('TELEGRAM_BOT_TOKEN') && settings.get('TELEGRAM_CHAT_ID')) {
    jobs.push(
      send('telegram', () =>
        fetch(`https://api.telegram.org/bot${settings.get('TELEGRAM_BOT_TOKEN')}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: settings.get('TELEGRAM_CHAT_ID'),
            text: `${title}\n${message}`,
          }),
          timeout: 10000,
        })
      )
    );
  }
  if (settings.get('WEBHOOK_URL')) {
    jobs.push(
      send('webhook', () =>
        fetch(settings.get('WEBHOOK_URL'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, message }),
          timeout: 10000,
        })
      )
    );
  }
  const results = await Promise.all(jobs);
  return { channels: channels(), sent: results.filter(Boolean).length };
}

module.exports = { notify, channels };
