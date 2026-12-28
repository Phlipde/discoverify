process.env.DB_PATH = ':memory:';
process.env.GEMINI_DAILY_BUDGET = '0'; // the budget has its own tests at the end
process.env.SPOTIFY_API_CLIENT_SECRET = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';
const test = require('node:test');
const assert = require('node:assert');

const calls = [];
let reply;
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch', filename: 'node-fetch', loaded: true,
  exports: async (url, opts) => {
    calls.push({ url, body: JSON.parse(opts.body) });
    return { ok: (reply.status || 200) < 400, status: reply.status || 200, headers: { get: () => null }, json: async () => reply.body };
  },
};
const settings = require('../helpers/settings');
const aiEditor = require('../helpers/aiEditor');
const aiChat = require('../helpers/aiChat');

const tracks = Array.from({ length: 40 }, (_, i) => ({ id: `t${i + 1}`, name: `Song ${i + 1}`, artists: [{ name: `Art ${i + 1}` }] }));
const user = (id, wishes = 'no schlager') => ({ userId: id, ratings: {}, filters: {}, features: { aiEditor: { enabled: true, wishes } } });
const wrap = (obj) => ({ candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }] });

test('parseAnswer keeps only valid unique numbers and rejects thin answers', () => {
  const ok = aiEditor.parseAnswer(wrap({ theme: 'Night drive', keep: [3, 3, 1, 99, 'x', 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], removed: [{ n: 20, why: 'schlager' }, { n: 3, why: 'kept' }, { n: 500, why: 'bad' }] }), 40);
  assert.deepStrictEqual(ok.keep.slice(0, 3), [3, 1, 2]);
  assert.deepStrictEqual(ok.removed, [{ n: 20, why: 'schlager' }]);
  assert.strictEqual(ok.theme, 'Night drive');
  assert.throws(() => aiEditor.parseAnswer(wrap({ keep: [1, 2] }), 40), /only 2/);
  assert.throws(() => aiEditor.parseAnswer(wrap('not json'), 40), /valid JSON/);
});

test('without a key the list stays as it is and no request is sent', async () => {
  delete process.env.GEMINI_API_KEY;
  const r = await aiEditor.edit(user('e0'), tracks, { size: 30, userKey: 'e0' });
  assert.strictEqual(r.list, tracks);
  assert.strictEqual(r.entry.status, 'fallback');
  assert.strictEqual(calls.length, 0);
  assert.strictEqual(aiEditor.history('e0')[0].status, 'fallback');
});

test('editor reorders, moves removed songs to the back, sends one request, logs it', async () => {
  settings.update({ GEMINI_API_KEY: 'k' });
  const keep = [5, 4, 3, 2, 1, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  reply = { body: wrap({ theme: 'Calm indie', keep, removed: [{ n: 16, why: 'Spanish pop' }] }) };
  const r = await aiEditor.edit(user('e1'), tracks, { size: 30, userKey: 'e1' });
  assert.strictEqual(calls.length, 1);
  assert.match(calls[0].body.contents[0].parts[0].text, /no schlager/);
  assert.match(calls[0].body.contents[0].parts[0].text, /^1 \| Song 1 - Art 1$/m);
  assert.deepStrictEqual(r.list.slice(0, 5).map((t) => t.id), ['t5', 't4', 't3', 't2', 't1']);
  assert.strictEqual(r.list.length, 40);
  assert.notStrictEqual(r.list[16].id, 't16'); // removed song not in the first 30
  const h = aiEditor.history('e1');
  assert.strictEqual(h[0].theme, 'Calm indie');
  assert.strictEqual(h[0].removed[0].why, 'Spanish pop');
});

test('invalid answer and HTTP errors fall back to the normal list', async () => {
  reply = { body: wrap({ keep: [1, 2] }) };
  let r = await aiEditor.edit(user('e2'), tracks, { size: 30, userKey: 'e2' });
  assert.strictEqual(r.list, tracks);
  assert.match(r.entry.error, /only 2/);
  reply = { status: 429, body: { error: { message: 'quota' } } };
  r = await aiEditor.edit(user('e2'), tracks, { size: 30, userKey: 'e2' });
  assert.strictEqual(r.list, tracks);
  assert.match(r.entry.error, /quota/);
});

test('editor stops after its daily limit without sending a request', async () => {
  reply = { body: wrap({ theme: 't', keep: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], removed: [] }) };
  for (let i = 0; i < 3; i += 1) await aiEditor.edit(user('e3'), tracks, { size: 30, userKey: 'e3' });
  const before = calls.length;
  const r = await aiEditor.edit(user('e3'), tracks, { size: 30, userKey: 'e3' });
  assert.strictEqual(calls.length, before);
  assert.match(r.entry.error, /Daily limit/);
});

