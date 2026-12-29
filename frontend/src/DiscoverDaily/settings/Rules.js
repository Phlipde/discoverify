/* eslint-disable react/prop-types */
import React, { useState } from 'react';
import { Button, Check, Feature, Field, Help, Notice } from '../../components/ui';
import { LANGUAGE_OPTIONS } from './useSettings';

const NEXT = { never: 'always', always: 'never' };

// One rule: a word with a "never" / "always" switch and a remove button.
function Rule({ label, state, onState, onRemove, disabled }) {
  return (
    <span className="dd-rule" data-state={state}>
      <button type="button" className="dd-rule-state" disabled={disabled} onClick={() => onState(NEXT[state])} title="Tap to switch between never and always">
        {state}
      </button>
      {label}
      <button type="button" className="dd-rule-x" disabled={disabled} aria-label={`Remove rule: ${label}`} onClick={onRemove}>×</button>
    </span>
  );
}

/**
 * The one list pattern for every kind of rule.
 * items: [{ key, label, state: 'never' | 'always' }]; the parent saves.
 */
function RuleList({ items, onState, onRemove, onAdd, placeholder, norm, disabled, onlyAlways, noAdd }) {
  const [text, setText] = useState('');
  const [mode, setMode] = useState(onlyAlways ? 'always' : 'never');
  const add = () => {
    const v = norm(text);
    if (v) onAdd(v, mode);
    setText('');
  };
  return (
    <>
      <div className="dd-chips">
        {items.map((it) => (
          <Rule key={it.key} label={it.label} state={it.state} disabled={disabled}
            onState={(st) => onState(it, st)} onRemove={() => onRemove(it)} />
        ))}
        {items.length === 0 ? <Help>No rules yet.</Help> : null}
      </div>
      {noAdd ? null : (
        <div className="dd-inline-field" style={{ marginTop: 8 }}>
          {onlyAlways ? null : (
            <select className="dd-select inline" value={mode} onChange={(e) => setMode(e.target.value)} aria-label="Rule type">
              <option value="never">Never</option>
              <option value="always">Always</option>
            </select>
          )}
          <input className="dd-input inline" value={text} placeholder={placeholder} style={{ width: 170 }}
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} aria-label="Add a rule" />
          <Button onClick={add}>Add</Button>
        </div>
      )}
    </>
  );
}

const lc = (v) => v.trim().toLowerCase();
const cc = (v) => (/^[A-Za-z]{2}$/.test(v.trim()) ? v.trim().toUpperCase() : '');

function ArtistRules({ s }) {
  const { filters } = s;
  const never = filters.blockedArtists || [];
  const always = (filters.allow && filters.allow.artists) || [];
  const items = [
    ...never.map((a) => ({ key: a.id, label: a.name, state: 'never', a })),
    ...always.map((a) => ({ key: a.id, label: a.name, state: 'always', a })),
  ];
  const set = (it, state) => {
    const rest = (list) => list.filter((x) => x.id !== it.a.id);
    s.saveFilters({
      blockedArtists: state === 'never' ? [...rest(never), it.a] : rest(never),
      allow: { ...filters.allow, artists: state === 'always' ? [...rest(always), it.a] : rest(always) },
    });
  };
  const remove = (it) => set(it, 'none');
  return (
    <>
      <div className="dd-subhead">Artists</div>
      <RuleList items={items} onState={set} onRemove={remove} disabled={s.busy} noAdd />
      <Help>Add artists from Songs → Latest (next to the artist name).</Help>
    </>
  );
}

function WordRules({ s, title, never, always, neverKey, alwaysKey, placeholder, norm, wrap }) {
  const items = [
    ...never.map((w) => ({ key: `n${w}`, label: w, state: 'never', w })),
    ...always.map((w) => ({ key: `a${w}`, label: w, state: 'always', w })),
  ];
  const save = (n, a) => wrap(n, a);
  return (
    <>
      <div className="dd-subhead">{title}</div>
      <RuleList
        items={items}
        placeholder={placeholder}
        norm={norm}
        disabled={s.busy}
        onState={(it, st) => save(st === 'never' ? [...never.filter((x) => x !== it.w), it.w] : never.filter((x) => x !== it.w), st === 'always' ? [...always.filter((x) => x !== it.w), it.w] : always.filter((x) => x !== it.w))}
        onRemove={(it) => save(never.filter((x) => x !== it.w), always.filter((x) => x !== it.w))}
        onAdd={(v, mode) => save(mode === 'never' ? [...never.filter((x) => x !== v), v] : never.filter((x) => x !== v), mode === 'always' ? [...always.filter((x) => x !== v), v] : always.filter((x) => x !== v))}
      />
    </>
  );
}

function GenreRules({ s }) {
  const { filters } = s;
  const allow = filters.allow || {};
  return (
    <WordRules
      s={s}
      title="Genres"
      never={filters.blockedGenres || []}
      always={allow.genres || []}
      placeholder="e.g. schlager"
      norm={lc}
      wrap={(n, a) => s.saveFilters({ blockedGenres: n, allow: { ...allow, genres: a } })}
    />
  );
}

