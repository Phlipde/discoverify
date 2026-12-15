/* eslint-disable react/prop-types */
import React from 'react';
import {
  Card, Check, Field, Help,
} from '../components/ui';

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
      <Card title="Leave out languages">
        <Help>
          Uses the same best-guess detection as above, and also works on its own: songs in these
          languages are left out, everything else stays (unknown songs are kept). Selecting one
          switches the language lookup on.
        </Help>
        <div className="dd-chips">
          {languageOptions.map(([code, label]) => (
            <button
              key={code}
              type="button"
              className="dd-filterchip"
              aria-pressed={blocked.includes(code)}
              onClick={() => toggleBlocked(code)}
            >
              {label}
            </button>
          ))}
        </div>
      </Card>

      <Card title="Label country">
        <Check
          checked={country.enabled}
          onChange={(v) => setCountry({ enabled: v })}
          title="Filter by label country"
          desc="Uses the first two letters of the song’s ISRC: the country where the recording was registered, usually the label’s, not the artist’s or the language. Rough. Songs without an ISRC are never filtered."
        />
        {country.enabled ? (
          <div className="dd-grid-2" style={{ marginTop: 'var(--dd-s3)' }}>
            <Field label="Mode">
              <select className="dd-select" value={country.mode} onChange={(e) => setCountry({ mode: e.target.value })}>
                <option value="block">Leave out these countries</option>
                <option value="allow">Only these countries</option>
              </select>
            </Field>
            <Field label="Countries" hint="Two-letter codes, comma separated, e.g. DE, AT, CH, US, GB.">
              <input
                className="dd-input"
                type="text"
                value={(country.codes || []).join(', ')}
                onChange={(e) => setCountry({ codes: e.target.value.split(/[\s,;]+/).filter(Boolean) })}
              />
            </Field>
          </div>
        ) : null}
      </Card>
    </>
  );
}
