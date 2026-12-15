// Server settings editable on /admin. A value saved there wins; otherwise the
// environment variable of the same name is used, so existing Unraid templates
// keep working. Secrets are stored encrypted and never sent to the browser.
const EventEmitter = require('events');
const { getDb } = require('./db');
const secretBox = require('./secretBox');

const DEFS = [
  { key: 'CRON_SCHEDULE', group: 'Zeitplan', label: 'Cron-Zeitplan (6 Felder)', placeholder: '00 00 06 * * *' },
  { key: 'TZ', group: 'Zeitplan', label: 'Zeitzone', placeholder: 'Europe/Berlin' },
  { key: 'LASTFM_API_KEY', group: 'Quellen', label: 'Last.fm API-Key (Pro nötig)', secret: true },
  { key: 'ALLOWED_SPOTIFY_USERS', group: 'Zugang', label: 'Erlaubte Spotify-User (Komma, leer = alle)' },
  { key: 'NTFY_URL', group: 'Alerts', label: 'ntfy-URL' },
  { key: 'TELEGRAM_BOT_TOKEN', group: 'Alerts', label: 'Telegram Bot-Token', secret: true },
  { key: 'TELEGRAM_CHAT_ID', group: 'Alerts', label: 'Telegram Chat-ID' },
  { key: 'WEBHOOK_URL', group: 'Alerts', label: 'Webhook-URL', secret: true },
  { key: 'SMTP_HOST', group: 'Wochenmail', label: 'SMTP-Host' },
  { key: 'SMTP_PORT', group: 'Wochenmail', label: 'SMTP-Port', placeholder: '587' },
  { key: 'SMTP_SECURE', group: 'Wochenmail', label: 'SMTP SSL (true/false)', placeholder: 'false' },
  { key: 'SMTP_USER', group: 'Wochenmail', label: 'SMTP-Benutzer' },
  { key: 'SMTP_PASS', group: 'Wochenmail', label: 'SMTP-Passwort', secret: true },
  { key: 'MAIL_FROM', group: 'Wochenmail', label: 'Absender' },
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
