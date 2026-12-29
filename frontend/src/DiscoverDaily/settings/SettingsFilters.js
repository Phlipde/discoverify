/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Button, Check, Chip, Empty, Feature, Field, Help, Notice, Tag,
} from '../../components/ui';
import Shell from '../Shell';
import useSettings, { LANGUAGE_OPTIONS, TASTE_DEFAULTS } from './useSettings';

// A number that is saved when the field is left, not on every key.
function NumberInput({ value, onCommit, label, width = 90, ...rest }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  return (
    <input
      className="dd-input inline"
      type="number"
      value={v}
      aria-label={label}
      style={{ width }}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v !== String(value) && onCommit(v)}
      {...rest}
    />
  );
}

function GenreStatus({ status }) {
  if (!status) return null;
  const { artists, withGenres, noTags, notFound, unchecked } = status;
  if (artists === 0 || withGenres === 0) {
    return (
      <Notice kind="warn">
        No genre data yet. Songs are not filtered by genre until artists have been looked up
        on MusicBrainz (about 150 new artists per daily run); until then they all pass.
      </Notice>
    );
  }
  const covered = Math.round((withGenres / artists) * 100);
  return (
    <Notice kind={covered < 50 ? 'warn' : 'ok'}>
      Genre tags known for {withGenres} of {artists} artists ({covered}%).
      {notFound + noTags > 0 ? ` ${notFound + noTags} have none on MusicBrainz` : ''}
      {unchecked > 0 ? `${notFound + noTags > 0 ? ', ' : ' '}${unchecked} not looked up yet` : ''}.
      Songs by artists without tags pass the genre, region and language-by-genre filters.
    </Notice>
  );
}

