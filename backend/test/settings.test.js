process.env.DB_PATH = ':memory:';
process.env.SPOTIFY_API_CLIENT_SECRET = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';
const test = require('node:test');
const assert = require('node:assert');
const settings = require('../helpers/settings');
const { getDb } = require('../helpers/db');

test('admin value beats env, empty falls back to env', () => {
  process.env.NTFY_URL = 'https://env.example/topic';
  assert.strictEqual(settings.get('NTFY_URL'), 'https://env.example/topic');
  settings.update({ NTFY_URL: 'https://admin.example/t' });
  assert.strictEqual(settings.get('NTFY_URL'), 'https://admin.example/t');
  settings.update({ NTFY_URL: '' });
  assert.strictEqual(settings.get('NTFY_URL'), 'https://env.example/topic');
});

test('secrets are encrypted at rest and never described in plain', () => {
  settings.update({ SMTP_PASS: 'hunter2' });
  assert.strictEqual(settings.get('SMTP_PASS'), 'hunter2');
  const raw = getDb().prepare("SELECT value FROM app_settings WHERE key='SMTP_PASS'").get().value;
  assert.ok(!raw.includes('hunter2'));
  const d = settings.describe().find((x) => x.key === 'SMTP_PASS');
  assert.strictEqual(d.value, '');
  assert.strictEqual(d.isSet, true);
  assert.strictEqual(d.source, 'admin');
  // undefined leaves a secret untouched, unknown keys are ignored
  settings.update({ SMTP_PASS: undefined, NOT_A_SETTING: 'x' });
  assert.strictEqual(settings.get('SMTP_PASS'), 'hunter2');
});

test('change event fires with the changed keys', () => {
  let seen = null;
  settings.events.once('change', (k) => { seen = k; });
  settings.update({ CRON_SCHEDULE: '0 0 5 * * *' });
  assert.deepStrictEqual(seen, ['CRON_SCHEDULE']);
});
