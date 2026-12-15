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

const { detectLanguage, countryFromIsrc, codeList } = require('../helpers/localeGuess');

test('language guess: scripts and stopwords, unknown stays null', () => {
  assert.strictEqual(detectLanguage('Звезда по имени Солнце'), 'ru');
  assert.strictEqual(detectLanguage('君の名は'), 'ja');
  assert.strictEqual(detectLanguage('사랑해'), 'ko');
  assert.strictEqual(detectLanguage('我爱你'), 'zh');
  assert.strictEqual(detectLanguage('I love you and the night'), 'en');
  assert.strictEqual(detectLanguage('Ich liebe dich und die Nacht'), 'de');
  assert.strictEqual(detectLanguage('Mi amor, la noche y el corazón'), 'es');
  assert.strictEqual(detectLanguage('Mon amour et la nuit'), 'fr');
  assert.strictEqual(detectLanguage('Il mio amore non è qui'), 'it');
  assert.strictEqual(detectLanguage('Meu amor não volta'), 'pt');
  assert.strictEqual(detectLanguage('Xyzzy'), null);
});

test('country from ISRC prefix', () => {
  assert.strictEqual(countryFromIsrc({ external_ids: { isrc: 'deabc2100001' } }), 'DE');
  assert.strictEqual(countryFromIsrc({ external_ids: { isrc: 'QMABC2100001' } }), 'US');
  assert.strictEqual(countryFromIsrc({}), null);
  assert.deepStrictEqual(codeList('de, AT;xx1', true), ['DE', 'AT']);
});

test('country and language filters: only / not / off, unknown passes', () => {
  const ru = track({ name: 'Звезда', external_ids: { isrc: 'RUABC2100001' } });
  const de = track({ name: 'Ich und du', external_ids: { isrc: 'DEABC2100001' } });
  const bare = track({ name: 'Xyzzy' });
  const f = (over) => ({ ...filters, ...over });

  assert.strictEqual(checkTrack(ru, f({}), {}).blocked, false);
  assert.strictEqual(checkTrack(ru, f({ country: { mode: 'off', list: ['RU'] } }), {}).blocked, false);
  assert.strictEqual(checkTrack(ru, f({ country: { mode: 'not', list: ['RU'] } }), {}).reason, 'Land: RU');
  assert.strictEqual(checkTrack(de, f({ country: { mode: 'only', list: ['DE', 'AT'] } }), {}).blocked, false);
  assert.strictEqual(checkTrack(ru, f({ country: { mode: 'only', list: ['DE'] } }), {}).reason, 'Land: RU');
  assert.strictEqual(checkTrack(bare, f({ country: { mode: 'only', list: ['DE'] } }), {}).blocked, false);

  assert.strictEqual(checkTrack(ru, f({ language: { mode: 'not', list: ['ru'] } }), {}).reason, 'Sprache: ru');
  assert.strictEqual(checkTrack(ru, f({ language: { mode: 'only', list: ['de'] } }), {}).reason, 'Sprache: ru');
  assert.strictEqual(checkTrack(de, f({ language: { mode: 'only', list: ['de'] } }), {}).blocked, false);
  assert.strictEqual(checkTrack(bare, f({ language: { mode: 'only', list: ['de'] } }), {}).blocked, false);
});
