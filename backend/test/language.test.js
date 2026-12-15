process.env.DB_PATH = ':memory:';
process.env.MB_DELAY_MS = '0';
const test = require('node:test');
const assert = require('node:assert');

const calls = [];
const lyrics = {
  'Songa': { plainLyrics: 'Ich weiß nicht was ich tun soll wenn du nicht bei mir bist und ich immer wieder an dich denke weil du für mich die eine bist und das ist nicht nur so' },
  'Songb': { plainLyrics: 'I know that you are the one and I just can not stop thinking about you when you are not here with me baby and all the love that we had was a dream' },
  'Songi': { instrumental: true },
};
function respond(body, status = 200) {
  return Promise.resolve({ ok: status < 400, status, headers: { get: () => null }, json: async () => body });
}
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch', filename: 'node-fetch', loaded: true,
  exports: (url) => {
    calls.push(url);
    if (url.includes('lrclib.net')) {
      const name = decodeURIComponent(new URL(url).searchParams.get('track_name')).replace(/\s/g, '');
      return lyrics[name] ? respond(lyrics[name]) : respond({}, 404);
    }
    if (url.includes('musicbrainz.org')) {
      return respond({ artists: [{ name: 'Frau Müller', score: 100, country: 'AT' }] });
    }
    return respond({});
  },
};

const lang = require('../helpers/language');
const { checkTrack } = require('../helpers/trackFilter');

const mk = (id, name, artist = 'X') => ({ id, name, artists: [{ id: `a-${artist}`, name: artist }], duration_ms: 200000 });

test('detects German and English lyrics, refuses short or mixed text', () => {
  assert.strictEqual(lang.detectLanguage(lyrics.Songa.plainLyrics).lang, 'de');
  assert.strictEqual(lang.detectLanguage(lyrics.Songb.plainLyrics).lang, 'en');
  assert.strictEqual(lang.detectLanguage('la la la').lang, null);
});

test('genre and country hints', () => {
  assert.strictEqual(lang.languageFromGenres(['pop', 'german hip hop']), 'de');
  assert.strictEqual(lang.languageFromGenres(['classic schlager']), 'de');
  assert.strictEqual(lang.languageFromGenres(['indie rock']), null);
  assert.strictEqual(lang.languageFromCountry('AT'), 'de');
  assert.strictEqual(lang.languageFromCountry('XX'), null);
});

test('resolveLanguages uses lyrics, then genre, then country; caches results', async () => {
  const settings = { enabled: true, allowed: ['de'], unknown: 'keep', useLyrics: true, useMusicBrainz: true, maxLookups: 40 };
  const tracks = [mk('1', 'Song a'), mk('2', 'Song b'), mk('3', 'Song i'), mk('4', 'Unknown', 'Frau Müller'), mk('5', 'Nolyrics', 'Gen')];
  const genres = new Map([['a-Gen', ['german pop']]]);
  const r = await lang.resolveLanguages(tracks, genres, settings);
  assert.deepStrictEqual(r.get('1'), { lang: 'de', source: 'lyrics' });
  assert.deepStrictEqual(r.get('2'), { lang: 'en', source: 'lyrics' });
  assert.strictEqual(r.get('3').lang, 'instrumental');
  assert.deepStrictEqual(r.get('5'), { lang: 'de', source: 'genre' });
  assert.deepStrictEqual(r.get('4'), { lang: 'de', source: 'country' });
  const before = calls.length;
  await lang.resolveLanguages(tracks, genres, settings);
  assert.strictEqual(calls.length, before, 'second run is served from the cache');
});

test('lookup budget leaves the rest pending, never blocked', async () => {
  const settings = { enabled: true, allowed: ['de'], unknown: 'drop', useLyrics: true, useMusicBrainz: false, maxLookups: 5 };
  const tracks = Array.from({ length: 8 }, (_, i) => mk(`b${i}`, `Budget ${i}`));
  const r = await lang.resolveLanguages(tracks, new Map(), settings);
  assert.ok([...r.values()].filter((v) => v.pending).length >= 3);
  const ctx = { languages: r };
  const blocked = tracks.filter((t) => checkTrack(t, { language: settings }, ctx).blocked);
  const pending = tracks.filter((t) => r.get(t.id).pending);
  pending.forEach((t) => assert.ok(!blocked.includes(t)));
});

test('checkTrack rules: allowed list, unknown policy, instrumental', () => {
  const s = { enabled: true, allowed: ['de'], unknown: 'keep' };
  const t = mk('9', 'x');
  const run = (info, set = s) => checkTrack(t, { language: set }, { languages: new Map([['9', info]]) });
  assert.strictEqual(run({ lang: 'de', source: 'lyrics' }).blocked, false);
  assert.match(run({ lang: 'en', source: 'lyrics' }).reason, /language en/);
  assert.strictEqual(run({ lang: null }).blocked, false);
  assert.strictEqual(run({ lang: null }, { ...s, unknown: 'drop' }).blocked, true);
  assert.strictEqual(run({ lang: 'instrumental' }, { ...s, unknown: 'drop' }).blocked, false);
  assert.strictEqual(run({ lang: 'en' }, { enabled: false, allowed: ['de'] }).blocked, false);
});