function LanguageRules({ s }) {
  const { filters } = s;
  const lang = filters.language || {};
  const never = lang.blocked || [];
  const always = lang.allowed || [];
  const save = (n, a, extra = {}) => s.saveFilters({
    language: { ...lang, ...extra, blocked: n, allowed: a, enabled: n.length + a.length > 0, exclusive: a.length ? (extra.exclusive !== undefined ? extra.exclusive : !!lang.exclusive) : false },
  });
  const stateOf = (c) => (never.includes(c) ? 'never' : always.includes(c) ? 'always' : 'off');
  const cycle = (c) => {
    const st = stateOf(c);
    const n = never.filter((x) => x !== c);
    const a = always.filter((x) => x !== c);
    if (st === 'off') save([...n, c], a);
    else if (st === 'never') save(n, [...a, c]);
    else save(n, a);
  };
  const label = (c) => (LANGUAGE_OPTIONS.find(([k]) => k === c) || [c, c])[1];
  return (
    <>
      <div className="dd-subhead">Languages</div>
      <Help>Tap a language: once = never, twice = always, three times = no rule. A best guess; Spotify has no language field.</Help>
      <div className="dd-chips">
        {LANGUAGE_OPTIONS.map(([code, name]) => {
          const st = stateOf(code);
          return (
            <span key={code} className="dd-rule pick" data-state={st === 'off' ? undefined : st}>
              <button type="button" className="dd-rule-state" disabled={s.busy} onClick={() => cycle(code)} aria-label={`${name}: ${st === 'off' ? 'no rule' : st}`}>
                {st === 'off' ? '–' : st}
              </button>
              {name}
            </span>
          );
        })}
      </div>
      {[...never, ...always].filter((c) => !LANGUAGE_OPTIONS.some(([k]) => k === c)).length ? (
        <div className="dd-chips" style={{ marginTop: 8 }}>
          {[...never.map((c) => [c, 'never']), ...always.map((c) => [c, 'always'])]
            .filter(([c]) => !LANGUAGE_OPTIONS.some(([k]) => k === c))
            .map(([c, st]) => (
              <Rule key={`${st}${c}`} label={label(c)} state={st}
                onState={() => cycle(c)} onRemove={() => save(never.filter((x) => x !== c), always.filter((x) => x !== c))} />
            ))}
        </div>
      ) : null}
      {always.length ? (
        <Check
          checked={!!lang.exclusive}
          onChange={(v) => save(never, always, { exclusive: v })}
          title="Only these languages"
          desc="Off: “always” just protects songs from other rules. On: every language that is not on the always list is left out."
        />
      ) : null}
    </>
  );
}

function CountryRules({ s }) {
  const { filters } = s;
  const c = filters.country || { blocked: [], allowed: [] };
  const never = c.blocked || [];
  const always = c.allowed || [];
  const save = (n, a, extra = {}) => s.saveFilters({
    country: { ...c, ...extra, blocked: n, allowed: a, enabled: n.length + a.length > 0, exclusive: a.length ? (extra.exclusive !== undefined ? extra.exclusive : !!c.exclusive) : false },
  });
  return (
    <>
      <WordRules
        s={s}
        title="Label countries"
        never={never}
        always={always}
        placeholder="e.g. DE"
        norm={cc}
        wrap={(n, a) => save(n, a)}
      />
      <Help>Country of the label, from the first two letters of the song’s ISRC. Rough: it is not the artist’s home or the language. Songs without an ISRC are never affected.</Help>
      {always.length ? (
        <Check
          checked={!!c.exclusive}
          onChange={(v) => save(never, always, { exclusive: v })}
          title="Only these label countries"
          desc="Off: “always” just protects songs from other rules. On: all other label countries are left out."
        />
      ) : null}
    </>
  );
}

function Styles({ s }) {
  const regions = s.filters.regions || { indian: 'off', turkish: 'off' };
  const set = (patch) => s.saveFilters({ regions: { ...regions, ...patch } });
  return (
    <>
      <div className="dd-subhead">Music styles</div>
      <div className="dd-grid-2">
        <Field label="Indian music (Hindi, Punjabi, Tamil, Telugu …)">
          <select className="dd-select" value={regions.indian} onChange={(e) => set({ indian: e.target.value })}>
            <option value="off">No rule</option>
            <option value="block">Never</option>
          </select>
        </Field>
        <Field label="Turkish music">
          <select className="dd-select" value={regions.turkish} onChange={(e) => set({ turkish: e.target.value })}>
            <option value="off">No rule</option>
            <option value="demote">Only if nothing else fits</option>
            <option value="block">Never</option>
          </select>
        </Field>
      </div>
      <Help>
        Found without lyrics: scripts, film-song titles like “(From …)”, well-known artists, label country and
        genre tags. A best guess: block unknown artists by hand. An artist you set to “always” is never caught here.
      </Help>
    </>
  );
}

export default function Rules({ s }) {
  return (
    <Feature
      title="Never and always"
      desc="Hard rules for artists, genres, languages, countries and music styles. “Never” leaves a song out, “always” keeps it."
      open
    >
      <Notice kind="ok">
        <strong>Which rule wins:</strong> your thumbs-down, audiobooks and the length limit always apply. Then an
        artist rule beats everything below it. Then genres: “always” beats “never” when it is more specific
        (always “indie pop” beats never “pop”). Then languages and label countries. “Fits your taste” and music
        styles are the softest. If two rules of the same kind clash, “never” wins. “Always” never means “only
        these”, unless you switch that on for languages or label countries.
      </Notice>
      <ArtistRules s={s} />
      <GenreRules s={s} />
      <LanguageRules s={s} />
      <CountryRules s={s} />
      <Styles s={s} />
    </Feature>
  );
}

