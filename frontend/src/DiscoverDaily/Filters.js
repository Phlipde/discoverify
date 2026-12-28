/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import PlaylistPicker from '../components/PlaylistPicker';
import LocaleExtras from './LocaleExtras';
import DeepCutsSetting from './DeepCutsSetting';
import GeminiCurator from './GeminiCurator';
import DailyMix from './DailyMix';
import AiEditor from './AiEditor';
import FeedbackPlaylists from './FeedbackPlaylists';
import SourcingEditor from '../components/SourcingEditor';
import { SLIDER_ORDER, RANGE_HINT } from '../helpers/sliderInfo';
import {
  Button, Card, Check, Chip, Empty, Field, Help, Notice, RangeField, Tabs, Tag, TrackItem, fmtDate,
} from '../components/ui';

import Shell from './Shell';
import { SongCardToggle } from '../components/SongCard';

import './discoverDaily.scss';

const PRESET_LABELS = {
  '': 'Same settings as Discover Daily',
  chill: 'Chill (calm, acoustic)',
  energy: 'Energy (loud, danceable)',
  focus: 'Focus (calm, instrumental)',
};

function ExtraPlaylistEditor({ extra, playlists, usedBy, busy, onSave, onPick, onRemove, onSaveSourcing }) {
  const [name, setName] = useState(extra.name);
  const [opts, setOpts] = useState(extra.playlistOptions);
  const dirty =
    name !== extra.name ||
    JSON.stringify(opts) !== JSON.stringify(extra.playlistOptions);
  const last = extra.lastRun;

  return (
    <Card
      title={extra.name}
      actions={(
        <Button variant="link" disabled={busy} onClick={onRemove}>
          Remove
        </Button>
      )}
    >
      <Field label="Name">
        <input className="dd-input" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <PlaylistPicker
        playlists={playlists}
        value={extra.playlistId}
        onChange={onPick}
        disabled={busy}
        usedBy={usedBy}
        newLabel={`Create a new "${extra.name}" playlist`}
      />
      <Help>
        {last
          ? `Last update ${fmtDate(last.at)}: ${last.count} songs, ${last.fresh} new.`
          : 'Not filled yet. This happens on the next update.'}
      </Help>
      <details className="dd-details">
        <summary>Sound</summary>
        <Help>{RANGE_HINT}</Help>
        {SLIDER_ORDER.map((key) => (
          <RangeField
            key={key}
            name={key}
            value={opts[key]}
            before={extra.playlistOptions[key]}
            minGap={20}
            compact
            onChange={(v) => setOpts({ ...opts, [key]: v })}
          />
        ))}
        <div className="dd-card-foot">
          <Button variant="primary" disabled={busy || !dirty} onClick={() => onSave({ name, playlistOptions: opts })}>
            Save
          </Button>
        </div>
      </details>
      <details className="dd-details">
        <summary>Seeds &amp; discovery</summary>
        <SourcingEditor
          key={JSON.stringify([extra.seedSource, extra.discovery])}
          source={extra.seedSource}
          discovery={extra.discovery}
          playlists={playlists}
          busy={busy}
          onSave={onSaveSourcing}
        />
      </details>
    </Card>
  );
}