function TasteFit({ s }) {
  const { filters, tasteProfile: profile } = s;
  const tf = { ...TASTE_DEFAULTS, ...(filters.tasteFit || {}) };
  const change = (patch) => s.saveFilters({ tasteFit: { ...tf, ...patch } });
  const [newCountry, setNewCountry] = useState('');
  const [newGenre, setNewGenre] = useState('');
  const pct = (x) => `${Math.round(x * 100)}%`;
  const countries = Object.entries((profile && profile.countries) || {}).filter(([c]) => !tf.removedCountries.includes(c)).slice(0, 12);
  const genres = Object.entries((profile && profile.tags) || {}).filter(([g]) => !tf.removedGenres.includes(g)).slice(0, 18);
  const addCountry = () => {
    const c = newCountry.trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(c) && !tf.extraCountries.includes(c)) change({ extraCountries: [...tf.extraCountries, c], removedCountries: tf.removedCountries.filter((x) => x !== c) });
    setNewCountry('');
  };
  const addGenre = () => {
    const g = newGenre.trim().toLowerCase();
    if (g && !tf.extraGenres.includes(g)) change({ extraGenres: [...tf.extraGenres, g], removedGenres: tf.removedGenres.filter((x) => x !== g) });
    setNewGenre('');
  };
  return (
    <Feature
      title="Fits your taste"
      desc="Leaves out songs far from the countries and genres of the artists you really listen to."
      on={tf.enabled}
      onToggle={(v) => change({ enabled: v })}
    >
      <Help>
        Recommendations come from audio similarity, so they can land in other languages and scenes. This
        compares each song’s artist (home country and genre tags from MusicBrainz) with your own artists.
        Artists without data only fill up the list when too few known songs fit. Applies to the daily list, the daily mix and your extra
        playlists; left-out songs are listed under Songs → Skipped as “Outside your taste”.
      </Help>
      <Field label="Strictness" hint="Loose only removes what is clearly foreign to you; strict keeps mostly your usual countries and genres.">
        <select className="dd-select" value={tf.strictness} onChange={(e) => change({ strictness: e.target.value })}>
          <option value="loose">Loose</option>
          <option value="normal">Normal</option>
          <option value="strict">Strict</option>
        </select>
      </Field>
      <Field label={`Surprises: ${tf.surprise}%`} hint="Share of far-out songs that is let through on purpose, so you still discover something new.">
        <input type="range" min="0" max="50" step="5" value={tf.surprise} onChange={(e) => s.saveFilters({ tasteFit: { ...tf, surprise: Number(e.target.value) } })} aria-label="Share of surprises" style={{ width: '100%' }} />
      </Field>
      {!profile ? (
        <Notice kind="warn">
          No profile yet. It is built from your top, saved and recent songs at the next playlist update, and nothing
          is left out until it exists.
        </Notice>
      ) : !profile.trusted ? (
        <Notice kind="warn">
          Genre data exists for only {profile.known} of {profile.artists} of your artists so far. Nothing is left out
          until at least 8 are known; MusicBrainz lookups continue with every update.
        </Notice>
      ) : (
        <Notice kind="ok">Detected from {profile.known} of {profile.artists} artists. Click × on anything that is not really yours.</Notice>
      )}
      {profile ? (
        <>
          <div className="dd-subhead">Your countries</div>
          <div className="dd-chips">
            {countries.map(([c, share]) => (
              <Chip key={c} onRemove={() => change({ removedCountries: [...tf.removedCountries, c], extraCountries: tf.extraCountries.filter((x) => x !== c) })}>
                {c} {pct(share)}
              </Chip>
            ))}
            {tf.extraCountries.map((c) => (
              <Chip key={`x${c}`} onRemove={() => change({ extraCountries: tf.extraCountries.filter((x) => x !== c) })}>{c} added</Chip>
            ))}
          </div>
          <div className="dd-subhead">Your genres</div>
          <div className="dd-chips">
            {genres.map(([g, share]) => (
              <Chip key={g} onRemove={() => change({ removedGenres: [...tf.removedGenres, g], extraGenres: tf.extraGenres.filter((x) => x !== g) })}>
                {g} {pct(share)}
              </Chip>
            ))}
            {tf.extraGenres.map((g) => (
              <Chip key={`x${g}`} onRemove={() => change({ extraGenres: tf.extraGenres.filter((x) => x !== g) })}>{g} added</Chip>
            ))}
          </div>
          {tf.removedCountries.length + tf.removedGenres.length > 0 ? (
            <>
              <Help>Ignored: {[...tf.removedCountries, ...tf.removedGenres].join(', ')}</Help>
              <Button onClick={() => change({ removedCountries: [], removedGenres: [] })}>Count them again</Button>
            </>
          ) : null}
        </>
      ) : null}
      <div className="dd-inline-field" style={{ marginTop: 12 }}>
        Also fine: country
        <input className="dd-input inline" value={newCountry} maxLength={2} placeholder="e.g. SE" aria-label="Country code to add" style={{ width: 110 }}
          onChange={(e) => setNewCountry(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addCountry()} />
        <Button onClick={addCountry}>Add</Button>
      </div>
      <div className="dd-inline-field" style={{ marginTop: 8 }}>
        Also fine: genre
        <input className="dd-input inline" value={newGenre} placeholder="e.g. cantopop" aria-label="Genre to add" style={{ width: 160 }}
          onChange={(e) => setNewGenre(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addGenre()} />
        <Button onClick={addGenre}>Add</Button>
      </div>
    </Feature>
  );
}

// One language filter: keep only some languages, or leave some out.
function Language({ s }) {
  const { filters } = s;
  const lang = filters.language || {
    enabled: false, allowed: [], blocked: [], unknown: 'keep', useLyrics: true, useMusicBrainz: true, maxLookups: 40,
  };
  const allowed = lang.allowed || [];
  const blocked = lang.blocked || [];
  const [mode, setMode] = useState(blocked.length && !allowed.length ? 'leave' : 'only');
  const set = (patch) => s.saveFilters({ language: { ...lang, ...patch } });
  const key = mode === 'only' ? 'allowed' : 'blocked';
  const list = mode === 'only' ? allowed : blocked;
  const otherKey = mode === 'only' ? 'blocked' : 'allowed';
  const other = mode === 'only' ? blocked : allowed;
  const toggle = (code) => set({ [key]: list.includes(code) ? list.filter((c) => c !== code) : [...list, code] });
  const label = (c) => (LANGUAGE_OPTIONS.find(([k]) => k === c) || [c, c])[1];

  return (
    <Feature
      title="Language"
      desc="Keep only songs in some languages, or leave some languages out. A best guess: Spotify has no language field."
      on={lang.enabled}
      disabled={s.busy}
      onToggle={(v) => set({ enabled: v })}
    >
      <Field label="What to do">
        <select className="dd-select" value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="only">Only keep these languages</option>
          <option value="leave">Leave these languages out</option>
        </select>
      </Field>
      <div className="dd-chips">
        {LANGUAGE_OPTIONS.map(([code, name]) => (
          <button key={code} type="button" className="dd-filterchip" aria-pressed={list.includes(code)} onClick={() => toggle(code)}>
            {name}
          </button>
        ))}
      </div>
      {mode === 'only' && allowed.length === 0 ? (
        <Notice kind="warn">Pick at least one language, otherwise nothing is filtered.</Notice>
      ) : null}
      {other.length ? (
        <>
          <Help>
            Also active: {mode === 'only' ? 'these languages are left out' : 'only these languages are kept'}.
          </Help>
          <div className="dd-chips">
            {other.map((c) => (
              <Chip key={c} removeLabel="Remove" onRemove={() => set({ [otherKey]: other.filter((x) => x !== c) })}>{label(c)}</Chip>
            ))}
          </div>
        </>
      ) : null}
      <Field label="Songs whose language is unknown" hint="“Drop” is stricter but removes many songs, since lyrics are missing for a lot of newer or smaller artists. Instrumentals are always kept.">
        <select className="dd-select" value={lang.unknown} onChange={(e) => set({ unknown: e.target.value })}>
          <option value="keep">Keep them</option>
          <option value="drop">Drop them</option>
        </select>
      </Field>
      <details className="dd-details">
        <summary>How the language is found</summary>
        <Help>
          Per song, in this order: the lyrics (LRCLIB; most reliable, but not every song has lyrics there),
          language words in the artist’s genre tags (“german hip hop”, “schlager”), and the artist’s home country
          from MusicBrainz (weakest: a German band can sing English). Results are cached; each run looks up a limited
          number of new songs and checks the rest on the following days. Songs not checked yet are kept. For “no
          Schlager” and similar, the genre list is the more reliable tool.
        </Help>
        <Check checked={lang.useLyrics} onChange={(v) => set({ useLyrics: v })} title="Look up lyrics" desc="Sends artist and song title to lrclib.net." />
        <Check checked={lang.useMusicBrainz} onChange={(v) => set({ useMusicBrainz: v })} title="Use the artist’s home country as a fallback" desc="Sends the artist name to musicbrainz.org, 1 request per second." />
        <div className="dd-inline-field" style={{ marginTop: 12 }}>
          New lookups per run
          <NumberInput value={lang.maxLookups} label="New lookups per run" min="5" max="200" onCommit={(v) => set({ maxLookups: v })} />
        </div>
      </details>
    </Feature>
  );
}

function Region({ s }) {
  const { filters } = s;
  const regions = filters.regions || { indian: 'off', turkish: 'off' };
  const country = filters.country || { enabled: false, mode: 'block', codes: [] };
  const [codes, setCodes] = useState((country.codes || []).join(', '));
  useEffect(() => setCodes((country.codes || []).join(', ')), [country.codes]);
  const setRegions = (patch) => s.saveFilters({ regions: { ...regions, ...patch } });
  const setCountry = (patch) => s.saveFilters({ country: { ...country, ...patch } });
  return (
    <Feature
      title="Region"
      desc="Leave out Indian or Turkish music, or filter by the country of the label."
      open={false}
    >
      <Help>
        Indian and Turkish music work without lyrics lookups: Indian scripts, film-song titles like “(From …)”, a
        list of well-known artists, label country and genre tags. An artist with one hit loses their other songs too.
        A best guess: new or unknown artists can slip through, so block those artists by hand.
      </Help>
      <div className="dd-grid-2">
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
              value={codes}
              onChange={(e) => setCodes(e.target.value)}
              onBlur={() => setCountry({ codes: codes.split(/[\s,;]+/).filter(Boolean) })}
            />
          </Field>
        </div>
      ) : null}
    </Feature>
  );
}

