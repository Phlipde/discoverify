const test = require('node:test');
const assert = require('node:assert');
const { buildGenreMap, familyOf } = require('../helpers/genreMap');

const DAY = 24 * 3600 * 1000;

test('familyOf folds fine-grained tags into broad families', () => {
  assert.strictEqual(familyOf('german underground rap'), 'Hip hop');
  assert.strictEqual(familyOf('black metal'), 'Metal');
  assert.strictEqual(familyOf('classic schlager'), 'Schlager / Chanson');
  assert.strictEqual(familyOf('???'), 'Other');
});

test('genre map: grid per month, new genres, blind spots', () => {
  const now = new Date(2026, 11, 15).getTime();
  const genres = new Map([
    ['A', ['indie rock', 'rock']],
    ['B', ['jazz fusion']],
    ['C', ['deep house']],
  ]);
  const rows = [];
  for (let i = 0; i < 40; i += 1) rows.push({ suggestedAt: now - (60 + i) * DAY, artists: [{ id: 'A' }] });
  rows.push({ suggestedAt: now - 3 * DAY, artists: [{ id: 'B' }] });
  rows.push({ suggestedAt: now - 2 * DAY, artists: [{ id: 'C' }] });
  rows.push({ suggestedAt: now - 2 * DAY, artists: [{ id: 'unknown' }] });
  const map = buildGenreMap({ rows, genresByArtist: genres, now });
  assert.strictEqual(map.months.length, 6);
  assert.strictEqual(map.months[5], '2026-12');
  assert.ok(map.grid.find((g) => g.family === 'Rock').total >= 40);
  assert.deepStrictEqual(map.newGenres.map((g) => g.genre).sort(), ['deep house', 'jazz fusion']);
  assert.ok(map.blindSpots.some((b) => b.family === 'Metal'));
  assert.ok(!map.blindSpots.some((b) => b.family === 'Rock'));
  assert.strictEqual(map.coverage.withGenres, 42);
  assert.strictEqual(map.coverage.total, 43);
});

test('no baseline, no "new" genres', () => {
  const now = Date.now();
  const map = buildGenreMap({
    rows: [{ suggestedAt: now - DAY, artists: [{ id: 'A' }] }],
    genresByArtist: new Map([['A', ['pop']]]),
    now,
  });
  assert.deepStrictEqual(map.newGenres, []);
  assert.deepStrictEqual(map.blindSpots, []);
});
