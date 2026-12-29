// One definition of every playlist setting: key, meaning, kind, allowed values,
// default, and whether it is a hard rule ("never"/"always") or a soft preference.
// The settings UI, the validation and the AI editor all read this list.
//
// `path` is where the value lives on the user (dot path). Values are always
// cleaned by the real sanitizers (UserController.sanitizeFilters / sanitizeFeatures),
// so this file only describes, routes and pre-checks; it never stores anything itself.
//
// kind: bool | int | enum | text | list (strings) | artists ([{id,name}])
// strength: 'hard' (never / always: a rule) or 'soft' (a preference that can lose)
// ai: 'write' = the AI may propose a change (user taps to accept), 'read' = AI may only
//     see it. Secrets, tokens and admin settings are not listed at all.

const defaults = () => require('../models/userSchema').defaultsFn();

const S = [
  // ---- rules: never / always ----
  { key: 'blockedArtists', group: 'filters', path: 'filters.blockedArtists', kind: 'artists', strength: 'hard', label: 'Never: artists', meaning: 'Songs by these artists are always left out.' },
  { key: 'allowArtists', group: 'filters', path: 'filters.allow.artists', kind: 'artists', strength: 'hard', label: 'Always: artists', meaning: 'Songs by these artists are kept even if a genre, language, country or taste rule would remove them. Only a thumbs-down, audiobook or length rule still applies.' },
  { key: 'blockedGenres', group: 'filters', path: 'filters.blockedGenres', kind: 'list', strength: 'hard', label: 'Never: genre words', meaning: 'A song is left out if one of the artist\'s genres contains one of these words.' },
  { key: 'allowGenres', group: 'filters', path: 'filters.allow.genres', kind: 'list', strength: 'hard', label: 'Always: genre words', meaning: 'Kept despite softer rules. Beats a "never" genre only when it is more specific ("indie pop" beats "pop"). Never means "only these".' },
  { key: 'languageEnabled', group: 'filters', path: 'filters.language.enabled', kind: 'bool', strength: 'hard', label: 'Language rules on', meaning: 'Switch for the language lists below.' },
  { key: 'languageNever', group: 'filters', path: 'filters.language.blocked', kind: 'list', strength: 'hard', label: 'Never: languages', meaning: 'Two-letter codes (de, en, es...). Songs detected in these are left out.' },
  { key: 'languageAlways', group: 'filters', path: 'filters.language.allowed', kind: 'list', strength: 'hard', label: 'Always: languages', meaning: 'Two-letter codes. Kept despite style and taste rules. Only these, if "only these" is on.' },
  { key: 'languageExclusive', group: 'filters', path: 'filters.language.exclusive', kind: 'bool', strength: 'hard', label: 'Only these languages', meaning: 'Leave out every language that is not in the always list.', default: false },
  { key: 'countryEnabled', group: 'filters', path: 'filters.country.enabled', kind: 'bool', strength: 'hard', label: 'Label country rules on', meaning: 'Switch for the label-country lists below (country of the record label, from the ISRC).' },
  { key: 'countryNever', group: 'filters', path: 'filters.country.blocked', kind: 'list', strength: 'hard', label: 'Never: label countries', meaning: 'Two-letter country codes.' },
  { key: 'countryAlways', group: 'filters', path: 'filters.country.allowed', kind: 'list', strength: 'hard', label: 'Always: label countries', meaning: 'Two-letter country codes. Only these, if "only these" is on.' },
  { key: 'countryExclusive', group: 'filters', path: 'filters.country.exclusive', kind: 'bool', strength: 'hard', label: 'Only these label countries', meaning: 'Leave out every label country that is not in the always list.', default: false },
  { key: 'indian', group: 'filters', path: 'filters.regions.indian', kind: 'enum', values: ['off', 'block'], strength: 'hard', label: 'Indian music', meaning: '"block" = never (Bollywood, filmi, Indian artists).' },
  { key: 'turkish', group: 'filters', path: 'filters.regions.turkish', kind: 'enum', values: ['off', 'demote', 'block'], strength: 'hard', label: 'Turkish music', meaning: '"demote" = only if nothing else fits, "block" = never.' },
  { key: 'blockAudiobooks', group: 'filters', path: 'filters.blockAudiobookPatterns', kind: 'bool', strength: 'hard', label: 'Leave out audiobooks', meaning: 'Titles like "Kapitel 3", "Folge 12", "Hörspiel".' },
  { key: 'maxDurationMinutes', group: 'filters', path: 'filters.maxDurationMinutes', kind: 'int', min: 0, max: 60, strength: 'hard', label: 'Longest song (minutes)', meaning: '0 = no limit.' },
  // ---- soft preferences ----
  { key: 'tasteEnabled', group: 'filters', path: 'filters.tasteFit.enabled', kind: 'bool', strength: 'soft', label: 'Fits your taste', meaning: 'Pushes songs far from your usual languages, countries and genres out of the list. Artists without data only fill gaps.' },
  { key: 'tasteStrictness', group: 'filters', path: 'filters.tasteFit.strictness', kind: 'enum', values: ['loose', 'normal', 'strict'], strength: 'soft', label: 'Taste strictness', meaning: 'How far from your taste a song may be.' },
  { key: 'tasteSurprise', group: 'filters', path: 'filters.tasteFit.surprise', kind: 'int', min: 0, max: 50, strength: 'soft', label: 'Surprise share (%)', meaning: 'Share of songs allowed to ignore the taste check.' },
  { key: 'discovery', group: 'mix', path: 'discovery', kind: 'int', min: 0, max: 100, strength: 'soft', label: 'Discovery', meaning: '0 = artists you know, 100 = only new artists.' },
  { key: 'deepCuts', group: 'mix', path: 'features.deepCuts.enabled', kind: 'bool', strength: 'soft', label: 'Deep cuts', meaning: 'Lesser-known album tracks of artists you like.' },
  { key: 'deepCutsShare', group: 'mix', path: 'features.deepCuts.share', kind: 'int', min: 10, max: 60, strength: 'soft', label: 'Deep cuts share (%)', meaning: 'Share of the playlist.' },
  { key: 'releaseRadar', group: 'mix', path: 'features.releaseRadar', kind: 'bool', strength: 'soft', label: 'Release radar', meaning: 'New releases of artists you like get a slot.' },
  { key: 'mix', group: 'mix', path: 'features.dailyMix.enabled', kind: 'bool', strength: 'soft', label: 'Daily mix', meaning: 'Build the list from several sources instead of top artists only.' },
  { key: 'mixSavedShare', group: 'mix', path: 'features.dailyMix.savedShare', kind: 'int', min: 10, max: 60, strength: 'soft', label: 'Saved songs share (%)', meaning: 'Share taken from your saved playlists.' },
  // ---- learning ----
  { key: 'noRepeat', group: 'learning', path: 'features.noRepeat', kind: 'bool', strength: 'hard', label: 'Never repeat a song', meaning: 'A song is not suggested twice.' },
  { key: 'learning', group: 'learning', path: 'features.learning', kind: 'bool', strength: 'soft', label: 'Learn from plays and likes', meaning: 'Plays, thumbs and skips change what gets suggested.' },
  { key: 'feedbackPlaylists', group: 'learning', path: 'features.feedbackPlaylists', kind: 'bool', strength: 'soft', label: 'Feedback playlists', meaning: 'Songs you drop in the "more"/"never again" Spotify playlists count as thumbs.' },
  { key: 'mixWeighting', group: 'learning', path: 'features.dailyMix.weighting', kind: 'bool', strength: 'soft', label: 'Weight sources by results', meaning: 'Sources whose songs you like get more slots.' },
  { key: 'mixHistory', group: 'learning', path: 'features.dailyMix.useHistory', kind: 'bool', strength: 'soft', label: 'Use listening history', meaning: 'Imported or synced history feeds the mix.' },
  // ---- Gemini ----
  { key: 'geminiCurator', group: 'ai', path: 'features.geminiCurator.enabled', kind: 'bool', strength: 'soft', label: 'Gemini suggestions', meaning: 'Gemini adds extra song ideas (uses the daily Gemini budget).' },
  { key: 'geminiCount', group: 'ai', path: 'features.geminiCurator.count', kind: 'int', min: 10, max: 50, strength: 'soft', label: 'Gemini suggestions: count', meaning: 'How many songs Gemini suggests.' },
  { key: 'aiEditor', group: 'ai', path: 'features.aiEditor.enabled', kind: 'bool', strength: 'soft', label: 'AI editor', meaning: 'Gemini reviews the final list, picks, orders and gives a theme.' },
  { key: 'aiWishes', group: 'ai', path: 'features.aiEditor.wishes', kind: 'text', max: 500, strength: 'soft', label: 'AI editor wishes', meaning: 'Free text, max 500 characters.' },
].map((s) => ({ ai: 'write', ...s }));

