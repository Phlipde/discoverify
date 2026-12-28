process.env.DB_PATH = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const { balancedOrder, mixSeeds, diversify } = require('../helpers/diversity');

const tr = (id, artist, isrc) => ({ id, artists: [{ id: artist }], external_ids: isrc ? { isrc } : undefined });

test('balancedOrder gives every seed a turn', () => {
  const out = balancedOrder([['a1', 'a2', 'a3'], ['b1', 'b2', 'b3'], ['c1', 'c2']]);
  assert.deepStrictEqual(out.slice(0, 3), ['a1', 'b1', 'c1']);
  assert.strictEqual(new Set(out).size, out.length);
});

test('balancedOrder: agreed songs come first but only a quarter of the list', () => {
  const lists = [['x', 'a1', 'a2', 'a3'], ['x', 'b1', 'b2', 'b3'], ['x', 'c1']];
  const out = balancedOrder(lists, ['z']);
  assert.strictEqual(out[0], 'x');
  assert.ok(out.includes('z'));
});

test('mixSeeds caps learned seeds and keeps own seeds', () => {
  const out = mixSeeds(['t1', 't2', 't3', 't4', 't5'], ['l1', 'l2', 'l3', 'l4']);
  assert.deepStrictEqual(out, ['l1', 'l2', 't1', 't2', 't3']);
});

test('diversify limits songs per artist and moves the rest back', () => {
  const list = [tr('1', 'A'), tr('2', 'A'), tr('3', 'A'), tr('4', 'B'), tr('5', 'C')];
  const { list: out, deferred } = diversify(list, 4, { maxPerArtist: 2 });
  assert.deepStrictEqual(out.map((t) => t.id), ['1', '2', '4', '5', '3']);
  assert.strictEqual(deferred, 1);
});

test('diversify limits one label country, ignores songs without ISRC', () => {
  const list = [tr('1', 'A', 'ES1'), tr('2', 'B', 'ES2'), tr('3', 'C', 'ES3'), tr('4', 'D', 'GB1'), tr('5', 'E')];
  const { list: out } = diversify(list, 4, { maxCountryShare: 0.5 });
  assert.deepStrictEqual(out.slice(0, 4).map((t) => t.id), ['1', '2', '4', '5']);
});
