// The settings the AI chat may read and propose changes to. A fixed allowlist:
// anything not listed here (API keys, SMTP, allowed users, tokens, playlist and
// user ids, mail address, ListenBrainz data, server settings) is neither sent to
// Gemini nor changeable by it. Every proposed value is validated here and only
// written when the user taps "Apply" in the app (the route takes the proposal
// id, never a value from the browser). Song, artist and playlist names are data
// and can not trigger a change, because a change always needs that tap.
const crypto = require('node:crypto');
const { LANGUAGES } = require('./language');
const { THRESHOLDS } = require('./tasteFit');

const MAX_LIST = 80;
const RANGE_NOTE = 'two numbers [low, high] from 0 to 100';
const audio = (name, label) => ({
  key: name, label, type: 'range', path: ['playlistOptions', name], how: RANGE_NOTE,
});

const SPECS = [
  { key: 'discovery', label: 'Discovery (0 = artists you know, 100 = only new artists)', type: 'number', path: ['discovery'], min: 0, max: 100, how: 'number 0-100' },
  audio('acousticness', 'Acousticness range'),
  audio('danceability', 'Danceability range'),
  audio('energy', 'Energy range'),
  audio('instrumentalness', 'Instrumentalness range'),
  audio('popularity', 'Popularity range'),
  audio('valence', 'Mood (valence) range, low = sad, high = happy'),
  { key: 'blockedGenres', label: 'Blocked genres', type: 'list', path: ['filters', 'blockedGenres'], norm: (x) => String(x).trim().toLowerCase().slice(0, 40), how: '{"add": [genre names], "remove": [genre names]}' },
  { key: 'blockedLanguages', label: 'Languages left out', type: 'list', path: ['filters', 'language', 'blocked'], norm: (x) => { const c = String(x).trim().toLowerCase(); return LANGUAGES[c] ? c : ''; }, how: '{"add": [ISO 639-1 codes like "es"], "remove": [codes]}' },
  { key: 'indianMusic', label: 'Indian music', type: 'enum', path: ['filters', 'regions', 'indian'], options: ['off', 'block'], how: '"off" or "block"' },
  { key: 'turkishMusic', label: 'Turkish music', type: 'enum', path: ['filters', 'regions', 'turkish'], options: ['off', 'demote', 'block'], how: '"off", "demote" (push back) or "block"' },
  { key: 'maxDurationMinutes', label: 'Longest song in minutes (0 = no limit)', type: 'number', path: ['filters', 'maxDurationMinutes'], min: 0, max: 30, how: 'number 0-30' },
  { key: 'tasteStrictness', label: 'Taste fit strictness', type: 'enum', path: ['filters', 'tasteFit', 'strictness'], options: Object.keys(THRESHOLDS), how: Object.keys(THRESHOLDS).map((o) => `"${o}"`).join(', ') },
  { key: 'tasteSurprise', label: 'Taste fit: share of surprises (%)', type: 'number', path: ['filters', 'tasteFit', 'surprise'], min: 0, max: 50, how: 'number 0-50' },
  { key: 'deepCuts', label: 'Deep cuts (lesser-known album tracks) on', type: 'bool', path: ['features', 'deepCuts', 'enabled'], how: 'true or false' },
  { key: 'deepCutsShare', label: 'Deep cuts share of the playlist (%)', type: 'number', path: ['features', 'deepCuts', 'share'], min: 10, max: 60, how: 'number 10-60' },
  { key: 'releaseRadar', label: 'Release radar (new releases of artists you like) on', type: 'bool', path: ['features', 'releaseRadar'], how: 'true or false' },
  { key: 'noRepeat', label: 'Never suggest a song twice', type: 'bool', path: ['features', 'noRepeat'], how: 'true or false' },
  { key: 'editorWishes', label: 'Wishes for the AI editor (free text, max 500 characters)', type: 'text', path: ['features', 'aiEditor', 'wishes'], max: 500, how: 'text' },
];
const BY_KEY = new Map(SPECS.map((s) => [s.key, s]));

const getPath = (obj, path) => path.reduce((o, k) => (o == null ? undefined : o[k]), obj);
function setPath(obj, path, value) {
  let o = obj;
  path.slice(0, -1).forEach((k) => {
    if (!o[k] || typeof o[k] !== 'object') o[k] = {};
    o = o[k];
  });
  o[path[path.length - 1]] = value;
}

const num = (v, min, max) => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) throw new Error('not a number');
  return Math.max(min, Math.min(max, n));
};

