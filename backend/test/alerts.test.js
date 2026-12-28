process.env.DB_PATH = ':memory:';
process.env.SPOTIFY_API_CLIENT_SECRET = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';
process.env.NTFY_URL = 'https://ntfy.example/t';
const test = require('node:test');
const assert = require('node:assert');

const sent = [];
const nodeFetch = require('node-fetch');
require.cache[require.resolve('node-fetch')].exports = async (url, opts) => {
  sent.push({ url, opts });
  return { ok: true, status: 200 };
};
void nodeFetch;

const alerts = require('../helpers/alerts');
const { pickCluster } = require('../helpers/seedCluster');
const H = 3600 * 1000;

test('same problem alerts once, again after the cooldown or after clear', async () => {
  sent.length = 0;
  const t0 = 1_000_000_000_000;
  assert.strictEqual(await alerts.raise('a', 'T', 'M', { now: t0 }), true);
  assert.strictEqual(await alerts.raise('a', 'T', 'M', { now: t0 + H }), false);
  assert.strictEqual(await alerts.raise('b', 'T', 'M', { now: t0 + H }), true);
  assert.strictEqual(await alerts.raise('a', 'T', 'M', { now: t0 + 4 * 24 * H }), true);
  alerts.clear('a');
  assert.strictEqual(await alerts.raise('a', 'T', 'M', { now: t0 + 4 * 24 * H + 1 }), true);
  assert.strictEqual(sent.length, 4);
});

test('overdue watchdog: quiet on a fresh install and after a good run, alerts once when a day is missed', async () => {
  sent.length = 0;
  const t0 = 2_000_000_000_000;
  assert.strictEqual(await alerts.checkOverdue(24 * H, { now: t0 }), false); // fresh install
  alerts.markRunStarted(t0);
  assert.strictEqual(await alerts.checkOverdue(24 * H, { now: t0 + 24 * H }), false); // next run due, within grace
  assert.strictEqual(await alerts.checkOverdue(24 * H, { now: t0 + 26 * H }), true);
  assert.strictEqual(await alerts.checkOverdue(24 * H, { now: t0 + 27 * H }), false); // no repeat
  assert.strictEqual(sent.length, 1);
  alerts.markRunStarted(t0 + 30 * H); // run happened, alert state resets
  assert.strictEqual(await alerts.checkOverdue(24 * H, { now: t0 + 31 * H }), false);
  assert.strictEqual(await alerts.checkOverdue(24 * H, { now: t0 + 60 * H }), true);
});

test('missing audio features: one alert per day, none when features exist', async () => {
  sent.length = 0;
  const pool = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const none = async () => null;
  assert.deepStrictEqual(await pickCluster(pool, 5, { getFeatures: none }), []);
  assert.deepStrictEqual(await pickCluster(pool, 5, { getFeatures: none }), []);
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(sent.filter((s) => s.url === 'https://ntfy.example/t').length, 1);

  sent.length = 0;
  const f = async (id) => ({ energy: pool.indexOf(id) / 10, valence: 0.5, danceability: 0.5, acousticness: 0.5, tempo: 120 });
  const ok = await pickCluster(pool, 5, { getFeatures: f });
  assert.strictEqual(ok.length, 5);
  assert.strictEqual(sent.length, 0);
  // fixed -> a later outage alerts again
  assert.deepStrictEqual(await pickCluster(pool, 5, { getFeatures: none }), []);
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(sent.length, 1);
});