function GenresAndBooks({ s }) {
  const { filters, genreStatus } = s;
  const [newGenre, setNewGenre] = useState('');
  return (
    <Feature
      title="Genres, audiobooks and length"
      desc="Skips songs by genre keyword, audiobook-looking songs and songs that are too long."
      open
    >
      <Help>
        A song is skipped if one of its artists has a genre tag containing one of these words (accents are
        ignored). Spotify no longer provides genres, so the tags come from MusicBrainz.
      </Help>
      <GenreStatus status={genreStatus} />
      <div className="dd-chips">
        {filters.blockedGenres.map((g) => (
          <Chip key={g} onRemove={() => s.saveFilters({ blockedGenres: filters.blockedGenres.filter((x) => x !== g) })}>{g}</Chip>
        ))}
      </div>
      <Field label="Add a genre keyword" hint="Press Enter to add.">
        <input
          className="dd-input"
          value={newGenre}
          placeholder="e.g. hörspiel"
          onChange={(e) => setNewGenre(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && newGenre.trim()) {
              s.saveFilters({ blockedGenres: [...filters.blockedGenres, newGenre.trim()] });
              setNewGenre('');
            }
          }}
        />
      </Field>
      <Check
        checked={filters.blockAudiobookPatterns}
        onChange={(v) => s.saveFilters({ blockAudiobookPatterns: v })}
        title="Skip audiobook-looking songs"
        desc="Titles like “Kapitel 12”, “Chapter 4”, “Folge 7”; albums with “Hörbuch”, “Hörspiel”, “ungekürzt”."
      />
      <div className="dd-inline-field" style={{ marginTop: 12 }}>
        Skip songs longer than
        <NumberInput value={filters.maxDurationMinutes} label="Maximum length in minutes" min="0" onCommit={(v) => s.saveFilters({ maxDurationMinutes: v })} />
        minutes (0 = no limit)
      </div>
    </Feature>
  );
}

