const test = require('node:test');
const assert = require('node:assert');
const { checkTrack, DEFAULT_BLOCKED_GENRES } = require('../helpers/trackFilter');

const filters = {
  blockedArtists: [{ id: 'bad', name: 'Bad Artist' }],
  blockedGenres: DEFAULT_BLOCKED_GENRES,
  blockAudiobookPatterns: true,
  maxDurationMinutes: 0,
};
const track = (over = {}) => ({
  id: 't',
  name: 'A Song',
  duration_ms: 200000,
  album: { name: 'An Album' },
  artists: [{ id: 'a1', name: 'Artist' }],
  ...over,
});

test('normal song passes', () => {
  assert.strictEqual(checkTrack(track(), filters, {}).blocked, false);
});

test('blocked artist is removed, also as a featured artist', () => {
  const t = track({ artists: [{ id: 'a1', name: 'x' }, { id: 'bad', name: 'Bad Artist' }] });
  assert.match(checkTrack(t, filters, {}).reason, /blocked artist/);
});

test('genre match ignores accents and case', () => {
  const artistGenres = new Map([['a1', ['German Horspiel']]]);
  assert.match(checkTrack(track(), filters, { artistGenres }).reason, /hörspiel/);
});

test('genre substring match', () => {
  const artistGenres = new Map([['a1', ['kinderhörspiel']]]);
  assert.strictEqual(checkTrack(track(), { ...filters, blockedGenres: ['hörspiel'] }, { artistGenres }).blocked, true);
});

test('audiobook titles and album names are caught', () => {
  for (const name of ['Kapitel 12.3 - Die Reise', 'Chapter 4', 'Folge 7: Der Fall', 'Teil 41 - Die drei', 'Track 07']) {
    assert.strictEqual(checkTrack(track({ name }), filters, {}).blocked, true, name);
  }
  assert.strictEqual(checkTrack(track({ album: { name: 'Der Prozess (Ungekürzte Lesung)' } }), filters, {}).blocked, true);
  assert.strictEqual(checkTrack(track({ album: { name: 'Das Hörbuch' } }), filters, {}).blocked, true);
});

test('real song titles with "Part" or numbers are kept', () => {
  for (const name of ['Bohemian Part 2', 'Pt. 2', '7 Years', 'Teil von mir', 'Chapter Of Love']) {
    assert.strictEqual(checkTrack(track({ name }), filters, {}).blocked, false, name);
  }
});

test('audiobook patterns can be turned off', () => {
  assert.strictEqual(checkTrack(track({ name: 'Kapitel 1' }), { ...filters, blockAudiobookPatterns: false }, {}).blocked, false);
});

test('max duration', () => {
  assert.strictEqual(checkTrack(track({ duration_ms: 11 * 60000 }), { ...filters, maxDurationMinutes: 10 }, {}).blocked, true);
});

test('AI-flagged artist ids are removed', () => {
  assert.match(checkTrack(track(), filters, { aiArtistIds: new Set(['a1']) }).reason, /AI/);
});

test('country filter by ISRC prefix: block and allow, missing ISRC kept', () => {
  const { checkCountry, countryFromIsrc, sanitizeCountry } = require('../helpers/country');
  const t = (isrc) => ({ external_ids: isrc ? { isrc } : {} });
  assert.strictEqual(countryFromIsrc(t('QMABC1234567')), 'US');
  assert.strictEqual(countryFromIsrc(t('')), null);
  const block = sanitizeCountry({ enabled: true, mode: 'block', codes: 'ru, kz,xx1' });
  assert.deepStrictEqual(block.blocked, ['RU', 'KZ']);
  assert.match(checkCountry(t('RUA011100001'), block), /excluded/);
  assert.strictEqual(checkCountry(t('DEA011100001'), block), null);
  assert.strictEqual(checkCountry(t(''), block), null);
  const allow = sanitizeCountry({ enabled: true, mode: 'allow', codes: ['DE', 'AT'] });
  assert.strictEqual(checkCountry(t('DEA011100001'), allow), null);
  assert.match(checkCountry(t('GBA011100001'), allow), /not in your list/);
  assert.strictEqual(checkCountry(t('GBA011100001'), { enabled: false, mode: 'allow', codes: ['DE'] }), null);
});

test('excluded languages work alone and with an allow list', () => {
  const { checkLanguage } = require('../helpers/language');
  const base = { enabled: true, allowed: [], blocked: ['ru'], unknown: 'drop' };
  assert.match(checkLanguage({ lang: 'ru', source: 'lyrics' }, base), /excluded/);
  assert.strictEqual(checkLanguage({ lang: 'de', source: 'lyrics' }, base), null);
  assert.strictEqual(checkLanguage({ lang: null }, base), null); // exclude-only keeps unknown
  const both = { ...base, allowed: ['de', 'en'], blocked: ['en'] };
  assert.match(checkLanguage({ lang: 'en' }, both), /excluded/);
  assert.match(checkLanguage({ lang: 'fr' }, both), /language fr/);
});
