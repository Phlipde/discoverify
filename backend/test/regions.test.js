process.env.DB_PATH = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const { applyRegions, detect, sanitizeRegions } = require('../helpers/regions');

const tr = (id, name, artist, isrc) => ({ id, name, artists: [{ id: `a-${artist}`, name: artist }], external_ids: isrc ? { isrc } : undefined });

test('real playlist cases are recognised', () => {
  assert.strictEqual(detect(tr('1', 'Jarra Jarra (From "Valmiki")', 'Mickey J Meyer')).region, 'indian');
  assert.strictEqual(detect(tr('2', 'Meenu (From "Sankranthiki Vasthunam")', 'Bheems Ceciroleo', 'INS012345678')).region, 'indian');
  for (const a of ['Arjan Dhillon', 'Karan Aujla', 'Badshah']) {
    assert.strictEqual(detect(tr('3', 'Some Song', a, 'GBABC1234567')).region, 'indian', a);
  }
  assert.strictEqual(detect(tr('4', 'Dil Perişanım', 'Someone')).region, 'turkish');
  assert.strictEqual(detect(tr('5', 'नाम', 'X')).region, 'indian');
});

test('western songs and Disney film songs are left alone', () => {
  assert.strictEqual(detect(tr('1', 'Let It Go (From "Frozen")', 'Idina Menzel', 'USWD11300001')), null);
  assert.strictEqual(detect(tr('2', 'Blinding Lights', 'The Weeknd', 'USUG11904206')), null);
  assert.strictEqual(detect(tr('3', 'Über den Wolken', 'Reinhard Mey', 'DEABC1234567')), null);
});

test('indian is blocked, turkish is demoted to the end, same artist follows', () => {
  const list = [
    tr('1', 'Song A', 'Band', 'US1'),
    tr('2', 'Dil Perişanım', 'Singer', 'TR1'),
    tr('3', 'Other', 'Singer', 'US2'),
    tr('4', 'Song B', 'Newcomer', 'IN1'),
    tr('5', 'Hidden', 'Newcomer', 'GB1'),
    tr('6', 'Song C', 'Band2', 'US3'),
  ];
  const r = applyRegions(list, { indian: 'block', turkish: 'demote' });
  assert.deepStrictEqual(r.kept.map((t) => t.id), ['1', '6', '2', '3']);
  assert.deepStrictEqual(r.blocked.map((b) => b.track.id), ['4', '5']);
  assert.match(r.blocked[1].reason, /same artist/);
  assert.strictEqual(r.demoted, 2);
});

test('off changes nothing; sanitize only allows known values', () => {
  const list = [tr('1', 'Dil Perişanım', 'X')];
  assert.strictEqual(applyRegions(list, { indian: 'off', turkish: 'off' }).kept, list);
  assert.deepStrictEqual(sanitizeRegions({ indian: 'bogus', turkish: 'block' }), { indian: 'off', turkish: 'block' });
  assert.strictEqual(applyRegions(list, { turkish: 'block' }).blocked.length, 1);
});
