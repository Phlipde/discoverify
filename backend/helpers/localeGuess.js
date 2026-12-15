// Best-effort guesses for where a track comes from and which language it is
// sung in. Both are heuristics and can be wrong; tracks we cannot judge
// (no ISRC, unknown language) are never blocked.

// ISRC prefixes that are not plain ISO country codes.
const ISRC_ALIASES = { QM: 'US', QZ: 'US', QT: 'US', CB: 'CA', GX: 'GB' };

function countryFromIsrc(track) {
  const isrc = String((track && track.external_ids && track.external_ids.isrc) || '')
    .trim()
    .toUpperCase();
  const prefix = isrc.slice(0, 2);
  if (!/^[A-Z]{2}$/.test(prefix)) return null;
  return ISRC_ALIASES[prefix] || prefix;
}

// [regex, code]; first script with the most letters wins. Kana beats Han.
const SCRIPTS = [
  [/[Ѐ-ӿ]/g, 'ru'],
  [/[぀-ヿ]/g, 'ja'],
  [/[가-힯ᄀ-ᇿ]/g, 'ko'],
  [/[一-鿿]/g, 'zh'],
  [/[؀-ۿݐ-ݿ]/g, 'ar'],
  [/[ऀ-ॿ]/g, 'hi'],
  [/[฀-๿]/g, 'th'],
  [/[֐-׿]/g, 'he'],
  [/[Ͱ-Ͽ]/g, 'el'],
];

// Short, fairly distinctive function words. Deliberately small.
const STOPWORDS = {
  en: 'the and you your with for are was not but this that love my me we baby night heart',
  de: 'der die das und ist nicht ich du wir mit für ein eine zu auf von dem den nacht liebe herz mein',
  es: 'el los las y es no yo tú con por para una un del que mi amor corazón noche vida',
  fr: 'le les des et est pas je tu nous avec pour une un du que mon amour coeur nuit sur dans',
  it: 'il gli e è non io tu noi con per una un che mio amore cuore notte della sono',
  pt: 'o os as e é não eu você nós com para uma um que meu amor coração noite do da isso',
};
const WORDS = Object.fromEntries(
  Object.entries(STOPWORDS).map(([k, v]) => [k, new Set(v.split(' '))])
);
// Letters that nearly give a language away.
const HINTS = [
  [/ß/, 'de'],
  [/[ñ¿¡]/, 'es'],
  [/[ãõ]/, 'pt'],
];

function detectLanguage(text) {
  const s = String(text || '').toLowerCase();
  let best = null;
  let bestCount = 0;
  SCRIPTS.forEach(([re, code]) => {
    const n = (s.match(re) || []).length;
    if (n > bestCount) {
      best = code;
      bestCount = n;
    }
  });
  if (best) return best;

  const words = s.match(/[\p{L}']+/gu) || [];
  const score = {};
  Object.keys(WORDS).forEach((k) => {
    score[k] = words.filter((w) => WORDS[k].has(w)).length;
  });
  HINTS.forEach(([re, k]) => {
    if (re.test(s)) score[k] += 2;
  });
  const ranked = Object.entries(score).sort((a, b) => b[1] - a[1]);
  if (ranked[0][1] > 0 && ranked[0][1] > ranked[1][1]) return ranked[0][0];
  return null;
}

function languageOf(track) {
  const artists = ((track && track.artists) || []).map((a) => a.name).join(' ');
  return detectLanguage(`${(track && track.name) || ''} ${artists}`);
}

/** Lower/upper-case, comma/space separated or array -> clean list of codes. */
function codeList(input, upper) {
  const arr = Array.isArray(input) ? input : String(input || '').split(/[\s,;]+/);
  const out = arr
    .map((x) => String(x).trim())
    .filter((x) => /^[A-Za-z]{2}$/.test(x))
    .map((x) => (upper ? x.toUpperCase() : x.toLowerCase()));
  return [...new Set(out)];
}

/** Returns a reason string if the rule blocks the code, otherwise null. */
function applyRule(rule, code) {
  if (!rule || !rule.list || !rule.list.length || !code) return null;
  if (rule.mode === 'only' && !rule.list.includes(code)) return code;
  if (rule.mode === 'not' && rule.list.includes(code)) return code;
  return null;
}

module.exports = {
  countryFromIsrc,
  detectLanguage,
  languageOf,
  codeList,
  applyRule,
};
