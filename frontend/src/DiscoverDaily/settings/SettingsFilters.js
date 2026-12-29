/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Button, Check, Chip, Feature, Field, Help, Notice, Tag,
} from '../../components/ui';
import Shell from '../Shell';
import useSettings, { TASTE_DEFAULTS } from './useSettings';
import Rules from './Rules';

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
  const allow = filters.allow || { artists: [], genres: [], artistCountries: [] };
  const homeCountries = allow.artistCountries || [];
  const setHome = (list) => s.saveFilters({ allow: { ...allow, artistCountries: list } });
  const [newCountry, setNewCountry] = useState('');
  const pct = (x) => `${Math.round(x * 100)}%`;
  const countries = Object.entries((profile && profile.countries) || {}).filter(([c]) => !tf.removedCountries.includes(c)).slice(0, 12);
  const genres = Object.entries((profile && profile.tags) || {}).filter(([g]) => !tf.removedGenres.includes(g)).slice(0, 18);
  const addCountry = () => {
    const c = newCountry.trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(c) && !homeCountries.includes(c)) {
      setHome([...homeCountries, c]);
      if (tf.removedCountries.includes(c)) change({ removedCountries: tf.removedCountries.filter((x) => x !== c) });
    }
    setNewCountry('');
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
        Artists without data are never left out. Applies to the daily list, the daily mix and your extra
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
              <Chip key={c} onRemove={() => { change({ removedCountries: [...tf.removedCountries, c] }); if (homeCountries.includes(c)) setHome(homeCountries.filter((x) => x !== c)); }}>
                {c} {pct(share)}
              </Chip>
            ))}
            {homeCountries.map((c) => (
              <Chip key={`x${c}`} onRemove={() => setHome(homeCountries.filter((x) => x !== c))}>{c} added</Chip>
            ))}
          </div>
          <div className="dd-subhead">Your genres</div>
          <div className="dd-chips">
            {genres.map(([g, share]) => (
              <Chip key={g} onRemove={() => change({ removedGenres: [...tf.removedGenres, g] })}>
                {g} {pct(share)}
              </Chip>
            ))}
            {(allow.genres || []).map((g) => (
              <span key={`x${g}`} className="dd-chip">{g} (always)</span>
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
        Also fine: artist country
        <input className="dd-input inline" value={newCountry} maxLength={2} placeholder="e.g. SE" aria-label="Country code to add" style={{ width: 110 }}
          onChange={(e) => setNewCountry(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addCountry()} />
        <Button onClick={addCountry}>Add</Button>
      </div>
      <Help>Genres you always want are set under “Never and always”.</Help>
    </Feature>
  );
}

function Detection({ s }) {
  const { filters, genreStatus } = s;
  const lang = filters.language || { unknown: 'keep', useLyrics: true, useMusicBrainz: true, maxLookups: 40 };
  const set = (patch) => s.saveFilters({ language: { ...lang, ...patch } });
  return (
    <Feature title="Audiobooks, length and detection" desc="What counts as an audiobook, the longest song, and how languages and genres are found." open={false}>
      <GenreStatus status={genreStatus} />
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
      <div className="dd-subhead">Language detection</div>
      <Help>
        Per song, in this order: the lyrics (LRCLIB), language words in the artist’s genre tags, and the artist’s
        home country from MusicBrainz (weakest). Results are cached; each run looks up a limited number of new songs.
        Songs not checked yet are kept.
      </Help>
      <Field label="Songs whose language is unknown" hint="“Drop” is stricter but removes many songs. Instrumentals are always kept.">
        <select className="dd-select" value={lang.unknown} onChange={(e) => set({ unknown: e.target.value })}>
          <option value="keep">Keep them</option>
          <option value="drop">Drop them</option>
        </select>
      </Field>
      <Check checked={lang.useLyrics} onChange={(v) => set({ useLyrics: v })} title="Look up lyrics" desc="Sends artist and song title to lrclib.net." />
      <Check checked={lang.useMusicBrainz} onChange={(v) => set({ useMusicBrainz: v })} title="Use the artist’s home country as a fallback" desc="Sends the artist name to musicbrainz.org, 1 request per second." />
      <div className="dd-inline-field" style={{ marginTop: 12 }}>
        New lookups per run
        <NumberInput value={lang.maxLookups} label="New lookups per run" min="5" max="200" onCommit={(v) => set({ maxLookups: v })} />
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
      <Rules s={s} />
      <TasteFit s={s} />
      <AiMusic s={s} />
      <Detection s={s} />
      <p className="dd-help">
        <Link to="/songs/skipped">See what was kept out of the last updates</Link>
      </p>
    </Shell>
  );
}
