process.env.DB_PATH = ':memory:';
process.env.MB_DELAY_MS = '0';
process.env.GENRE_LOOKUPS_PER_RUN = '3';
const test = require('node:test');
const assert = require('node:assert');

const urls = [];
let mbAnswer = (name) => ({ artists: [{ id: `mb-${name}`, name, score: 100, country: 'IN', tags: [{ name: 'Bollywood', count: 4 }, { name: 'filmi', count: 2 }] }] });
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch',
  filename: 'node-fetch',
  loaded: true,
  exports: async (url) => {
    urls.push(url);
    if (!url.includes('musicbrainz.org')) return { ok: true, status: 200, json: async () => ({ items: [] }) };
    const name = new URL(url).searchParams.get('query').replace(/^artist:"|"$/g, '');
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => mbAnswer(name) };
  },
};
const { filterTracks } = require('../helpers/playlistFilter');
const ArtistCache = require('../models/artistCacheSchema');
const { pickArtist, summarizeCache } = require('../helpers/artistGenres');

const track = (n) => ({ id: `t${n}`, name: `Song ${n}`, artists: [{ id: `a${n}`, name: `A${n}` }], album: { name: 'LP' } });

test('genres come from MusicBrainz, a few new artists per run, then from the cache', async () => {
  const user = { filters: { blockedGenres: ['filmi'] } };
  const tracks = [1, 2, 3, 4, 5].map(track);
  const out = await filterTracks(user, tracks, 'tok');
  assert.strictEqual(urls.filter((u) => u.includes('musicbrainz')).length, 3, 'limit per run');
  assert.strictEqual(out.genres.pending, 2);
  assert.strictEqual(out.blocked.length, 3, 'tagged artists are blocked, unchecked ones pass');
  assert.match(out.blocked[0].reason, /genre/);
  assert.ok(!urls.some((u) => u.includes('api.spotify.com/v1/artists/a1')), 'no Spotify genre lookup');
  urls.length = 0;
  const next = await filterTracks(user, tracks, 'tok');
  assert.strictEqual(urls.filter((u) => u.includes('musicbrainz')).length, 2, 'only the missing two');
  assert.strictEqual(next.blocked.length, 5);
  assert.strictEqual(next.genres.pending, 0);
});

test('an artist MusicBrainz does not know is remembered and does not block', async () => {
  mbAnswer = () => ({ artists: [] });
  urls.length = 0;
  const user = { filters: { blockedGenres: ['filmi'] } };
  const out = await filterTracks(user, [track(9)], 'tok');
  assert.strictEqual(out.kept.length, 1);
  const doc = (await ArtistCache.find({ artistId: 'a9' }))[0];
  assert.strictEqual(doc.genresMatched, false);
  await filterTracks(user, [track(9)], 'tok');
  assert.strictEqual(urls.filter((u) => u.includes('musicbrainz')).length, 1, 'not asked again within 14 days');
  const s = summarizeCache(await ArtistCache.find({}));
  assert.strictEqual(s.notFound, 1);
  assert.strictEqual(s.withGenres, 5);
});

test('the Indian filter uses the artist country and genre tags from MusicBrainz', async () => {
  mbAnswer = (name) => ({ artists: [{ id: 'x', name, score: 100, country: 'IN', tags: [] }] });
  const user = { filters: { regions: { indian: 'block', turkish: 'off' } } };
  const out = await filterTracks(user, [track(20)], 'tok');
  assert.strictEqual(out.kept.length, 0);
  assert.match(out.blocked[0].reason, /Indian/);
});

test('only an exact artist-name match counts', () => {
  assert.strictEqual(pickArtist([{ name: 'Other', score: 100 }], 'A'), null);
  assert.strictEqual(pickArtist([{ name: 'Ä', score: 100, id: 1 }], 'a').id, 1);
  assert.strictEqual(pickArtist([{ name: 'A', score: 60 }], 'A'), null);
});
