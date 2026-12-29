process.env.DB_PATH = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const schema = require('../helpers/settingsSchema');
const defaults = () => require('../models/userSchema').defaultsFn();
const UserController = require('../controllers/userController');

test('every setting exists in the user defaults and has a meaning', () => {
  for (const s of schema.SETTINGS) {
    assert.ok(s.meaning && s.label, `${s.key} needs label and meaning`);
    assert.notStrictEqual(schema.defaultOf(s), undefined, `${s.key} (${s.path}) has no default`);
  }
  assert.strictEqual(new Set(schema.SETTINGS.map((s) => s.key)).size, schema.SETTINGS.length, 'unique keys');
});

test('validate: clamps numbers, rejects unknown keys and wrong types', () => {
  const { changes, errors } = schema.validate({ discovery: 250, indian: 'block', turkish: 'maybe', nope: 1, deepCuts: 'yes' });
  assert.strictEqual(changes.discovery, 100);
  assert.strictEqual(changes.indian, 'block');
  assert.ok(errors.turkish && errors.nope && errors.deepCuts);
});

test('a patch goes through the real sanitizers and keeps the rest of the user', () => {
  const user = defaults();
  const { changes } = schema.validate({ languageNever: ['es'], languageEnabled: true, deepCutsShare: 5, blockedGenres: ['salsa'] });
  const st = schema.toState(changes, user);
  const f = UserController.sanitizeFilters(st.filters, user.filters);
  const ft = UserController.sanitizeFeatures(st.features, user.features);
  assert.deepStrictEqual(f.language.blocked, ['es']);
  assert.strictEqual(f.language.enabled, true);
  assert.deepStrictEqual(f.blockedGenres, ['salsa']);
  assert.strictEqual(ft.deepCuts.share, 10, 'clamped by the real sanitizer');
  assert.strictEqual(ft.noRepeat, true);
});

test('read/describe cover the same keys', () => {
  const keys = schema.describe().map((s) => s.key).sort();
  assert.deepStrictEqual(Object.keys(schema.read(defaults())).sort(), keys);
});