const LANGUAGE_OPTIONS = [
  ['de', 'Deutsch'], ['en', 'English'], ['fr', 'Français'], ['es', 'Español'],
  ['it', 'Italiano'], ['pt', 'Português'], ['nl', 'Nederlands'],
  ['sv', 'Svenska'], ['tr', 'Türkçe'], ['pl', 'Polski'],
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const TASTE_DEFAULTS = {
  enabled: true, strictness: 'normal', surprise: 10, extraCountries: [], removedCountries: [], extraGenres: [], removedGenres: [],
};

function TasteFitCard({ profile, value, onChange }) {
  const tf = { ...TASTE_DEFAULTS, ...(value || {}) };
  const [newCountry, setNewCountry] = useState('');
  const [newGenre, setNewGenre] = useState('');
  const pct = (x) => `${Math.round(x * 100)}%`;
  const countries = Object.entries((profile && profile.countries) || {}).filter(([c]) => !tf.removedCountries.includes(c)).slice(0, 12);
  const genres = Object.entries((profile && profile.tags) || {}).filter(([g]) => !tf.removedGenres.includes(g)).slice(0, 18);
  const addCountry = () => {
    const c = newCountry.trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(c) && !tf.extraCountries.includes(c)) onChange({ extraCountries: [...tf.extraCountries, c], removedCountries: tf.removedCountries.filter((x) => x !== c) });
    setNewCountry('');
  };
  const addGenre = () => {
    const g = newGenre.trim().toLowerCase();
    if (g && !tf.extraGenres.includes(g)) onChange({ extraGenres: [...tf.extraGenres, g], removedGenres: tf.removedGenres.filter((x) => x !== g) });
    setNewGenre('');
  };
  return (
    <Card title="Fits your taste">
      <Help>
        Recommendations come from audio similarity, so they can land in other
        languages and scenes. This compares each song’s artist (home country
        and genre tags from MusicBrainz) with the artists you really listen to
        and leaves out songs far outside that. Artists without data are never
        left out.
      </Help>
      <Check
        checked={tf.enabled}
        onChange={(v) => onChange({ enabled: v })}
        title="Leave out songs far from my taste"
        desc="Applies to the daily list, the daily mix and your extra playlists."
      />
      {tf.enabled ? (
        <>
          <Field label="Strictness" hint="Loose only removes what is clearly foreign to you; strict keeps mostly your usual countries and genres.">
            <select className="dd-select" value={tf.strictness} onChange={(e) => onChange({ strictness: e.target.value })}>
              <option value="loose">Loose</option>
              <option value="normal">Normal</option>
              <option value="strict">Strict</option>
            </select>
          </Field>
          <Field label={`Surprises: ${tf.surprise}%`} hint="Share of far-out songs that is let through on purpose, so you still discover something new.">
            <input type="range" min="0" max="50" step="5" value={tf.surprise} onChange={(e) => onChange({ surprise: Number(e.target.value) })} aria-label="Share of surprises" style={{ width: '100%' }} />
          </Field>
          {!profile ? (
            <Notice kind="warn">
              No profile yet. It is built from your top, saved and recent songs at the next playlist update
              (or Preview), and nothing is left out until it exists.
            </Notice>
          ) : !profile.trusted ? (
            <Notice kind="warn">
              Genre data exists for only {profile.known} of {profile.artists} of your artists so far. Nothing is
              left out until at least 8 are known; MusicBrainz lookups continue with every update.
            </Notice>
          ) : (
            <Notice kind="ok">
              Detected from {profile.known} of {profile.artists} artists. Click × on anything that is not really yours.
            </Notice>
          )}
          {profile ? (
            <>
              <div className="dd-subhead">Your countries</div>
              <div className="dd-chips">
                {countries.map(([c, share]) => (
                  <Chip key={c} onRemove={() => onChange({ removedCountries: [...tf.removedCountries, c], extraCountries: tf.extraCountries.filter((x) => x !== c) })}>
                    {c} {pct(share)}
                  </Chip>
                ))}
                {tf.extraCountries.map((c) => (
                  <Chip key={`x${c}`} onRemove={() => onChange({ extraCountries: tf.extraCountries.filter((x) => x !== c) })}>{c} added</Chip>
                ))}
              </div>
              <div className="dd-subhead">Your genres</div>
              <div className="dd-chips">
                {genres.map(([g, share]) => (
                  <Chip key={g} onRemove={() => onChange({ removedGenres: [...tf.removedGenres, g], extraGenres: tf.extraGenres.filter((x) => x !== g) })}>
                    {g} {pct(share)}
                  </Chip>
                ))}
                {tf.extraGenres.map((g) => (
                  <Chip key={`x${g}`} onRemove={() => onChange({ extraGenres: tf.extraGenres.filter((x) => x !== g) })}>{g} added</Chip>
                ))}
              </div>
              {tf.removedCountries.length + tf.removedGenres.length > 0 ? (
                <Help>
                  Ignored: {[...tf.removedCountries, ...tf.removedGenres].join(', ')}
                </Help>
              ) : null}
              {tf.removedCountries.length + tf.removedGenres.length > 0 ? (
                <Button onClick={() => onChange({ removedCountries: [], removedGenres: [] })}>Count them again</Button>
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
          <Help>Songs left out this way are listed under Skipped as “Outside your taste”. Press “Save filters” to apply changes.</Help>
        </>
      ) : null}
    </Card>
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

export default function DiscoverDailyFilters() {
  const [user, setUser] = useState(null);
  const [state, setState] = useState(null);
  const [genreStatus, setGenreStatus] = useState(null);
  const [tasteProfile, setTasteProfile] = useState(null);
  const [filters, setFilters] = useState(null);
  const [playlists, setPlaylists] = useState([]);
  const [playlistId, setPlaylistId] = useState(null);
  const [archivePlaylistId, setArchivePlaylistId] = useState(null);
  const [newExtraName, setNewExtraName] = useState('');
  const [newExtraPreset, setNewExtraPreset] = useState('chill');
  const [newGenre, setNewGenre] = useState('');
  const [mailDraft, setMailDraft] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [tab, setTab] = useState(() => (window.location.hash || '#playlist').slice(1));
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState({});
  const [lb, setLb] = useState({ username: '', token: '', useAsSeed: false });

  const apply = (s) => {
    setState(s);
    setFilters(s.filters);
    if (s.listenbrainz) {
      setLb({ username: s.listenbrainz.username, token: '', useAsSeed: s.listenbrainz.useAsSeed });
    }
  };

  const run = async (fn, okMessage) => {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const result = await fn();
      if (okMessage) setMessage(okMessage);
      return result;
    } catch (e) {
      setError(`Something went wrong: ${e.message}`);
      return null;
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const stored = sessionStorage.getItem('discoverDaily_user');
    if (!stored || stored === 'null') {
      window.location = `${window.location.origin}/login`;
      return;
    }
    const usr = JSON.parse(stored);
    setUser(usr);
    run(async () => {
      const first = await DiscoverDailyHelper.getFilters(usr.userId, usr.refreshToken);
      setGenreStatus(first.genreStatus || null);
      setTasteProfile(first.tasteProfile || null);
      apply(first);
      const pl = await DiscoverDailyHelper.getOwnPlaylists(
        usr.userId,
        usr.refreshToken
      );
      setPlaylists(pl.playlists);
      setPlaylistId(pl.playlistId);
      setArchivePlaylistId(pl.archivePlaylistId);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!filters) {
    return <Shell title="Filters & Playlist" loading={!error} error={error} />;
  }

  const set = (patch) => setFilters({ ...filters, ...patch });
  const lang = filters.language || {
    enabled: false, allowed: [], unknown: 'keep', useLyrics: true, useMusicBrainz: true, maxLookups: 40,
  };
  const setLang = (patch) => set({ language: { ...lang, ...patch } });
  const toggleLang = (code) =>
    setLang({
      allowed: lang.allowed.includes(code)
        ? lang.allowed.filter((c) => c !== code)
        : [...lang.allowed, code],
    });
  const mail = mailDraft || state.mail || { enabled: false, address: '', day: 0 };
  const setMail = (patch) => setMailDraft({ ...mail, ...patch });
  const saveMail = () =>
    run(async () => {
      apply(await DiscoverDailyHelper.updateMail(user.userId, user.refreshToken, mail));
      setMailDraft(null);
    }, 'Weekly mail saved.');
  const testMail = () =>
    run(async () => {
      if (mailDraft) {
        apply(await DiscoverDailyHelper.updateMail(user.userId, user.refreshToken, mail));
        setMailDraft(null);
      }
      const r = await DiscoverDailyHelper.sendTestMail(user.userId, user.refreshToken);
      apply(r);
    }, 'Test mail sent. Check your inbox (and spam folder).');
  const setAi = (patch) => set({ ai: { ...filters.ai, ...patch } });

  const save = () =>
    run(async () => {
      apply(
        await DiscoverDailyHelper.updateFilters(
          user.userId,
          user.refreshToken,
          filters
        )
      );
    }, 'Filters saved. They apply from the next playlist update.');

  const block = (artist) =>
    run(async () => {
      apply(
        await DiscoverDailyHelper.blockArtist(user.userId, user.refreshToken, {
          id: artist.id,
          name: artist.name,
        })
      );
    }, `Blocked ${artist.name}.`);

  const unblock = (artist) =>
    run(async () => {
      apply(
        await DiscoverDailyHelper.unblockArtist(
          user.userId,
          user.refreshToken,
          artist.id
        )
      );
    }, `Unblocked ${artist.name}.`);

  const dismiss = (artist) =>
    run(async () => {
      apply(
        await DiscoverDailyHelper.dismissFlag(
          user.userId,
          user.refreshToken,
          artist.id
        )
      );
    });

  const choosePlaylist = (id, profileId = 'main') =>
    run(async () => {
      const res = await DiscoverDailyHelper.setPlaylist(
        user.userId,
        user.refreshToken,
        id || null,
        profileId
      );
      apply(res);
      if (profileId === 'main') setPlaylistId(res.playlistId);
    }, id ? 'Playlist chosen.' : 'A new playlist will be created on the next update.');

  const setFeature = (patch) =>
    run(async () => {
      apply(
        await DiscoverDailyHelper.updateFeatures(user.userId, user.refreshToken, {
          ...state.features,
          ...patch,
        })
      );
    }, 'Saved.');

  const syncFeedback = () =>
    run(async () => {
      apply(await DiscoverDailyHelper.syncFeedback(user.userId, user.refreshToken));
    }, 'Feedback playlists read.');

  const resetTaste = () =>
    run(async () => {
      apply(await DiscoverDailyHelper.resetTaste(user.userId, user.refreshToken));
    }, 'Learned preferences reset.');

  const addExtra = () =>
    run(async () => {
      apply(
        await DiscoverDailyHelper.addExtraPlaylist(
          user.userId,
          user.refreshToken,
          newExtraName.trim() || (newExtraPreset ? `Daily ${PRESET_LABELS[newExtraPreset].split(' ')[0]}` : 'Discover Daily 2'),
          newExtraPreset
        )
      );
      setNewExtraName('');
    }, 'Playlist added. Choose where it goes, or a new one is created on the next update.');

  const saveExtra = (id, changes) =>
    run(async () => {
      apply(
        await DiscoverDailyHelper.updateExtraPlaylist(
          user.userId,
          user.refreshToken,
          id,
          changes
        )
      );
    }, 'Saved. Applies from the next update.');

  const removeExtra = (extra) => {
    // eslint-disable-next-line no-alert
    if (!window.confirm(`Remove "${extra.name}"? The Spotify playlist itself stays.`)) return;
    run(async () => {
      apply(
        await DiscoverDailyHelper.removeExtraPlaylist(
          user.userId,
          user.refreshToken,
          extra.id
        )
      );
    }, 'Removed.');
  };

  const saveSourcing = (profileId, changes) =>
    run(async () => {
      apply(
        await DiscoverDailyHelper.updateSourcing(
          user.userId,
          user.refreshToken,
          profileId,
          changes
        )
      );
    }, 'Saved. Applies from the next update.');

  const updateNow = () =>
    run(async () => {
      const res = await DiscoverDailyHelper.updateNow(user.userId, user.refreshToken);
      apply(res);
      const run_ = res.run || {};
      const total = (run_.results || []).reduce((n, r) => n + r.count, 0);
      if ((run_.problems || []).length) {
        throw new Error(run_.problems.join(' / '));
      }
      setMessage(`Updated ${(run_.results || []).length} playlist(s), ${total} songs.`);
    });

  // which playlist is already written by what, so the picker can grey it out
  const usedByExcept = (profileId) => {
    const map = {};
    if (playlistId && profileId !== 'main') map[playlistId] = 'Discover Daily';
    const arch = (state.archive && state.archive.playlistId) || archivePlaylistId;
    if (arch && profileId !== 'archive') map[arch] = 'Archive';
    (state.extraPlaylists || []).forEach((e) => {
      if (e.playlistId && e.id !== profileId) map[e.playlistId] = e.name;
    });
    return map;
  };

  const features = state.features || {};
  const taste = state.taste || {};
  const extras = state.extraPlaylists || [];

  const rate = (t, r) =>
    run(async () => {
      const current = (state.ratings || {})[t.id] || 0;
      apply(
        await DiscoverDailyHelper.rateTrack(user.userId, user.refreshToken, t, current === r ? 0 : r)
      );
    });

  const moreLikeThis = (t) =>
    run(async () => {
      const res = await DiscoverDailyHelper.moreLikeThis(user.userId, user.refreshToken, t.id);
      apply(res);
    }, `"Discover Daily Bonus" now has songs like "${t.name}".`);


  const explain = () =>
    run(async () => {
      const res = await DiscoverDailyHelper.explainTracks(user.userId, user.refreshToken, 'main');
      setWhy(res.explanations || {});
    }, 'Open the arrow next to a song to read why it fits.');

  const blockedIds = new Set(filters.blockedArtists.map((a) => a.id));
  const filtersDirty = JSON.stringify(filters) !== JSON.stringify(state.filters);
  const ratings = state.ratings || {};

  const trackItem = (t) => {
    const r = ratings[t.id] || 0;
    return (
      <TrackItem
        key={t.id}
        t={t}
        why={why[t.id] ? [why[t.id]] : undefined}
        sub={(
          <>
            {t.artists.map((a, i) => (
              <span key={a.id}>
                {i ? ', ' : ''}
                {a.name}
                {blockedIds.has(a.id) ? ' (blocked)' : (
                  <Button variant="link" size="sm" disabled={busy} onClick={() => block(a)} title={`Block ${a.name}`}>
                    block
                  </Button>
                )}
              </span>
            ))}
          </>
        )}
        actions={(
          <>
            <button className="dd-icon-btn" aria-pressed={r === 1} disabled={busy} title="More like this, please" aria-label="Thumbs up" onClick={() => rate(t, 1)}>
              <span aria-hidden="true">👍</span>
            </button>
            <button className="dd-icon-btn" aria-pressed={r === -1} disabled={busy} title="Not for me" aria-label="Thumbs down" onClick={() => rate(t, -1)}>
              <span aria-hidden="true">👎</span>
            </button>
            <Button variant="link" size="sm" disabled={busy} onClick={() => moreLikeThis(t)}>
              More like this
            </Button>
          </>
        )}
      />
    );
  };

  const pickTab = (id) => {
    setTab(id);
    window.history.replaceState(null, '', `#${id}`);
  };
  const tabs = [
    { id: 'playlist', label: 'Playlists' },
    { id: 'filters', label: 'Filters', count: filtersDirty ? '•' : null },
    { id: 'features', label: 'Smart features' },
    { id: 'songs', label: 'Latest songs' },
    { id: 'mail', label: 'Weekly mail' },
  ];
  const smtpReady = mail.smtpConfigured || (state.mail && state.mail.smtpConfigured);

  return (
    <Shell
      title="Filters & Playlist"
      lead="Where your songs go, what is kept out, and what the app learns."
      width={860}
      message={message}
      error={error}
    >
      <Tabs tabs={tabs} value={tab} onChange={pickTab} label="Sections" />

      {tab === 'playlist' ? (
        <>
          <Card
            title="Discover Daily"
            footer={(
              <>
                <Button variant="primary" disabled={busy} onClick={updateNow}>
                  {busy ? 'Working…' : 'Update all playlists now'}
                </Button>
                <span className="dd-muted" style={{ fontSize: 14 }}>Takes up to a minute. Otherwise it runs every morning.</span>
              </>
            )}
          >
            <Help>
              The chosen playlist is replaced completely on every update.
            </Help>
            <PlaylistPicker
              playlists={playlists}
              value={playlistId}
              onChange={(id) => choosePlaylist(id, 'main')}
              disabled={busy}
              usedBy={usedByExcept('main')}
            />
            <details className="dd-details">
              <summary>Seeds &amp; discovery</summary>
              <SourcingEditor
                key={JSON.stringify([state.seedSource, state.discovery])}
                source={state.seedSource}
                discovery={state.discovery}
                playlists={playlists}
                busy={busy}
                onSave={(changes) => saveSourcing('main', changes)}
              />
            </details>
          </Card>

          {extras.map((e) => (
            <ExtraPlaylistEditor
              key={`${e.id}-${JSON.stringify(e.playlistOptions)}-${e.name}`}
              extra={e}
              playlists={playlists}
              usedBy={usedByExcept(e.id)}
              busy={busy}
              onSave={(changes) => saveExtra(e.id, changes)}
              onPick={(id) => choosePlaylist(id, e.id)}
              onRemove={() => removeExtra(e)}
              onSaveSourcing={(changes) => saveSourcing(e.id, changes)}
            />
          ))}

          {extras.length < (state.maxExtraPlaylists || 5) ? (
            <Card title="Add a playlist">
              <Help>
                More daily playlists with their own sound, e.g. “Daily Chill”. Same
                filters, never the same songs on the same day. Up to {state.maxExtraPlaylists || 5}.
              </Help>
              <div className="dd-grid-2">
                <Field label="Name">
                  <input
                    className="dd-input"
                    value={newExtraName}
                    placeholder="e.g. Daily Chill"
                    onChange={(e) => setNewExtraName(e.target.value)}
                  />
                </Field>
                <Field label="Starting sound">
                  <select className="dd-select" value={newExtraPreset} onChange={(e) => setNewExtraPreset(e.target.value)}>
                    {Object.entries(PRESET_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>{label}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <Button variant="primary" disabled={busy} onClick={addExtra}>Add playlist</Button>
            </Card>
          ) : null}
        </>
      ) : null}

      {tab === 'filters' ? (
        <>
          <TasteFitCard profile={tasteProfile} value={filters.tasteFit} onChange={(patch) => set({ tasteFit: { ...TASTE_DEFAULTS, ...(filters.tasteFit || {}), ...patch } })} />
          <Card title="Genres and audiobooks">
            <Help>
              A song is skipped if one of its artists has a genre tag
              containing one of these words (accents are ignored). Spotify no
              longer provides genres, so the tags come from MusicBrainz.
            </Help>
            <GenreStatus status={genreStatus} />
            <div className="dd-chips">
              {filters.blockedGenres.map((g) => (
                <Chip key={g} onRemove={() => set({ blockedGenres: filters.blockedGenres.filter((x) => x !== g) })}>
                  {g}
                </Chip>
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
                    set({ blockedGenres: [...filters.blockedGenres, newGenre.trim()] });
                    setNewGenre('');
                  }
                }}
              />
            </Field>
            <Check
              checked={filters.blockAudiobookPatterns}
              onChange={(v) => set({ blockAudiobookPatterns: v })}
              title="Skip audiobook-looking songs"
              desc="Titles like “Kapitel 12”, “Chapter 4”, “Folge 7”; albums with “Hörbuch”, “Hörspiel”, “ungekürzt”."
            />
            <div className="dd-inline-field" style={{ marginTop: 12 }}>
              Skip songs longer than
              <input
                className="dd-input inline"
                type="number"
                min="0"
                value={filters.maxDurationMinutes}
                onChange={(e) => set({ maxDurationMinutes: e.target.value })}
                aria-label="Maximum length in minutes"
                style={{ width: 90 }}
              />
              minutes (0 = no limit)
            </div>
          </Card>

          <Card title="Blocked artists">
            {filters.blockedArtists.length === 0 ? (
              <Empty>None yet. Block artists from your latest songs.</Empty>
            ) : (
              <div className="dd-chips">
                {filters.blockedArtists.map((a) => (
                  <Chip key={a.id} disabled={busy} removeLabel="Unblock" onRemove={() => unblock(a)}>
                    {a.name}
                  </Chip>
                ))}
              </div>
            )}
          </Card>

          <Card title="Language">
            <Check
              checked={lang.enabled}
              onChange={(v) => setLang({ enabled: v })}
              title="Only keep songs in these languages"
              desc="A best guess: Spotify has no language field. Instrumentals are always kept."
            />
            {lang.enabled ? (
              <>
                <div className="dd-chips" style={{ marginTop: 8 }}>
                  {LANGUAGE_OPTIONS.map(([code, label]) => (
                    <button
                      key={code}
                      className="dd-filterchip"
                      aria-pressed={lang.allowed.includes(code)}
                      onClick={() => toggleLang(code)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {lang.allowed.length === 0 ? (
                  <Notice kind="warn">Pick at least one language, otherwise nothing is filtered.</Notice>
                ) : null}
                <Field label="Songs whose language is unknown" hint="“Drop” is stricter but removes many songs, since lyrics are missing for a lot of newer or smaller artists.">
                  <select className="dd-select" value={lang.unknown} onChange={(e) => setLang({ unknown: e.target.value })}>
                    <option value="keep">Keep them</option>
                    <option value="drop">Drop them</option>
                  </select>
                </Field>
                <details className="dd-details">
                  <summary>How the language is found</summary>
                  <Help>
                    Per song, in this order: the lyrics (LRCLIB; most reliable,
                    but not every song has lyrics there), language words in the
                    artist’s genre tags (“german hip hop”, “schlager”), and the
                    artist’s home country from MusicBrainz (weakest: a German band
                    can sing English). Results are cached; each run looks up a
                    limited number of new songs and checks the rest on the
                    following days. Songs not checked yet are kept. For “no
                    Schlager” and similar, the genre list is the more reliable tool.
                  </Help>
                  <Check
                    checked={lang.useLyrics}
                    onChange={(v) => setLang({ useLyrics: v })}
                    title="Look up lyrics"
                    desc="Sends artist and song title to lrclib.net."
                  />
                  <Check
                    checked={lang.useMusicBrainz}
                    onChange={(v) => setLang({ useMusicBrainz: v })}
                    title="Use the artist’s home country as a fallback"
                    desc="Sends the artist name to musicbrainz.org, 1 request per second."
                  />
                  <div className="dd-inline-field" style={{ marginTop: 12 }}>
                    New lookups per run
                    <input
                      className="dd-input inline"
                      type="number"
                      min="5"
                      max="200"
                      value={lang.maxLookups}
                      onChange={(e) => setLang({ maxLookups: e.target.value })}
                      aria-label="New lookups per run"
                      style={{ width: 90 }}
                    />
                  </div>
                </details>
              </>
            ) : null}
          </Card>

          <LocaleExtras filters={filters} set={set} languageOptions={LANGUAGE_OPTIONS} />

          <Card title="AI-generated music">
            <Help>
              Best effort: no service catches all AI music. Blocking artists is the reliable tool.
              (There is no AI label in Deezer’s public data, so that check is gone.)
            </Help>
            <Check
              checked={filters.ai.heuristics}
              onChange={(v) => setAi({ heuristics: v })}
              title="Flag suspicious artists"
              desc="Artists with no genre tags and many releases in the last 12 months. Only judged after their genre lookup has run."
            />
            {filters.ai.heuristics ? (
              <div className="dd-inline-field" style={{ paddingLeft: 34 }}>
                At least
                <input
                  className="dd-input inline"
                  type="number"
                  min="1"
                  value={filters.ai.heuristicReleaseThreshold}
                  onChange={(e) => setAi({ heuristicReleaseThreshold: e.target.value })}
                  aria-label="Release threshold"
                  style={{ width: 80 }}
                />
                releases, then
                <select
                  className="dd-select inline"
                  value={filters.ai.heuristicAction}
                  onChange={(e) => setAi({ heuristicAction: e.target.value })}
                >
                  <option value="flag">only list them for review</option>
                  <option value="block">also keep them out</option>
                </select>
              </div>
            ) : null}
            {state.flaggedArtists.length > 0 ? (
              <>
                <div className="dd-subhead">Flagged as possibly AI</div>
                {state.flaggedArtists.map((a) => (
                  <div key={a.id} className="dd-btn-row" style={{ minHeight: 44 }}>
                    <span style={{ fontWeight: 600 }}>{a.name}</span>
                    <Tag color="amber">{a.reason}</Tag>
                    <Button variant="link" disabled={busy} onClick={() => block(a)}>Block</Button>
                    <Button variant="link" disabled={busy} onClick={() => dismiss(a)}>Not AI</Button>
                  </div>
                ))}
              </>
            ) : null}
          </Card>

          {state.recentlyBlocked.length > 0 ? (
            <Card title={`Kept out of the last playlist (${state.recentlyBlocked.length})`}>
              <ul className="dd-tracks">
                {state.recentlyBlocked.map((t) => (
                  <TrackItem key={t.id} t={t} tags={[<Tag key="r" color="red">{t.reason}</Tag>]} />
                ))}
              </ul>
            </Card>
          ) : null}

          <div className="dd-savebar" data-dirty={filtersDirty}>
            <span className="dd-muted">{filtersDirty ? 'Unsaved changes' : 'All changes saved'}</span>
            <Button variant="primary" disabled={busy || !filtersDirty} onClick={save}>
              Save filters
            </Button>
          </div>
        </>
      ) : null}

      {tab === 'features' ? (
        <>
          <Card title="Smart features">
            <SongCardToggle />
            <Check
              checked={features.noRepeat !== false}
              disabled={busy}
              onChange={(v) => setFeature({ noRepeat: v })}
              title="Never repeat a song"
              desc={`New songs always come first; older suggestions only fill up when there aren’t enough new ones. ${state.historyCount} songs suggested so far.`}
            />
            <Check
              checked={features.learning !== false}
              disabled={busy}
              onChange={(v) => setFeature({ learning: v })}
              title="Learn from what I play and like"
              desc={(
                <>
                  Liked songs steer the next playlist; artists you keep passing
                  over show up less and eventually not at all. “Passed over”
                  means not played on a day you did listen to the playlist.
                  {taste.lastLearnedAt
                    ? ` So far: ${taste.likedArtists} artists you like, ${taste.avoidedArtists} avoided. Last checked ${fmtDate(taste.lastLearnedAt)}.`
                    : ' Nothing learned yet.'}
                </>
              )}
            />
            <Check
              checked={features.releaseRadar !== false}
              disabled={busy || features.learning === false}
              onChange={(v) => setFeature({ releaseRadar: v })}
              title="Release radar"
              desc="New releases (last 4 weeks) from up to 10 artists you like most go to the top of Discover Daily, at most 5 a day. Needs learning."
            />
            <DeepCutsSetting features={features} setFeature={setFeature} busy={busy} />
            <div className="dd-card-foot">
              <Button variant="link" disabled={busy} onClick={resetTaste}>Reset what was learned</Button>
            </div>
          </Card>

          <DailyMix features={features} playlists={playlists} setFeature={setFeature} busy={busy} mixStats={state.mixStats} />

          <FeedbackPlaylists
            state={state}
            busy={busy}
            setFeature={setFeature}
            onSync={syncFeedback}
          />

          <GeminiCurator state={state} busy={busy} setFeature={setFeature} />

          <AiEditor state={state} user={user} busy={busy} setFeature={setFeature} onError={setError} />

          <Card title="Archive">
            <Help>
              Collects your Discover Daily songs in a separate playlist, so
              nothing is lost when the daily playlist is replaced. Songs are only
              added, never removed.
            </Help>
            <Field label="When">
              <select
                className="dd-select"
                value={features.archive || 'daily'}
                disabled={busy}
                onChange={(e) => setFeature({ archive: e.target.value })}
              >
                <option value="daily">Add every day’s songs</option>
                <option value="weekly">Add the week’s songs every Sunday</option>
                <option value="off">Off</option>
              </select>
            </Field>
            <PlaylistPicker
              playlists={playlists}
              value={(state.archive && state.archive.playlistId) || null}
              onChange={(id) => choosePlaylist(id, 'archive')}
              disabled={busy || features.archive === 'off'}
              usedBy={usedByExcept('archive')}
              newLabel={'Create a new "Discover Daily Archiv" playlist'}
              appends
            />
            <Help>
              {state.archive && state.archive.playlistId ? (
                <>
                  <a href={`https://open.spotify.com/playlist/${state.archive.playlistId}`} target="_blank" rel="noopener noreferrer">
                    Open archive in Spotify
                  </a>
                  {state.archive.lastArchivedAt
                    ? ` · last run ${fmtDate(state.archive.lastArchivedAt)}, ${state.archive.lastCount} songs added`
                    : ''}
                </>
              ) : (
                'It is created on the next update.'
              )}
            </Help>
          </Card>

          <Card
            title="ListenBrainz"
            actions={<Tag>optional</Tag>}
            footer={(
              <>
                <Button
                  variant="primary"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const body = { username: lb.username, useAsSeed: lb.useAsSeed };
                      if (lb.token) body.token = lb.token;
                      apply(await DiscoverDailyHelper.updateListenbrainz(user.userId, user.refreshToken, body));
                    }, 'ListenBrainz settings saved.')}
                >
                  Save
                </Button>
                <Button
                  disabled={busy || !lb.username}
                  onClick={() =>
                    run(async () => {
                      const r = await DiscoverDailyHelper.testListenbrainz(user.userId, user.refreshToken, {
                        username: lb.username,
                        token: lb.token,
                      });
                      setMessage(`ListenBrainz: ${r.result.message}`);
                    })}
                >
                  Test connection
                </Button>
              </>
            )}
          >
            <Help>
              Similar songs from ListenBrainz when the main source finds too
              few, and optionally your most played songs as seeds. The token is
              stored encrypted and never shown again.
            </Help>
            <div className="dd-grid-2">
              <Field label="Username">
                <input className="dd-input" value={lb.username} onChange={(e) => setLb({ ...lb, username: e.target.value })} />
              </Field>
              <Field label="User token">
                <input
                  className="dd-input"
                  type="password"
                  autoComplete="off"
                  placeholder={state.listenbrainz && state.listenbrainz.hasToken ? 'Saved (type to replace)' : 'Optional'}
                  value={lb.token}
                  onChange={(e) => setLb({ ...lb, token: e.target.value })}
                />
              </Field>
            </div>
            <Check checked={lb.useAsSeed} onChange={(v) => setLb({ ...lb, useAsSeed: v })} title="Use my ListenBrainz top songs as seeds" />
          </Card>
        </>
      ) : null}

      {tab === 'songs' ? (
        <Card title="Your latest songs">
          <Help>
            Thumbs teach the app what you like; thumbs down also keeps a song out for good.
            “More like this” fills your “Discover Daily Bonus” playlist right away.
            {state.bonus && state.bonus.seed ? (
              <>
                {' '}Last bonus: {state.bonus.seed.name} ({state.bonus.count} songs).{' '}
                <a href={`https://open.spotify.com/playlist/${state.bonus.playlistId}`} target="_blank" rel="noopener noreferrer">
                  Open in Spotify
                </a>
              </>
            ) : null}
          </Help>
          {state.geminiConfigured && state.recentTracks.length ? (
            <p>
              <Button variant="secondary" size="sm" disabled={busy} onClick={explain}>
                Explain with Gemini
              </Button>{' '}
              <span className="dd-help">Sends these song titles, artists and your thumbs to Google Gemini.</span>
            </p>
          ) : null}
          {state.recentTracks.length === 0 ? (
            <Empty>Nothing yet. This fills after the next update.</Empty>
          ) : (
            <ul className="dd-tracks">{state.recentTracks.map(trackItem)}</ul>
          )}
          {extras
            .filter((e) => (e.recentTracks || []).length)
            .map((e) => (
              <details key={e.id} className="dd-details">
                <summary>{`In ${e.name}`}</summary>
                <ul className="dd-tracks">{e.recentTracks.map(trackItem)}</ul>
              </details>
            ))}
        </Card>
      ) : null}

      {tab === 'mail' ? (
        <Card
          title="Weekly mail"
          footer={(
            <>
              <Button variant="primary" disabled={busy || !smtpReady} onClick={saveMail}>Save</Button>
              <Button disabled={busy || !mail.address || !smtpReady} onClick={testMail}>Send a test mail</Button>
            </>
          )}
        >
          <Help>
            Once a week: that week’s songs with covers and thumbs up/down links that count as ratings.
          </Help>
          {!smtpReady ? (
            <Notice kind="warn">
              The server can’t send mail yet. Set up SMTP on the Admin page
              (Server settings → Weekly mail).
            </Notice>
          ) : null}
          <Check checked={!!mail.enabled} disabled={!smtpReady} onChange={(v) => setMail({ enabled: v })} title="Send me the weekly mail" />
          <div className="dd-grid-2" style={{ marginTop: 12 }}>
            <Field label="Address">
              <input className="dd-input" type="email" disabled={!smtpReady} value={mail.address} onChange={(e) => setMail({ address: e.target.value })} />
            </Field>
            <Field label="Day" hint="Sent after the daily update.">
              <select className="dd-select" disabled={!smtpReady} value={mail.day} onChange={(e) => setMail({ day: Number(e.target.value) })}>
                {WEEKDAYS.map((d, i) => (
                  <option key={d} value={i}>{d}</option>
                ))}
              </select>
            </Field>
          </div>
          {state.mail && state.mail.lastSentAt ? <Help>{`Last sent ${fmtDate(state.mail.lastSentAt)}.`}</Help> : null}
        </Card>
      ) : null}
    </Shell>
  );
}
