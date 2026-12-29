// Allow and block rules in one model.
//
// Every list in the filters is either a "never" list (the song is left out) or
// an "always" list (the song is kept even when a softer rule would drop it).
// "Always" never means "only these": only the languages and label countries
// have an explicit extra switch, `exclusive`, that leaves everything else out.
//
// Which rule wins (the more specific one):
//   1. a thumbs down on the song, audiobook patterns and the length limit
//      always apply
//   2. artist:  never = left out; always = kept despite every rule below
//   3. genre:   never = left out; always = kept despite every rule below, and
//               beats a never-genre that is less specific (its text contains
//               the never word, e.g. always "indie pop" beats never "pop")
//   4. language / label country: never = left out, always = kept despite the
//      music-style and taste rules below; "only these" leaves out the rest
//   5. music styles (Indian, Turkish) and "fits your taste": the softest
//
// Old saved settings are read into this shape on the fly (normalize), so
// nothing that was switched on is lost.
const { cleanCodes } = require('./country');

const union = (a, b) => [...new Set([...(a || []), ...(b || [])])];
const lowerWords = (l, max = 60) =>
  [...new Set((Array.isArray(l) ? l : []).map((g) => String(g).trim().toLowerCase()).filter(Boolean))].slice(0, max);
const normText = (text) =>
  String(text || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').trim();

function normalizeCountry(c) {
  const x = c || {};
  if (Array.isArray(x.blocked) || Array.isArray(x.allowed)) {
    return {
      enabled: !!x.enabled,
      blocked: cleanCodes(x.blocked),
      allowed: cleanCodes(x.allowed),
      exclusive: x.exclusive === undefined ? cleanCodes(x.allowed).length > 0 : !!x.exclusive,
    };
  }
  // old shape: { enabled, mode: 'block' | 'allow', codes }
  const codes = cleanCodes(x.codes);
  return x.mode === 'allow'
    ? { enabled: !!x.enabled, blocked: [], allowed: codes, exclusive: codes.length > 0 }
    : { enabled: !!x.enabled, blocked: codes, allowed: [], exclusive: false };
}

function normalizeLanguage(l) {
  const x = l || {};
  const allowed = Array.isArray(x.allowed) ? x.allowed : [];
  return { ...x, exclusive: x.exclusive === undefined ? allowed.length > 0 : !!x.exclusive };
}

/** The filters in the current shape. Pure and idempotent. */
function normalize(raw) {
  const f = { ...(raw || {}) };
  const allow = {
    artists: [], genres: [], artistCountries: [], ...(f.allow || {}),
  };
  const tf = { ...(f.tasteFit || {}) };
  if ((tf.extraGenres || []).length) {
    allow.genres = union(allow.genres, tf.extraGenres);
    tf.extraGenres = [];
  }
  if ((tf.extraCountries || []).length) {
    allow.artistCountries = union(allow.artistCountries, tf.extraCountries);
    tf.extraCountries = [];
  }
  const blockedIds = new Set((f.blockedArtists || []).map((a) => a && a.id));
  allow.artists = (allow.artists || [])
    .filter((a) => a && typeof a.id === 'string' && !blockedIds.has(a.id))
    .map((a) => ({ id: a.id, name: String(a.name || a.id) }));
  const never = new Set(lowerWords(f.blockedGenres, 200));
  allow.genres = lowerWords(allow.genres).filter((g) => !never.has(g));
  allow.artistCountries = cleanCodes(allow.artistCountries);
  const language = normalizeLanguage(f.language);
  if (Array.isArray(language.blocked) && Array.isArray(language.allowed)) {
    // one language is never both: "never" wins a tie
    language.allowed = language.allowed.filter((c) => !language.blocked.includes(c));
  }
  return {
    ...f, allow, tasteFit: tf, country: normalizeCountry(f.country), language,
  };
}

const artistIds = (track) => (track.artists || []).map((a) => a.id).filter(Boolean);

/** Does one of the track's artists have an "always" rule? */
function artistAllowed(track, allow) {
  const ids = new Set(((allow && allow.artists) || []).map((a) => a.id));
  return artistIds(track).some((id) => ids.has(id));
}

/** First "always" genre that matches one of the genre tags, or null. */
function allowedGenreHit(genres, allowGenres) {
  const tags = (genres || []).map(normText);
  for (const g of allowGenres || []) {
    const needle = normText(g);
    if (needle && tags.some((t) => t.includes(needle))) return g;
  }
  return null;
}

/**
 * A never-genre hit is overruled when an always-genre also matches and is at
 * least as specific (contains the never word).
 */
function genreOverruled(neverWord, genres, allowGenres) {
  const n = normText(neverWord);
  const tags = (genres || []).map(normText);
  return (allowGenres || []).some((g) => {
    const a = normText(g);
    return a && a.includes(n) && tags.some((t) => t.includes(a));
  });
}

module.exports = {
  normalize, normalizeCountry, normalizeLanguage, artistAllowed, allowedGenreHit, genreOverruled, union, lowerWords,
};
