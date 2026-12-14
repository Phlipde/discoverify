const test = require('node:test');
const assert = require('node:assert');
const { countRecentReleases, isHeuristicSuspicious, findAiFlag } = require('../helpers/aiDetector');

test('counts releases from the last 12 months', () => {
  const now = Date.parse('2026-12-14');
  const albums = [{ release_date: '2026-11-01' }, { release_date: '2026-01-01' }, { release_date: '2024-05-01' }, { release_date: '2026' }];
  assert.strictEqual(countRecentReleases(albums, now), 3);
});

test('heuristic needs no genres and many releases', () => {
  assert.strictEqual(isHeuristicSuspicious([], 20, 12), true);
  assert.strictEqual(isHeuristicSuspicious(['pop'], 20, 12), false);
  assert.strictEqual(isHeuristicSuspicious([], 3, 12), false);
});

test('finds AI-looking flags only when true', () => {
  assert.strictEqual(findAiFlag({ ai_generated: true }), true);
  assert.strictEqual(findAiFlag({ is_ai: 1 }), true);
  assert.strictEqual(findAiFlag({ ai_generated: false, title: 'ai' }), false);
  assert.strictEqual(findAiFlag({ explicit_lyrics: true, available: true }), false);
});
