process.env.DB_PATH = ':memory:';
process.env.SPOTIFY_API_CLIENT_SECRET = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';
const test = require('node:test');
const assert = require('node:assert');
const UserModel = require('../models/userSchema');
const UserController = require('../controllers/userController');
const { encryptUserId } = require('../helpers/userIdCrypto');

test('user create/find/save/delete with defaults and dates', async () => {
  const u = await UserModel.create({ userId: 'enc1', refreshToken: 'r1' });
  assert.deepStrictEqual(u.playlistOptions.seeds, ['ST', 'ST', 'MT', 'MT', 'MT']);
  assert.ok(u.filters.blockedGenres.includes('hörspiel'));
  u.lastUpdated = new Date('2026-12-01T00:00:00Z');
  u.filters.blockedGenres = [];
  await u.save();
  const again = await UserModel.findOne({ userId: { $in: ['x', 'enc1'] } });
  assert.ok(again.lastUpdated instanceof Date);
  assert.deepStrictEqual(again.filters.blockedGenres, []);
  assert.strictEqual((await UserModel.findOne({ refreshToken: 'r1' })).userId, 'enc1');
  assert.strictEqual((await UserModel.find()).length, 1);
  assert.deepStrictEqual(await UserModel.deleteOne({ userId: 'enc1' }), { deletedCount: 1 });
  assert.strictEqual(await UserModel.findOne({ userId: 'enc1' }), null);
});

test('filter controller: sanitize, block, unblock, dismiss', async () => {
  await UserModel.create({ userId: encryptUserId('me'), refreshToken: 'r2', flaggedArtists: [{ id: 'x', name: 'X', reason: 'r' }] });
  let s = await UserController.updateFilters('me', { blockedGenres: [' Hörspiel ', 'hörspiel', ''], maxDurationMinutes: '-3', ai: { heuristicAction: 'nope', useDeezer: 1 } });
  assert.deepStrictEqual(s.filters.blockedGenres, ['hörspiel']);
  assert.strictEqual(s.filters.maxDurationMinutes, 0);
  assert.strictEqual(s.filters.ai.heuristicAction, 'flag');
  assert.strictEqual(s.filters.ai.useDeezer, true);
  s = await UserController.blockArtist('me', { id: 'x', name: 'X' });
  assert.deepStrictEqual(s.filters.blockedArtists, [{ id: 'x', name: 'X' }]);
  assert.strictEqual(s.flaggedArtists.length, 0);
  s = await UserController.unblockArtist('me', 'x');
  assert.strictEqual(s.filters.blockedArtists.length, 0);
});
