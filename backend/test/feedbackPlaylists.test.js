process.env.DB_PATH = ':memory:';
process.env.SPOTIFY_API_CLIENT_SECRET = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';
const test = require('node:test');
const assert = require('node:assert');
const feedback = require('../helpers/feedbackPlaylists');
const UserController = require('../controllers/userController');

const trk = (id, artist) => ({ id, name: id, type: 'track', artists: [{ id: artist, name: artist }] });

function fakeHelper(lists) {
  const created = [];
  return {
    created,
    async createNamedPlaylist(name) {
      created.push(name);
      return { id: name === 'Mehr davon' ? 'UP' : 'DOWN' };
    },
    async getGenericFetch(url) {
      const id = url.match(/playlists\/([^/]+)\/items/)[1];
      if (!lists[id]) return { error: { status: 404 } };
      return { items: lists[id].map((t) => ({ item: t })) };
    },
  };
}

const newUser = () => ({ ratings: {}, taste: undefined, feedback: undefined });

test('creates both playlists, learns from them once, down wins', async () => {
  const lists = { UP: [trk('a', 'A'), trk('both', 'B')], DOWN: [trk('x', 'X'), trk('both', 'B')] };
  const h = fakeHelper(lists);
  const user = newUser();
  const s = await feedback.sync(user, 'tok', h, UserController);
  assert.deepStrictEqual(h.created, ['Mehr davon', 'Nie wieder']);
  assert.deepStrictEqual([s.newUp, s.newDown], [1, 2]);
  assert.strictEqual(user.ratings.a.r, 1);
  assert.strictEqual(user.ratings.x.r, -1);
  assert.strictEqual(user.ratings.both.r, -1);
  assert.ok(user.taste.artistScores.A > 0);
  assert.ok(user.taste.artistScores.X < 0);

  // second run: nothing new, no scores doubled, no new playlists
  const before = JSON.stringify(user.taste.artistScores);
  const s2 = await feedback.sync(user, 'tok', h, UserController);
  assert.deepStrictEqual([s2.newUp, s2.newDown], [0, 0]);
  assert.strictEqual(JSON.stringify(user.taste.artistScores), before);
  assert.strictEqual(h.created.length, 2);
});

test('a thumb changed in the app is not overwritten by the old playlist entry', async () => {
  const h = fakeHelper({ UP: [trk('a', 'A')], DOWN: [] });
  const user = newUser();
  await feedback.sync(user, 'tok', h, UserController);
  UserController.applyRatingTo(user, trk('a', 'A'), 0); // removed in the app
  await feedback.sync(user, 'tok', h, UserController);
  assert.strictEqual(user.ratings.a, undefined);
});

test('a song moved to the other playlist is re-rated', async () => {
  const lists = { UP: [trk('a', 'A')], DOWN: [] };
  const h = fakeHelper(lists);
  const user = newUser();
  await feedback.sync(user, 'tok', h, UserController);
  lists.UP = [];
  lists.DOWN = [trk('a', 'A')];
  await feedback.sync(user, 'tok', h, UserController);
  assert.strictEqual(user.ratings.a.r, -1);
});

test('a deleted playlist is recreated', async () => {
  const lists = { UP: [], DOWN: [] };
  const h = fakeHelper(lists);
  const user = newUser();
  await feedback.sync(user, 'tok', h, UserController);
  delete lists.UP;
  const h2 = fakeHelper({ UP: [], DOWN: [] });
  user.feedback.upId = 'GONE';
  await feedback.sync(user, 'tok', h2, UserController);
  assert.deepStrictEqual(h2.created, ['Mehr davon']);
});
