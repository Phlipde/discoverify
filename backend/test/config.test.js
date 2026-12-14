const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const path = require('node:path');

test('config.js carries client id and public origin, and forwards other origins', async (t) => {
  const port = 18000 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'app.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(port),
      DB_PATH: ':memory:',
      ENABLE_CRON: 'false',
      SPOTIFY_API_CLIENT_ID: 'cid',
      SPOTIFY_API_CLIENT_SECRET: 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=',
      PUBLIC_URL: 'https://discoverify.example.com/',
    },
    stdio: 'ignore',
  });
  t.after(() => child.kill());
  let body;
  for (let i = 0; i < 50 && !body; i += 1) {
    await new Promise((r) => setTimeout(r, 100));
    body = await globalThis.fetch(`http://127.0.0.1:${port}/config.js`).then((r) => r.text()).catch(() => null);
  }
  assert.ok(body, 'server did not start');
  const window = { location: { origin: 'http://192.168.178.200:8081', pathname: '/login', search: '?x=1', replace(u) { this.to = u; } } };
  new Function('window', body)(window);
  assert.deepStrictEqual(window.DISCOVERIFY_CONFIG, { clientId: 'cid', publicUrl: 'https://discoverify.example.com' });
  assert.strictEqual(window.location.to, 'https://discoverify.example.com/login?x=1');

  const same = { location: { origin: 'https://discoverify.example.com', pathname: '/', search: '', replace(u) { this.to = u; } } };
  new Function('window', body)(same);
  assert.strictEqual(same.location.to, undefined);
});
