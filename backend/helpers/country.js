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
  const c = { enabled: false, mode: 'block', codes: [], ...current, ...input };
  return {
    enabled: !!c.enabled,
    mode: c.mode === 'allow' ? 'allow' : 'block',
    codes: cleanCodes(c.codes),
  };
}

/** @returns {string|null} reason when the track is filtered out */
function checkCountry(track, settings) {
  if (!settings || !settings.enabled || !(settings.codes || []).length) return null;
  const country = countryFromIsrc(track);
  if (!country) return null;
  const listed = settings.codes.includes(country);
  if (settings.mode === 'allow') return listed ? null : `label country ${country} (not in your list)`;
  return listed ? `label country ${country} excluded` : null;
}

module.exports = { countryFromIsrc, sanitizeCountry, checkCountry, cleanCodes };