/** Current value of a setting for a plain user object. */
function read(spec, obj) {
  const v = getPath(obj, spec.path);
  if (spec.type === 'list') return Array.isArray(v) ? [...v] : [];
  if (spec.type === 'range') return Array.isArray(v) ? [...v] : [0, 100];
  if (spec.type === 'text') return v || '';
  return v;
}

/** @returns the normalised new value; throws when the proposal is not valid */
function normalise(spec, raw, current) {
  switch (spec.type) {
    case 'number': return num(raw, spec.min, spec.max);
    case 'range': {
      if (!Array.isArray(raw) || raw.length !== 2) throw new Error('needs [low, high]');
      const a = num(raw[0], 0, 100);
      const b = num(raw[1], 0, 100);
      return [Math.min(a, b), Math.max(a, b)];
    }
    case 'enum': {
      const v = String(raw).toLowerCase();
      if (!spec.options.includes(v)) throw new Error(`must be one of ${spec.options.join(', ')}`);
      return v;
    }
    case 'bool':
      if (raw === true || raw === 'true') return true;
      if (raw === false || raw === 'false') return false;
      throw new Error('must be true or false');
    case 'text': return String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim().slice(0, spec.max);
    case 'list': {
      if (!raw || typeof raw !== 'object') throw new Error('needs {add, remove}');
      const list = (a) => (Array.isArray(a) ? a.map(spec.norm).filter(Boolean) : []);
      const remove = new Set(list(raw.remove));
      const next = [...new Set([...current.filter((x) => !remove.has(x)), ...list(raw.add)])];
      return next.slice(0, MAX_LIST);
    }
    default: throw new Error('unknown type');
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function show(spec, v) {
  if (spec.type === 'range') return `${v[0]} – ${v[1]}`;
  if (spec.type === 'list') return v.length ? v.join(', ') : 'none';
  if (spec.type === 'bool') return v ? 'on' : 'off';
  if (spec.type === 'text') return v || '(empty)';
  return String(v);
}

/** What Gemini is told about the current settings (names and values only). */
function describe(user) {
  const obj = user.toObject ? user.toObject() : user;
  return SPECS.map((s) => `${s.key} | ${s.label} | now: ${show(s, read(s, obj))} | value format: ${s.how}`);
}

/** Short current-values list for the editor prompt. */
function summary(user) {
  const obj = user.toObject ? user.toObject() : user;
  return SPECS.filter((s) => s.key !== 'editorWishes').map((s) => `${s.label}: ${show(s, read(s, obj))}`);
}

/**
 * Turns the changes Gemini suggested into pending proposals. Unknown keys, invalid values and
 * no-op changes are dropped.
 */
function propose(user, changes) {
  const obj = user.toObject ? user.toObject() : user;
  const out = [];
  (Array.isArray(changes) ? changes : []).slice(0, 8).forEach((c) => {
    const spec = c && BY_KEY.get(c.key);
    if (!spec || out.some((p) => p.key === spec.key)) return;
    try {
      const old = read(spec, obj);
      const value = normalise(spec, c.value, old);
      if (same(old, value)) return;
      out.push({
        id: crypto.randomBytes(6).toString('hex'),
        key: spec.key,
        label: spec.label,
        value,
        old,
        oldText: show(spec, old),
        newText: show(spec, value),
        ...(spec.type === 'list' ? { diff: [...value.filter((x) => !old.includes(x)).map((x) => `+ ${x}`), ...old.filter((x) => !value.includes(x)).map((x) => `− ${x}`)].join(', ') } : {}),
        why: String((c && c.why) || '').slice(0, 200),
        status: 'pending',
      });
    } catch (e) {
      // invalid proposal: ignored
    }
  });
  return out.slice(0, 5);
}

/** Writes one setting through the same sanitisers the settings pages use. Does not save. */
function write(user, key, value) {
  const spec = BY_KEY.get(key);
  if (!spec) throw new Error('Unknown setting');
  const UserController = require('../controllers/userController'); // lazy: it requires helpers that require us
  const obj = user.toObject();
  const v = normalise(spec, spec.type === 'list' ? { add: value, remove: read(spec, obj).filter((x) => !value.includes(x)) } : value, read(spec, obj));
  setPath(obj, spec.path, v);
  const [root] = spec.path;
  if (root === 'discovery') user.discovery = obj.discovery;
  else if (root === 'playlistOptions') user.playlistOptions = UserController.sanitizePlaylistOptions(obj.playlistOptions, obj.playlistOptions);
  else if (root === 'filters') user.filters = UserController.sanitizeFilters(obj.filters, obj.filters);
  else if (root === 'features') user.features = UserController.sanitizeFeatures(obj.features, obj.features);
  return read(spec, user.toObject());
}

module.exports = { SPECS, describe, summary, propose, write, read, normalise, BY_KEY };