const get = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
const setIn = (obj, path, value) => {
  const keys = path.split('.');
  const last = keys.pop();
  let o = obj;
  for (const k of keys) {
    if (!o[k] || typeof o[k] !== 'object') o[k] = {};
    o = o[k];
  }
  o[last] = value;
};

const byKey = Object.fromEntries(S.map((s) => [s.key, s]));

/** Schema default of a setting, read from the real user defaults. */
function defaultOf(s) {
  const v = get(defaults(), s.path);
  if (v !== undefined) return v;
  // features the user document only creates when saved: their own sanitizer knows the default
  if (s.path.startsWith('features.dailyMix.')) return get({ features: { dailyMix: require('./dailyMix').sanitize({}) } }, s.path);
  if (s.path === 'features.feedbackPlaylists') return false;
  return undefined;
}

/** Pre-check of one value; returns { ok, value } or { ok:false, error }. The sanitizers still run afterwards. */
function check(s, v) {
  switch (s.kind) {
    case 'bool':
      return typeof v === 'boolean' ? { ok: true, value: v } : { ok: false, error: 'must be true or false' };
    case 'int': {
      const n = Number(v);
      if (!Number.isFinite(n)) return { ok: false, error: 'must be a number' };
      return { ok: true, value: Math.max(s.min, Math.min(s.max, Math.round(n))) };
    }
    case 'enum':
      return s.values.includes(v) ? { ok: true, value: v } : { ok: false, error: `must be one of ${s.values.join(', ')}` };
    case 'text':
      return typeof v === 'string' ? { ok: true, value: v.slice(0, s.max || 500) } : { ok: false, error: 'must be text' };
    case 'list':
      return Array.isArray(v) && v.every((x) => typeof x === 'string')
        ? { ok: true, value: v.slice(0, 200) }
        : { ok: false, error: 'must be a list of words' };
    case 'artists':
      return Array.isArray(v) && v.every((x) => x && typeof x.id === 'string' && typeof x.name === 'string')
        ? { ok: true, value: v.slice(0, 500).map((x) => ({ id: x.id, name: x.name })) }
        : { ok: false, error: 'must be a list of { id, name }' };
    default:
      return { ok: false, error: 'unknown kind' };
  }
}

