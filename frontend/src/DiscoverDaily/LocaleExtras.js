import React from 'react';

const box = {
  background: '#181818',
  borderRadius: 8,
  padding: '16px 20px',
  marginBottom: 16,
  color: '#fff',
  textAlign: 'left',
};
const small = { color: '#b3b3b3', fontSize: 13 };

/**
 * Two extras next to the language box: leave certain languages out, and filter
 * by the label country in the ISRC. Kept separate from Filters.js.
 */
export default function LocaleExtras({ filters, set, languageOptions }) {
  const lang = filters.language || { enabled: false, allowed: [], blocked: [], unknown: 'keep' };
  const blocked = lang.blocked || [];
  const toggleBlocked = (code) => {
    const next = blocked.includes(code) ? blocked.filter((c) => c !== code) : [...blocked, code];
    // language checks only run while the language filter is on
    set({ language: { ...lang, blocked: next, enabled: next.length ? true : lang.enabled } });
  };

  const country = filters.country || { enabled: false, mode: 'block', codes: [] };
  const setCountry = (patch) => set({ country: { ...country, ...patch } });

  return (
    <>
      <div style={box}>
        <h4>Leave out languages</h4>
        <p style={small}>
          Works with the same best-guess detection as above, and also on its own: songs in these languages are left out,
          everything else stays (unknown songs are kept). Selecting one switches the language lookup on.
        </p>
        <div style={{ margin: '8px 0' }}>
          {languageOptions.map(([code, label]) => (
            <label key={code} style={{ display: 'inline-block', marginRight: 14 }}>
              <input type="checkbox" checked={blocked.includes(code)} onChange={() => toggleBlocked(code)} /> {label}
            </label>
          ))}
        </div>
      </div>

      <div style={box}>
        <h4>Label country</h4>
        <p style={small}>
          Uses the first two letters of the song&apos;s ISRC code. That is the country where the recording was
          registered, usually the label&apos;s, not the artist&apos;s and not the language, so treat it as rough. Songs
          without an ISRC are never filtered. Use two-letter codes, e.g. DE, AT, CH, US, GB.
        </p>
        <label style={{ display: 'block' }}>
          <input type="checkbox" checked={country.enabled} onChange={(e) => setCountry({ enabled: e.target.checked })} />{' '}
          Filter by label country
        </label>
        {country.enabled ? (
          <>
            <label style={{ display: 'block', marginTop: 8 }}>
              <select value={country.mode} onChange={(e) => setCountry({ mode: e.target.value })}>
                <option value="block">Leave out these countries</option>
                <option value="allow">Only these countries</option>
              </select>
            </label>
            <label style={{ display: 'block', marginTop: 8 }}>
              Countries (comma separated){' '}
              <input
                type="text"
                value={(country.codes || []).join(', ')}
                onChange={(e) => setCountry({ codes: e.target.value.split(/[\s,;]+/).filter(Boolean) })}
                style={{ width: 220 }}
              />
            </label>
          </>
        ) : null}
      </div>
    </>
  );
}
