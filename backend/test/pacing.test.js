const test = require('node:test');
const assert = require('node:assert');

const stamps = [];
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch',
  filename: 'node-fetch',
  loaded: true,
  exports: async () => {
    stamps.push(Date.now());
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({}) };
  },
};
const limiter = require('../helpers/spotifyLimiter');

test('background calls are spaced further apart than interactive ones', async () => {
  limiter.configure({ interactive: 20, background: 120 });
  const get = () => limiter.limitedFetch('https://api.spotify.com/v1/me', {});

  stamps.length = 0;
  await Promise.all([get(), get(), get()]);
  const fast = stamps[2] - stamps[0];

  limiter.configure({ interactive: 20, background: 120 });
  stamps.length = 0;
  await limiter.runBackground(() => Promise.all([get(), get(), get()]));
  const slow = stamps[2] - stamps[0];

  assert.ok(fast >= 35, `interactive gap respected (${fast}ms)`);
  assert.ok(slow >= 220, `background gap respected (${slow}ms)`);
  assert.ok(slow > fast * 3);
  limiter.configure({ interactive: 0, background: 0 });
});

test('non-Spotify hosts are not paced', async () => {
  limiter.configure({ interactive: 500, background: 500 });
  stamps.length = 0;
  await Promise.all([1, 2, 3].map(() => limiter.limitedFetch('https://example.com/x', {})));
  assert.ok(stamps[2] - stamps[0] < 100);
  limiter.configure({ interactive: 0, background: 0 });
});
