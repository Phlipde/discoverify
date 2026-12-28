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

  const regions = filters.regions || { indian: 'off', turkish: 'off' };
  const setRegions = (patch) => set({ regions: { ...regions, ...patch } });

  return (
    <>
      <Card title="Indian and Turkish music">
        <Help>
          Works without lyrics lookups: Indian scripts, film-song titles like “(From …)”, a list of
          well-known artists, label country and genre tags. An artist with one hit loses their
          other songs too. A best guess: new or unknown artists can slip through, so block those
          artists by hand.
        </Help>
        <div className="dd-grid-2" style={{ marginTop: 'var(--dd-s3)' }}>
          <Field label="Indian music (Hindi, Punjabi, Tamil, Telugu …)">
            <select className="dd-select" value={regions.indian} onChange={(e) => setRegions({ indian: e.target.value })}>
              <option value="off">Off</option>
              <option value="block">Leave out</option>
            </select>
          </Field>
          <Field label="Turkish music">
            <select className="dd-select" value={regions.turkish} onChange={(e) => setRegions({ turkish: e.target.value })}>
              <option value="off">Off</option>
              <option value="demote">Only if nothing else fits</option>
              <option value="block">Leave out</option>
            </select>
          </Field>
        </div>
      </Card>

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
