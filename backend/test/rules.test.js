process.env.DB_PATH = ':memory:';
process.env.MB_DELAY_MS = '0';
const test = require('node:test');
const assert = require('node:assert');

let mbTags = [{ name: 'Bollywood', count: 4 }];
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch',
  filename: 'node-fetch',
  loaded: true,
  exports: async (url) => {
    if (!url.includes('musicbrainz.org')) return { ok: true, status: 200, json: async () => ({ items: [] }) };
    const name = new URL(url).searchParams.get('query').replace(/^artist:"|"$/g, '');
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ artists: [{ id: `mb-${name}`, name, score: 100, country: 'IN', tags: mbTags }] }) };
  },
};
const rules = require('../helpers/rules');
const { checkTrack } = require('../helpers/trackFilter');
const { filterTracks } = require('../helpers/playlistFilter');
const UserController = require('../controllers/userController');

const t = (id, artistId, extra = {}) => ({ id, name: `Song ${id}`, artists: [{ id: artistId, name: `Artist ${artistId}` }], album: { name: 'LP' }, ...extra });
const genres = (obj) => new Map(Object.entries(obj));

test('old saved settings are read as the new shape, nothing is lost', () => {
  const f = rules.normalize({
    blockedGenres: ['pop'],
    country: { enabled: true, mode: 'allow', codes: ['DE', 'AT'] },
    language: { enabled: true, allowed: ['de'], blocked: ['ru'] },
    tasteFit: { enabled: true, extraGenres: ['cantopop'], extraCountries: ['SE'] },
  });
  assert.deepStrictEqual(f.country, { enabled: true, blocked: [], allowed: ['DE', 'AT'], exclusive: true });
  assert.strictEqual(f.language.exclusive, true, 'an old allow list meant "only these"');
  assert.deepStrictEqual(f.allow.genres, ['cantopop']);
  assert.deepStrictEqual(f.allow.artistCountries, ['SE']);
  assert.deepStrictEqual(f.tasteFit.extraGenres, []);
  assert.deepStrictEqual(rules.normalize(f), f, 'idempotent');
  const block = rules.normalize({ country: { enabled: true, mode: 'block', codes: ['RU'] } });
  assert.deepStrictEqual(block.country, { enabled: true, blocked: ['RU'], allowed: [], exclusive: false });
});

test('an always-artist beats a blocked genre, language and label country', () => {
  const f = {
    blockedGenres: ['pop'],
    allow: { artists: [{ id: 'fav', name: 'Fav' }] },
    country: { enabled: true, blocked: ['GB'] },
    language: { enabled: true, blocked: ['es'], allowed: [] },
  };
  const ctx = { artistGenres: genres({ fav: ['pop'], other: ['pop'] }), languages: new Map([['1', { lang: 'es', source: 'lyrics' }], ['2', { lang: 'es', source: 'lyrics' }]]) };
  const gb = { external_ids: { isrc: 'GBABC1234567' } };
  assert.strictEqual(checkTrack(t('1', 'fav', gb), f, ctx).blocked, false);
  assert.strictEqual(checkTrack(t('1', 'fav', gb), f, ctx).exempt, true);
  assert.strictEqual(checkTrack(t('2', 'other', gb), f, ctx).blocked, true);
});

test('never-artist wins, and a thumbs-free audiobook pattern still applies to always-artists', () => {
  const f = { blockedArtists: [{ id: 'x', name: 'X' }], allow: { artists: [{ id: 'fav', name: 'Fav' }] } };
  assert.match(checkTrack(t('1', 'x'), f).reason, /blocked artist/);
  const book = { ...t('2', 'fav'), name: 'Kapitel 3' };
  assert.match(checkTrack(book, f).reason, /audiobook/);
});

test('the more specific genre wins: always "indie pop" beats never "pop", never "hard rock" beats always "rock"', () => {
  const ctx = { artistGenres: genres({ a: ['indie pop'], b: ['hard rock'] }) };
  const f1 = { blockedGenres: ['pop'], allow: { genres: ['indie pop'] } };
  assert.strictEqual(checkTrack(t('1', 'a'), f1, ctx).blocked, false);
  const f2 = { blockedGenres: ['hard rock'], allow: { genres: ['rock'] } };
  assert.strictEqual(checkTrack(t('2', 'b'), f2, ctx).blocked, true);
  const f3 = { blockedGenres: ['pop'], allow: { genres: ['rock'] } };
  assert.strictEqual(checkTrack(t('3', 'a'), f3, ctx).blocked, true, 'an unrelated always-genre does not help');
});

test('an always-language is not "only these" unless that is switched on', () => {
  const info = (lang) => new Map([['1', { lang, source: 'lyrics' }]]);
  const soft = { language: { enabled: true, allowed: ['de'], exclusive: false, blocked: [] } };
  assert.strictEqual(checkTrack(t('1', 'a'), soft, { languages: info('fr') }).blocked, false);
  assert.strictEqual(checkTrack(t('1', 'a'), soft, { languages: info('de') }).exempt, true);
  const only = { language: { enabled: true, allowed: ['de'], exclusive: true, blocked: [] } };
  assert.strictEqual(checkTrack(t('1', 'a'), only, { languages: info('fr') }).blocked, true);
  assert.strictEqual(checkTrack(t('1', 'a'), only, { languages: info('de') }).blocked, false);
});

test('always-artists skip the music-style filter, others do not', async () => {
  mbTags = [{ name: 'Bollywood', count: 4 }];
  const user = { filters: { regions: { indian: 'block', turkish: 'off' }, allow: { artists: [{ id: 'keep1', name: 'Keep' }] } } };
  const out = await filterTracks(user, [t('1', 'keep1'), t('2', 'drop1')], 'tok');
  assert.deepStrictEqual(out.kept.map((x) => x.id), ['1']);
  assert.match(out.blocked[0].reason, /Indian/);
});

test('saving: a name is never blocked and allowed at once (never wins a tie)', () => {
  const cur = rules.normalize({});
  const s = UserController.sanitizeFilters({
    blockedArtists: [{ id: 'a', name: 'A' }],
    allow: { artists: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], genres: ['Indie Pop', 'pop'] },
    blockedGenres: ['pop'],
    language: { enabled: true, allowed: ['de', 'en'], blocked: ['en'] },
    country: { enabled: true, blocked: ['ru'], allowed: ['RU', 'de'], exclusive: true },
  }, cur);
  assert.deepStrictEqual(s.allow.artists.map((a) => a.id), ['b']);
  assert.deepStrictEqual(s.allow.genres, ['indie pop']);
  assert.deepStrictEqual(s.language.allowed, ['de']);
  assert.deepStrictEqual(s.language.blocked, ['en']);
  assert.deepStrictEqual(s.country.blocked, ['RU']);
  assert.deepStrictEqual(s.country.allowed, ['DE']);
});
