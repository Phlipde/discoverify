process.env.DB_PATH = ':memory:';
process.env.SPOTIFY_API_CLIENT_SECRET = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';
process.env.PUBLIC_URL = 'https://discoverify.example.com';
process.env.SMTP_HOST = 'smtp.example.com';
process.env.MAIL_FROM = 'discoverify@example.com';
const test = require('node:test');
const assert = require('node:assert');

const sent = [];
const nodemailer = require('nodemailer');
nodemailer.createTransport = () => ({ sendMail: async (m) => { sent.push(m); return {}; } });

const tok = require('../helpers/ratingToken');
const history = require('../helpers/historyStore');
const weeklyMail = require('../helpers/weeklyMail');
const UserModel = require('../models/userSchema');
const UserController = require('../controllers/userController');
const { encryptUserId } = require('../helpers/userIdCrypto');

test('rating tokens: valid, tampered, expired', () => {
  const t = tok.createRatingToken('me', 'tr1', 1);
  assert.deepStrictEqual({ ...tok.verifyRatingToken(t), e: 0 }, { u: 'me', t: 'tr1', r: 1, e: 0 });
  const [body, mac] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ u: 'me', t: 'tr1', r: -1, e: Date.now() + 1e9 })).toString('base64url');
  assert.strictEqual(tok.verifyRatingToken(`${forged}.${mac}`), null);
  assert.strictEqual(tok.verifyRatingToken(`${body}.x`), null);
  assert.strictEqual(tok.verifyRatingToken(t, Date.now() + tok.TTL_MS + 1000), null);
  assert.strictEqual(tok.verifyRatingToken('garbage'), null);
});

async function setup() {
  const key = encryptUserId('me');
  const user = await UserModel.create({ userId: key, refreshToken: 'r', mail: { enabled: true, address: 'a@b.de', day: new Date().getDay() } });
  const track = (id, name) => ({ id, uri: `spotify:track:${id}`, name, artists: [{ id: `ar${id}`, name: `Artist ${id}` }], album: { images: [{ url: 'big' }, { url: `https://img/${id}.jpg` }] } });
  history.record(key, 'main', [track('t1', 'Song <One>'), track('t2', 'Song Two'), track('t3', 'Rated')]);
  history.record(key, 'bonus', [track('t4', 'Bonus')]);
  user.ratings = { t3: { r: 1, at: Date.now() } };
  await user.save();
  return user;
}

test('mail lists unrated main tracks with covers and signed links, escapes HTML', async () => {
  const user = await setup();
  const m = weeklyMail.build(user);
  assert.strictEqual(m.count, 2);
  assert.match(m.html, /https:\/\/img\/t1\.jpg/);
  assert.match(m.html, /Song &lt;One&gt;/);
  assert.ok(!m.html.includes('Rated') && !m.html.includes('Bonus'));
  const links = [...m.html.matchAll(/mail\/rate\?t=([^"]+)"/g)].map((x) => tok.verifyRatingToken(x[1]));
  assert.strictEqual(links.length, 4);
  assert.deepStrictEqual(links.map((l) => l.r), [1, -1, 1, -1]);
  assert.ok(links.every((l) => l.u === 'me'));
});

test('runDue sends once, then not again within the week', async () => {
  const user = await UserModel.findOne({ refreshToken: 'r' });
  assert.strictEqual(weeklyMail.isDue(user), true);
  assert.strictEqual(await weeklyMail.runDue([user]), 1);
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].to, 'a@b.de');
  const again = await UserModel.findOne({ refreshToken: 'r' });
  assert.strictEqual(weeklyMail.isDue(again), false);
  assert.strictEqual(await weeklyMail.runDue([again]), 0);
});

test('rating through the controller records taste; mail settings are validated', async () => {
  const info = history.find(encryptUserId('me'), 't1');
  await UserController.rateTrack('me', { id: 't1', name: info.name, artists: info.artists }, 1);
  const u = await UserController.getUser('me');
  assert.strictEqual(u.ratings.t1.r, 1);
  await assert.rejects(UserController.updateMail('me', { address: 'nope' }), /Ungültige/);
  const state = await UserController.updateMail('me', { enabled: true, address: 'x@y.de', day: 3 });
  assert.deepStrictEqual({ ...state.mail, lastSentAt: null }, { enabled: true, address: 'x@y.de', day: 3, lastSentAt: null, smtpConfigured: true });
});