test('chat: context holds the log and earlier messages, own limit, editor runs untouched', async () => {
  reply = { body: wrap({ theme: 'Warm folk', keep: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], removed: [{ n: 30, why: 'too loud' }] }) };
  await aiEditor.edit(user('c1', 'warm'), tracks, { size: 30, userKey: 'c1' });
  reply = { body: wrap('Song 30 was too loud for the theme.') };
  const q1 = await aiChat.ask(user('c1'), 'c1', 'Why was song 30 removed?');
  const sys = calls[calls.length - 1].body.systemInstruction.parts[0].text;
  assert.match(sys, /Warm folk/);
  assert.match(sys, /Song 30 - Art 30 \(too loud\)/);
  assert.strictEqual(q1.messages.length, 2);
  await aiChat.ask(user('c1'), 'c1', 'And song 29?');
  const sent = calls[calls.length - 1].body.contents;
  assert.deepStrictEqual(sent.map((c) => c.role), ['user', 'model', 'user']);
  assert.strictEqual(require('../helpers/usage').count('c1', 'aiEditor'), 1);
  assert.strictEqual(require('../helpers/usage').count('c1', 'aiChat'), 2);
  for (let i = 0; i < 6; i += 1) await aiChat.ask(user('c1'), 'c1', 'more');
  const before = calls.length;
  await assert.rejects(() => aiChat.ask(user('c1'), 'c1', 'one too many'), /Daily limit/);
  assert.strictEqual(calls.length, before);
  assert.ok(aiChat.messages('c1').length <= aiChat.MAX_MESSAGES);
  aiChat.reset('c1');
  assert.strictEqual(aiChat.messages('c1').length, 0);
});

test('a failed chat request gives the use back', async () => {
  reply = { status: 500, body: { error: { message: 'boom' } } };
  await assert.rejects(() => aiChat.ask(user('c2'), 'c2', 'hi'), /boom/);
  assert.strictEqual(require('../helpers/usage').count('c2', 'aiChat'), 0);
  assert.strictEqual(aiChat.messages('c2').length, 0);
});

test('shared Gemini budget: chat keeps the daily run its requests, counts per Pacific day', async () => {
  const budget = require('../helpers/geminiBudget');
  const before = budget.status().used;
  settings.update({ GEMINI_DAILY_BUDGET: String(before + 6) });
  reply = { body: wrap('ok') };
  const u = { userId: 'b1', ratings: {}, filters: {}, features: {} };
  // 4 chat questions fit (6 - 2 reserved), the 5th is refused without a request
  for (let i = 0; i < 4; i += 1) await aiChat.ask(u, 'b1', 'hi');
  const n = calls.length;
  await assert.rejects(() => aiChat.ask(u, 'b1', 'more'), /kept for the daily update/);
  assert.strictEqual(calls.length, n);
  assert.strictEqual(require('../helpers/usage').count('b1', 'aiChat'), 4); // the refused one was given back
  // the daily run may still use the reserve
  reply = { body: wrap({ theme: 't', keep: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], removed: [] }) };
  const r = await aiEditor.edit(user('b2'), tracks, { size: 30, userKey: 'b2' });
  assert.strictEqual(r.entry.status, 'ok');
  assert.ok(budget.status().used > before);
  // Google resets at midnight Pacific: 07:59 UTC and 08:01 UTC (winter) are different quota days
  assert.notStrictEqual(budget.quotaDay(Date.UTC(2026, 11, 28, 7, 59)), budget.quotaDay(Date.UTC(2026, 11, 28, 8, 1)));
  settings.update({ GEMINI_DAILY_BUDGET: '' });
});