function AiMusic({ s }) {
  const { filters, state } = s;
  const ai = filters.ai;
  const setAi = (patch) => s.saveFilters({ ai: { ...ai, ...patch } });
  const unblockRun = (fn, msg) => s.run(async () => { s.apply(await fn()); }, msg);
  return (
    <>
      <Feature
        title="AI-generated music"
        desc="Best effort: no service catches all AI music, so blocking artists is the reliable tool."
        on={ai.heuristics}
        onToggle={(v) => setAi({ heuristics: v })}
      >
        <Help>
          Flags artists with no genre tags and many releases in the last 12 months. Only judged after their genre
          lookup has run. (There is no AI label in Deezer’s public data, so that check is gone.)
        </Help>
        <div className="dd-inline-field">
          At least
          <NumberInput value={ai.heuristicReleaseThreshold} label="Release threshold" min="1" width={80} onCommit={(v) => setAi({ heuristicReleaseThreshold: v })} />
          releases, then
          <select className="dd-select inline" value={ai.heuristicAction} onChange={(e) => setAi({ heuristicAction: e.target.value })}>
            <option value="flag">only list them for review</option>
            <option value="block">also keep them out</option>
          </select>
        </div>
      </Feature>
      {state.flaggedArtists.length > 0 ? (
        <Feature title="Flagged as possibly AI" desc="Decide for each artist." open>
          {state.flaggedArtists.map((a) => (
            <div key={a.id} className="dd-btn-row" style={{ minHeight: 44 }}>
              <span style={{ fontWeight: 600 }}>{a.name}</span>
              <Tag color="amber">{a.reason}</Tag>
              <Button variant="link" disabled={s.busy} onClick={() => unblockRun(() => s.call('blockArtist', { id: a.id, name: a.name }), `Blocked ${a.name}.`)}>Block</Button>
              <Button variant="link" disabled={s.busy} onClick={() => unblockRun(() => s.call('dismissFlag', a.id))}>Not AI</Button>
            </div>
          ))}
        </Feature>
      ) : null}
    </>
  );
}

function BlockedArtists({ s }) {
  const list = s.filters.blockedArtists;
  return (
    <Feature title="Blocked artists" desc="Never suggested again. Block an artist from Songs → Latest." open>
      {list.length === 0 ? (
        <Empty>None yet.</Empty>
      ) : (
        <div className="dd-chips">
          {list.map((a) => (
            <Chip
              key={a.id}
              disabled={s.busy}
              removeLabel="Unblock"
              onRemove={() => s.run(async () => { s.apply(await s.call('unblockArtist', a.id)); }, `Unblocked ${a.name}.`)}
            >
              {a.name}
            </Chip>
          ))}
        </div>
      )}
    </Feature>
  );
}

// What is kept out of the playlists.
export default function SettingsFilters() {
  const s = useSettings();
  if (!s.ready) return <Shell title="Settings" section="settings" loading={!s.error} error={s.error} />;
  return (
    <Shell
      title="Settings"
      lead="What is kept out. Songs these filters removed are listed under Songs → Skipped."
      section="settings"
      width={860}
      message={s.message}
      error={s.error}
    >
      <TasteFit s={s} />
      <Language s={s} />
      <Region s={s} />
      <GenresAndBooks s={s} />
      <BlockedArtists s={s} />
      <AiMusic s={s} />
      <p className="dd-help">
        <Link to="/songs/skipped">See what was kept out of the last updates</Link>
      </p>
    </Shell>
  );
}