/** The list for the UI and the AI: no values, only definitions. */
function describe() {
  return S.map((s) => ({
    key: s.key,
    group: s.group,
    label: s.label,
    meaning: s.meaning,
    kind: s.kind,
    values: s.values,
    min: s.min,
    max: s.max,
    strength: s.strength,
    default: defaultOf(s),
    ai: s.ai,
  }));
}

/** Current values by key, read from a user's saved state. */
function read(user) {
  const obj = user && user.toObject ? user.toObject() : user || {};
  return Object.fromEntries(S.map((s) => [s.key, get(obj, s.path)]));
}

/**
 * Validate a patch { key: value }. Returns { changes: {path: value}, errors: {key: msg} }.
 * Unknown keys are errors (the AI cannot invent settings).
 */
function validate(patch, { forAi = false } = {}) {
  const changes = {};
  const errors = {};
  for (const [key, v] of Object.entries(patch || {})) {
    const s = byKey[key];
    if (!s) {
      errors[key] = 'unknown setting';
      continue;
    }
    if (forAi && s.ai !== 'write') {
      errors[key] = 'not changeable by the AI';
      continue;
    }
    const r = check(s, v);
    if (!r.ok) errors[key] = r.error;
    else changes[key] = r.value;
  }
  return { changes, errors };
}

/** Build { filters, features, discovery } partials from validated changes, to hand to the real sanitizers. */
function toState(changes, current) {
  const base = JSON.parse(JSON.stringify({
    filters: (current && current.filters) || {},
    features: (current && current.features) || {},
    discovery: current && current.discovery,
  }));
  for (const [key, v] of Object.entries(changes)) setIn(base, byKey[key].path, v);
  return base;
}

module.exports = { SETTINGS: S, describe, read, validate, toState, defaultOf, byKey };
