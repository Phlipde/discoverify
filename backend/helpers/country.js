// Country filter from the ISRC prefix. The first two letters of an ISRC are
// where the recording was registered, i.e. usually the label's country, not
// the artist's or the language. It is a rough signal; tracks without an ISRC
// are never blocked.
const ISRC_ALIASES = { QM: 'US', QZ: 'US', QT: 'US', CB: 'CA', GX: 'GB', FX: 'FR' };

function countryFromIsrc(track) {
  const isrc = String((track && track.external_ids && track.external_ids.isrc) || '')
    .trim()
    .toUpperCase();
  const prefix = isrc.slice(0, 2);
  if (!/^[A-Z]{2}$/.test(prefix)) return null;
  return ISRC_ALIASES[prefix] || prefix;
}

function cleanCodes(list) {
  return [
    ...new Set(
      (Array.isArray(list) ? list : String(list || '').split(/[\s,;]+/))
        .map((c) => String(c).trim().toUpperCase())
        .filter((c) => /^[A-Z]{2}$/.test(c))
    ),
  ];
}

function sanitizeCountry(input, current = {}) {
  const { normalizeCountry } = require('./rules');
  const base = normalizeCountry(current);
  const oldShape = input && ('codes' in input || 'mode' in input);
  const inp = oldShape
    ? normalizeCountry({ enabled: base.enabled, ...input })
    : normalizeCountry({ ...base, ...(input || {}) });
  // a code is never both: "never" wins a tie
  const allowed = inp.allowed.filter((c) => !inp.blocked.includes(c));
  return {
    enabled: !!inp.enabled,
    blocked: inp.blocked,
    allowed,
    exclusive: !!inp.exclusive && allowed.length > 0,
  };
}

/** @returns {string|null} reason when the track is filtered out */
function checkCountry(track, settings) {
  const { normalizeCountry } = require('./rules');
  const s = normalizeCountry(settings);
  if (!s.enabled || (!s.blocked.length && !(s.exclusive && s.allowed.length))) return null;
  const country = countryFromIsrc(track);
  if (!country) return null;
  if (s.blocked.includes(country)) return `label country ${country} excluded`;
  if (s.exclusive && s.allowed.length && !s.allowed.includes(country)) return `label country ${country} (not in your list)`;
  return null;
}

/** True when the label country is on the "always keep" list. */
function countryAllowed(track, settings) {
  const { normalizeCountry } = require('./rules');
  const s = normalizeCountry(settings);
  const country = countryFromIsrc(track);
  return !!(s.enabled && country && s.allowed.includes(country));
}

module.exports = {
  countryFromIsrc, sanitizeCountry, checkCountry, countryAllowed, cleanCodes,
};
