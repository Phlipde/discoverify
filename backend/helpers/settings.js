// Server settings editable on /admin. A value saved there wins; otherwise the
// environment variable of the same name is used, so existing Unraid templates
// keep working. Secrets are stored encrypted and never sent to the browser.
const EventEmitter = require('events');
const { getDb } = require('./db');
const secretBox = require('./secretBox');

const DEFS = [
  { key: 'CRON_SCHEDULE', group: 'Schedule', label: 'Cron schedule (6 fields)', placeholder: '00 00 06 * * *' },
  { key: 'TZ', group: 'Schedule', label: 'Time zone', placeholder: 'Europe/Berlin' },
  { key: 'LASTFM_API_KEY', group: 'Sources', label: 'Last.fm API key (needs Pro)', secret: true },
  { key: 'ALLOWED_SPOTIFY_USERS', group: 'Access', label: 'Allowed Spotify users (comma separated, empty = everyone)' },
  { key: 'GEMINI_API_KEY', group: 'AI', label: 'Gemini API key (song explanations)', secret: true },
  { key: 'GEMINI_MODEL', group: 'AI', label: 'Gemini model', placeholder: 'gemini-3.5-flash-lite' },
  { key: 'GEMINI_DAILY_BUDGET', group: 'AI', label: 'Gemini requests per day for the whole app (see AI Studio quota)', placeholder: '20' },
  { key: 'NTFY_URL', group: 'Alerts', label: 'ntfy URL' },
  { key: 'TELEGRAM_BOT_TOKEN', group: 'Alerts', label: 'Telegram bot token', secret: true },
  { key: 'TELEGRAM_CHAT_ID', group: 'Alerts', label: 'Telegram chat ID' },
  { key: 'WEBHOOK_URL', group: 'Alerts', label: 'Webhook URL', secret: true },
  { key: 'HEARTBEAT_URL', group: 'Alerts', label: 'Heartbeat URL (pinged after each good run, e.g. healthchecks.io)', secret: true },
  { key: 'SMTP_HOST', group: 'Weekly mail', label: 'SMTP host' },
  { key: 'SMTP_PORT', group: 'Weekly mail', label: 'SMTP port', placeholder: '587' },
  { key: 'SMTP_SECURE', group: 'Weekly mail', label: 'SMTP SSL (true/false)', placeholder: 'false' },
  { key: 'SMTP_USER', group: 'Weekly mail', label: 'SMTP user' },
  { key: 'SMTP_PASS', group: 'Weekly mail', label: 'SMTP password', secret: true },
  { key: 'MAIL_FROM', group: 'Weekly mail', label: 'Sender address' },
];
const BY_KEY = new Map(DEFS.map((d) => [d.key, d]));

const events = new EventEmitter();
let ready = false;
function db() {
  const conn = getDb();
  if (!ready) {
    conn.exec('CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    ready = true;
  }
  return conn;
}

function stored(key) {
  const row = db().prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
  if (!row) return '';
  const def = BY_KEY.get(key);
  return def && def.secret ? secretBox.open(row.value) : row.value;
}

/** Effective value: saved setting, else env variable, else ''. */
function get(key) {
  const v = stored(key);
  return v !== '' ? v : process.env[key] || '';
}

/** Admin view: never includes secret values, only whether one is set. */
function describe() {
  return DEFS.map((d) => {
    const saved = stored(d.key);
    const effective = get(d.key);
    return {
      key: d.key,
      group: d.group,
      label: d.label,
      placeholder: d.placeholder || '',
      secret: !!d.secret,
      source: saved !== '' ? 'admin' : effective ? 'env' : 'unset',
      isSet: effective !== '',
      value: d.secret ? '' : effective,
    };
  });
}

/**
 * @param {Object<string,string|null>} values  key -> new value; '' or null
 *   removes the saved value (falls back to env). A secret sent as undefined is
 *   left alone, which lets the form keep a password without re-sending it.
 */
function update(values) {
  const changed = [];
  for (const [key, raw] of Object.entries(values || {})) {
    const def = BY_KEY.get(key);
    if (!def || raw === undefined) continue;
    const value = raw === null ? '' : String(raw).trim();
    if (value === '') {
      db().prepare('DELETE FROM app_settings WHERE key = ?').run(key);
    } else {
      db()
        .prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .run(key, def.secret ? secretBox.seal(value) : value);
    }
    changed.push(key);
  }
  if (changed.length) events.emit('change', changed);
  return changed;
}

module.exports = { get, describe, update, events, DEFS };
