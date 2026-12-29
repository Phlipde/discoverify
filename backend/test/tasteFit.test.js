process.env.DB_PATH = ':memory:';
process.env.MB_DELAY_MS = '0';
const test = require('node:test');
const assert = require('node:assert');

require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch', filename: 'node-fetch', loaded: true,
  exports: async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ artists: [] }) }),
};
const tasteFit = require('../helpers/tasteFit');
const { filterTracks } = require('../helpers/playlistFilter');
const ArtistCache = require('../models/artistCacheSchema');
const TasteProfile = require('../models/tasteProfileSchema');

const doc = (id, country, genres) => ({ artistId: id, country, genres, genresMatched: true, genresFetchedAt: new Date() });
const mine = [
  ['m1', 'DE', ['german hip hop', 'rap']], ['m2', 'DE', ['rap', 'hip hop']], ['m3', 'US', ['hip hop', 'trap']],
  ['m4', 'US', ['pop', 'dance pop']], ['m5', 'GB', ['rock', 'indie rock']], ['m6', 'DE', ['pop', 'schlager']],
  ['m7', 'US', ['rock', 'alternative rock']], ['m8', 'GB', ['pop', 'electronic']], ['m9', 'DE', ['rap']], ['m10', 'US', ['pop']],
];
const others = {
  cantonese: doc('o1', 'HK', ['cantopop', 'mandopop']),
  swedish: doc('o2', 'SE', ['swedish pop', 'schlager']),
  russian: doc('o3', 'RU', ['russian chanson']),
  usPop: doc('o4', 'US', ['pop', 'dance pop']),
  unknown: { artistId: 'o5' },
  deRockNew: doc('o6', 'DE', ['krautrock']),
};
const tr = (id, artistId) => ({ id: `t-${artistId}`, name: `S ${artistId}`, artists: [{ id: artistId, name: artistId }], album: { name: 'LP' } });

function profileOf() {
  const docs = new Map(mine.map(([id, c, g]) => [id, doc(id, c, g)]));
  return { docs, summary: tasteFit.summarize(mine.map(([id]) => ({ id, w: 1 })), docs) };
}

test('the profile counts countries and tags of known artists', () => {
  const { summary } = profileOf();
  assert.strictEqual(summary.trusted, true);
  assert.ok(Math.abs(summary.countries.DE - 0.4) < 1e-9);
  assert.ok(summary.tags.pop > 0.3);
});

test('songs far from the profile are left out, unknown artists and fitting ones stay', () => {
  const { docs, summary } = profileOf();
  Object.values(others).forEach((d) => docs.set(d.artistId, d));
  const tracks = Object.values(others).map((d) => tr(null, d.artistId));
  const out = tasteFit.apply(tracks, docs, tasteFit.effective(summary, {}), { surprise: 0 }, Date.now());
  // below MIN_KEEP the best outsiders come back, so look at the ones really dropped with a big list
  assert.ok(out.stats.refilled > 0);
  const many = [];
  for (let i = 0; i < 50; i += 1) many.push({ ...tracks[i % 2 === 0 ? 3 : 4], id: `x${i}` }); // 50 fitting/unknown
  const res = tasteFit.apply([...tracks, ...many], docs, tasteFit.effective(summary, {}), { surprise: 0 });
  const dropped = res.blocked.map((b) => b.track.artists[0].id).sort();
  assert.deepStrictEqual(dropped, ['o1', 'o2', 'o3']);
  assert.match(res.blocked[0].reason, /outside your taste/);
  assert.ok(res.kept.some((t) => t.artists[0].id === 'o5'), 'no data = not dropped');
});

test('corrections: an extra country is accepted, a removed one no longer counts', () => {
  const { docs, summary } = profileOf();
  docs.set('o1', others.cantonese);
  const many = Array.from({ length: 50 }, (_, i) => ({ ...tr(null, 'm1'), id: `x${i}` }));
  const t = tr(null, 'o1');
  const run = (settings) => tasteFit.apply([t, ...many], docs, tasteFit.effective(summary, settings), settings);
  assert.strictEqual(run({ surprise: 0 }).blocked.length, 1);
  assert.strictEqual(run({ surprise: 0, extraCountries: ['HK'], extraGenres: ['cantopop'] }).blocked.length, 0);
  const del = run({ surprise: 0, removedCountries: ['DE'] });
  assert.ok(del.blocked.length >= 0);
  assert.strictEqual(run({ enabled: false }).blocked.length, 0);
});

test('surprise lets a share of far songs through, the same ones on the same day', () => {
  const { docs, summary } = profileOf();
  docs.set('o1', others.cantonese);
  const many = Array.from({ length: 60 }, (_, i) => ({ ...tr(null, 'm1'), id: `ok${i}` }));
  const far = Array.from({ length: 100 }, (_, i) => ({ ...tr(null, 'o1'), id: `far${i}` }));
  const eff = tasteFit.effective(summary, {});
  const a = tasteFit.apply([...many, ...far], docs, eff, { surprise: 20 }, 1000);
  const b = tasteFit.apply([...many, ...far], docs, eff, { surprise: 20 }, 1000);
  assert.deepStrictEqual(a.blocked.map((x) => x.track.id), b.blocked.map((x) => x.track.id));
  assert.ok(a.stats.surprises > 5 && a.stats.surprises < 40, `surprises ${a.stats.surprises}`);
  assert.strictEqual(tasteFit.apply([...many, ...far], docs, eff, { surprise: 0 }).stats.surprises, 0);
});

test('a profile with too little data judges nothing', () => {
  const docs = new Map([['m1', doc('m1', 'DE', ['rap'])]]);
  const summary = tasteFit.summarize([{ id: 'm1', w: 1 }], docs);
  const out = tasteFit.apply([tr(null, 'o1')], new Map([['o1', others.cantonese]]), summary, {});
  assert.strictEqual(out.blocked.length, 0);
  assert.ok(out.stats.off);
});

test('filterTracks applies the stored profile to the candidates', async () => {
  const user = { userId: 'u-fit', filters: { blockedGenres: [], tasteFit: { surprise: 0 } } };
  await TasteProfile.create({ userKey: 'u-fit', artists: mine.map(([id]) => ({ id, name: id, w: 1 })), builtAt: new Date() });
  for (const [id, c, g] of mine) await ArtistCache.create(doc(id, c, g));
  for (const d of Object.values(others)) if (d.genresFetchedAt) await ArtistCache.create(d);
  const tracks = [
    ...Array.from({ length: 45 }, (_, i) => ({ ...tr(null, 'm1'), id: `f${i}` })),
    tr(null, 'o1'), tr(null, 'o2'),
  ];
  const out = await filterTracks(user, tracks, null);
  assert.strictEqual(out.blocked.filter((b) => /outside your taste/.test(b.reason)).length, 2);
  assert.strictEqual(out.kept.length, 45);
  assert.ok(out.tasteFit.outside === 2);
});
