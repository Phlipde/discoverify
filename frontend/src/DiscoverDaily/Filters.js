/* eslint-disable react/button-has-type */
/* eslint-disable jsx-a11y/label-has-associated-control */
import React, { useEffect, useState } from 'react';
import CircularProgress from '@material-ui/core/CircularProgress';
import Slider from '@material-ui/core/Slider';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import PlaylistPicker from '../components/PlaylistPicker';
import LocaleExtras from './LocaleExtras';
import SliderInfo from '../components/SliderInfo';
import SourcingEditor from '../components/SourcingEditor';
import SLIDER_INFO, { SLIDER_ORDER, RANGE_HINT } from '../helpers/sliderInfo';

import './discoverDaily.scss';

const box = {
  background: '#181818',
  borderRadius: 8,
  padding: '16px 20px',
  marginBottom: 16,
  color: '#fff',
  textAlign: 'left',
};
const small = { color: '#b3b3b3', fontSize: 13 };
const chip = {
  display: 'inline-block',
  background: '#333',
  borderRadius: 16,
  padding: '2px 10px',
  margin: '0 6px 6px 0',
};
const linkBtn = {
  background: 'none',
  border: 'none',
  color: '#1db954',
  cursor: 'pointer',
  padding: '0 4px',
  fontSize: 14,
};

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
    <div style={{ borderTop: '1px solid #333', paddingTop: 12, marginTop: 12 }}>
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        style={{ width: '100%', padding: 6, fontWeight: 600, marginBottom: 8 }}
      />
      <PlaylistPicker
        playlists={playlists}
        value={extra.playlistId}
        onChange={onPick}
        disabled={busy}
        usedBy={usedBy}
        newLabel={`Create a new "${extra.name}" playlist`}
      />
      <p style={{ ...small, marginTop: 8 }}>
        {last
          ? `Last update: ${new Date(last.at).toLocaleString()}, ${last.count} songs (${last.fresh} new).`
          : 'Not filled yet; this happens on the next update.'}
      </p>
      <details style={{ marginBottom: 6 }}>
        <summary style={{ cursor: 'pointer', color: '#1db954' }}>Seeds &amp; discovery</summary>
        <SourcingEditor
          key={JSON.stringify([extra.seedSource, extra.discovery])}
          source={extra.seedSource}
          discovery={extra.discovery}
          playlists={playlists}
          busy={busy}
          onSave={onSaveSourcing}
        />
      </details>
      <details>
        <summary style={{ cursor: 'pointer', color: '#1db954' }}>Sound settings</summary>
        <p style={small}>{RANGE_HINT}</p>
        {SLIDER_ORDER.map((key) => (
          <div key={key} style={{ marginBottom: 10 }}>
            <strong>{SLIDER_INFO[key].title}</strong>
            <SliderInfo name={key} part="what" />
            <Slider
              value={opts[key]}
              min={0}
              max={100}
              valueLabelDisplay="auto"
              onChange={(e, v) => setOpts({ ...opts, [key]: v })}
              style={{ color: '#1db954' }}
            />
            <SliderInfo name={key} part="ends" value={opts[key]} />
          </div>
        ))}
      </details>
      <div style={{ marginTop: 8 }}>
        <button
          className="btn btn-primary spotify-button"
          disabled={busy || !dirty}
          onClick={() => onSave({ name, playlistOptions: opts })}
          style={{ marginRight: 8 }}
        >
          Save
        </button>
        <button style={linkBtn} disabled={busy} onClick={onRemove}>
          remove
        </button>
      </div>
    </div>
  );
}

const LANGUAGE_OPTIONS = [
  ['de', 'Deutsch'], ['en', 'English'], ['fr', 'Français'], ['es', 'Español'],
  ['it', 'Italiano'], ['pt', 'Português'], ['nl', 'Nederlands'],
  ['sv', 'Svenska'], ['tr', 'Türkçe'], ['pl', 'Polski'],
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default function DiscoverDailyFilters() {
  const [user, setUser] = useState(null);
  const [state, setState] = useState(null);
  const [filters, setFilters] = useState(null);
  const [playlists, setPlaylists] = useState([]);
  const [playlistId, setPlaylistId] = useState(null);
  const [archivePlaylistId, setArchivePlaylistId] = useState(null);
  const [newExtraName, setNewExtraName] = useState('');
  const [newExtraPreset, setNewExtraPreset] = useState('chill');
  const [newGenre, setNewGenre] = useState('');
  const [mailDraft, setMailDraft] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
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
    try {
      const result = await fn();
      if (okMessage) setMessage(okMessage);
      return result;
    } catch (e) {
      setMessage(`Something went wrong: ${e.message}`);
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
      apply(await DiscoverDailyHelper.getFilters(usr.userId, usr.refreshToken));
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
    return (
      <div className="DiscoverDailyMain" style={{ padding: 40, color: '#fff' }}>
        {message || <CircularProgress />}
      </div>
    );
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

  const thumb = (active) => ({
    ...linkBtn,
    fontSize: 16,
    opacity: active ? 1 : 0.35,
    filter: active ? 'none' : 'grayscale(1)',
  });

  const renderTrack = (t) => {
    const r = (state.ratings || {})[t.id] || 0;
    return (
      <div key={t.id} style={{ marginBottom: 6 }}>
        <button style={thumb(r === 1)} disabled={busy} title="Thumbs up" onClick={() => rate(t, 1)}>
          <span role="img" aria-label="thumbs up">👍</span>
        </button>
        <button style={thumb(r === -1)} disabled={busy} title="Thumbs down" onClick={() => rate(t, -1)}>
          <span role="img" aria-label="thumbs down">👎</span>
        </button>{' '}
        {t.name} <span style={small}>{t.album ? `· ${t.album}` : ''}</span>
        <button style={linkBtn} disabled={busy} onClick={() => moreLikeThis(t)}>
          more like this
        </button>
        <div style={{ ...small, marginLeft: 52 }}>
          {t.artists.map((a) => (
            <span key={a.id} style={{ marginRight: 10 }}>
              {a.name}
              {blockedIds.has(a.id) ? (
                ' (blocked)'
              ) : (
                <button style={linkBtn} disabled={busy} onClick={() => block(a)}>
                  block
                </button>
              )}
            </span>
          ))}
        </div>
      </div>
    );
  };

  const blockedIds = new Set(filters.blockedArtists.map((a) => a.id));

  return (
    <div
      className="DiscoverDailyMain"
      style={{ padding: '30px 5vw', overflowY: 'auto', height: '100vh' }}
    >
      <div style={{ maxWidth: 800, margin: '0 auto' }}>
        <h2 style={{ color: '#fff', textAlign: 'left' }}>
          Filters &amp; Playlist
        </h2>
        <button
          className="btn btn-primary spotify-button"
          onClick={() => {
            window.location = window.location.origin;
          }}
          style={{ marginBottom: 16 }}
        >
          Back
        </button>{' '}
        <button
          className="btn btn-primary spotify-button"
          onClick={() => {
            window.location = `${window.location.origin}/stats`;
          }}
          style={{ marginBottom: 16 }}
        >
          Stats
        </button>{' '}
        <button
          className="btn btn-primary spotify-button"
          onClick={() => {
            window.location = `${window.location.origin}/preview`;
          }}
          style={{ marginBottom: 16 }}
        >
          Dry run
        </button>{' '}
        <button
          className="btn btn-primary spotify-button"
          onClick={() => {
            window.location = `${window.location.origin}/skipped`;
          }}
          style={{ marginBottom: 16 }}
        >
          Übersprungen
        </button>
        {message ? <p style={{ color: '#1db954' }}>{message}</p> : null}

        <div style={box}>
          <h4>Target playlist</h4>
          <p style={small}>
            Pick one of your own playlists, or let the app create &quot;Discover
            Daily&quot;. The chosen playlist is completely replaced on every
            update.
          </p>
          <PlaylistPicker
            playlists={playlists}
            value={playlistId}
            onChange={(id) => choosePlaylist(id, 'main')}
            disabled={busy}
            usedBy={usedByExcept('main')}
          />
          <details style={{ marginTop: 10 }}>
            <summary style={{ cursor: 'pointer', color: '#1db954' }}>
              Seeds &amp; discovery
            </summary>
            <SourcingEditor
              key={JSON.stringify([state.seedSource, state.discovery])}
              source={state.seedSource}
              discovery={state.discovery}
              playlists={playlists}
              busy={busy}
              onSave={(changes) => saveSourcing('main', changes)}
            />
          </details>
          <div style={{ marginTop: 12 }}>
            <button
              className="btn btn-primary spotify-button"
              disabled={busy}
              onClick={updateNow}
            >
              Update all my playlists now
            </button>
            <span style={{ ...small, marginLeft: 8 }}>
              Takes up to a minute. Otherwise it runs every morning.
            </span>
          </div>
        </div>

        <div style={box}>
          <h4>ListenBrainz (optional)</h4>
          <p style={small}>
            Alternative to Last.fm (which now needs a paid Pro plan for API
            keys): similar songs from ListenBrainz when the main source finds
            too few, and optionally your most played songs as seeds. The token
            is stored encrypted and never shown again.
          </p>
          <input
            placeholder="ListenBrainz username"
            value={lb.username}
            onChange={(e) => setLb({ ...lb, username: e.target.value })}
            style={{ width: '100%', padding: 6, marginBottom: 8 }}
          />
          <input
            type="password"
            autoComplete="off"
            placeholder={
              state.listenbrainz && state.listenbrainz.hasToken
                ? 'Token saved (type to replace)'
                : 'User token (optional)'
            }
            value={lb.token}
            onChange={(e) => setLb({ ...lb, token: e.target.value })}
            style={{ width: '100%', padding: 6, marginBottom: 8 }}
          />
          <label style={{ display: 'block', marginBottom: 8 }}>
            <input
              type="checkbox"
              checked={lb.useAsSeed}
              onChange={(e) => setLb({ ...lb, useAsSeed: e.target.checked })}
            />{' '}
            Use my ListenBrainz top songs as seeds
          </label>
          <button
            className="btn btn-primary spotify-button"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const body = { username: lb.username, useAsSeed: lb.useAsSeed };
                if (lb.token) body.token = lb.token;
                apply(await DiscoverDailyHelper.updateListenbrainz(user.userId, user.refreshToken, body));
              }, 'ListenBrainz settings saved.')
            }
          >
            Save
          </button>{' '}
          <button
            className="btn btn-primary spotify-button"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const r = await DiscoverDailyHelper.testListenbrainz(user.userId, user.refreshToken, {
                  username: lb.username,
                  token: lb.token,
                });
                setMessage(`ListenBrainz: ${r.result.message}`);
              })
            }
          >
            Verbindung testen
          </button>
        </div>

        <div style={box}>
          <h4>Smart features</h4>
          <label style={{ display: 'block' }}>
            <input
              type="checkbox"
              checked={features.noRepeat !== false}
              disabled={busy}
              onChange={(e) => setFeature({ noRepeat: e.target.checked })}
            />{' '}
            Never repeat a song. New songs always come first; older suggestions
            only fill up when there aren&apos;t enough new ones.
          </label>
          <p style={{ ...small, marginLeft: 22 }}>
            {state.historyCount} songs suggested so far.
          </p>

          <label style={{ display: 'block', marginTop: 8 }}>
            <input
              type="checkbox"
              checked={features.learning !== false}
              disabled={busy}
              onChange={(e) => setFeature({ learning: e.target.checked })}
            />{' '}
            Learn from what I play and like
          </label>
          <p style={{ ...small, marginLeft: 22 }}>
            Before each update the app checks which songs from the last playlist
            you played or liked. Liked songs steer the next playlist, and artists
            you keep passing over show up less and eventually not at all.
            Spotify doesn&apos;t report real skips, so &quot;passed over&quot;
            means: not played on a day you did listen to the playlist.
            {taste.lastLearnedAt
              ? ` So far: ${taste.likedArtists} artists you like, ${taste.avoidedArtists} avoided. Last checked ${new Date(taste.lastLearnedAt).toLocaleString()}.`
              : ' Nothing learned yet.'}{' '}
            <button style={linkBtn} disabled={busy} onClick={resetTaste}>
              reset
            </button>
          </p>

          <label style={{ display: 'block', marginTop: 8 }}>
            <input
              type="checkbox"
              checked={features.releaseRadar !== false}
              disabled={busy || features.learning === false}
              onChange={(e) => setFeature({ releaseRadar: e.target.checked })}
            />{' '}
            Release radar
          </label>
          <p style={{ ...small, marginLeft: 22 }}>
            New releases (last 4 weeks) from up to 10 artists you like most go
            to the top of Discover Daily, at most 5 a day. Needs learning to
            be on.
          </p>

          <label style={{ display: 'block', marginTop: 8 }}>
            Archive:{' '}
            <select
              value={features.archive || 'daily'}
              disabled={busy}
              onChange={(e) => setFeature({ archive: e.target.value })}
            >
              <option value="daily">add every day&apos;s songs</option>
              <option value="weekly">add the week&apos;s songs every Sunday</option>
              <option value="off">off</option>
            </select>
          </label>
          <div style={{ margin: '6px 0' }}>
            <PlaylistPicker
              playlists={playlists}
              value={(state.archive && state.archive.playlistId) || null}
              onChange={(id) => choosePlaylist(id, 'archive')}
              disabled={busy || features.archive === 'off'}
              usedBy={usedByExcept('archive')}
              newLabel={'Create a new "Discover Daily Archiv" playlist'}
              appends
            />
          </div>
          <p style={{ ...small, marginLeft: 0 }}>
            Collects the songs of your Discover Daily playlist in a separate
            playlist, so nothing is lost when the daily playlist is replaced.
            Songs are only added, never removed.
            {state.archive && state.archive.playlistId ? (
              <>
                {' '}
                <a
                  href={`https://open.spotify.com/playlist/${state.archive.playlistId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: '#1db954' }}
                >
                  Open archive
                </a>
                {state.archive.lastArchivedAt
                  ? ` · last run ${new Date(state.archive.lastArchivedAt).toLocaleString()}, ${state.archive.lastCount} songs added`
                  : ''}
              </>
            ) : (
              ' It is created on the next update.'
            )}
          </p>
        </div>

        <div style={box}>
          <h4>More playlists</h4>
          <p style={small}>
            Extra daily playlists with their own sound, e.g. &quot;Daily
            Chill&quot; and &quot;Daily Energy&quot;. They share your filters
            and never contain the same songs as your other playlists on the
            same day. Up to {state.maxExtraPlaylists || 5}.
          </p>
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
            <div style={{ borderTop: extras.length ? '1px solid #333' : 'none', paddingTop: 12, marginTop: 12 }}>
              <input
                value={newExtraName}
                placeholder="Name, e.g. Daily Chill"
                onChange={(e) => setNewExtraName(e.target.value)}
                style={{ padding: 6, marginRight: 8, width: 220 }}
              />
              <select
                value={newExtraPreset}
                onChange={(e) => setNewExtraPreset(e.target.value)}
                style={{ padding: 6, marginRight: 8 }}
              >
                {Object.entries(PRESET_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
              <button
                className="btn btn-primary spotify-button"
                disabled={busy}
                onClick={addExtra}
              >
                Add playlist
              </button>
            </div>
          ) : null}
        </div>

        <div style={box}>
          <h4>Blocked genres</h4>
          <p style={small}>
            A track is skipped if any of its artists has a Spotify genre containing
            one of these words (accents are ignored).
          </p>
          <div>
            {filters.blockedGenres.map((g) => (
              <span key={g} style={chip}>
                {g}
                <button
                  style={linkBtn}
                  onClick={() =>
                    set({
                      blockedGenres: filters.blockedGenres.filter((x) => x !== g),
                    })
                  }
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <input
            value={newGenre}
            placeholder="add a genre keyword, e.g. hörspiel"
            onChange={(e) => setNewGenre(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newGenre.trim()) {
                set({
                  blockedGenres: [...filters.blockedGenres, newGenre.trim()],
                });
                setNewGenre('');
              }
            }}
            style={{ width: '100%', padding: 6, marginTop: 6 }}
          />

          <label style={{ display: 'block', marginTop: 12 }}>
            <input
              type="checkbox"
              checked={filters.blockAudiobookPatterns}
              onChange={(e) => set({ blockAudiobookPatterns: e.target.checked })}
            />{' '}
            Skip audiobook-looking tracks (titles like &quot;Kapitel 12&quot;,
            &quot;Chapter 4&quot;, &quot;Folge 7&quot;; albums with
            &quot;Hörbuch&quot;, &quot;Hörspiel&quot;, &quot;ungekürzt&quot;)
          </label>
          <label style={{ display: 'block', marginTop: 8 }}>
            Skip tracks longer than{' '}
            <input
              type="number"
              min="0"
              value={filters.maxDurationMinutes}
              onChange={(e) => set({ maxDurationMinutes: e.target.value })}
              style={{ width: 70 }}
            />{' '}
            minutes (0 = no limit)
          </label>
        </div>

        <div style={box}>
          <h4>Language</h4>
          <p style={small}>
            Spotify has no language field, so this is a best guess. Per song it
            checks, in this order: the lyrics (LRCLIB, language detected from
            common words; most reliable, but not every song has lyrics there),
            language words in the artist&apos;s genre tags (&quot;german hip
            hop&quot;, &quot;schlager&quot;), and the artist&apos;s home country
            from MusicBrainz (weakest: a German band can sing English). Results
            are cached; each run only looks up a limited number of new songs, the
            rest is checked on the following days. Songs that have not been
            checked yet are kept.
          </p>
          <label style={{ display: 'block' }}>
            <input
              type="checkbox"
              checked={lang.enabled}
              onChange={(e) => setLang({ enabled: e.target.checked })}
            />{' '}
            Only keep songs in these languages
          </label>
          {lang.enabled ? (
            <>
              <div style={{ margin: '8px 0' }}>
                {LANGUAGE_OPTIONS.map(([code, label]) => (
                  <label key={code} style={{ display: 'inline-block', marginRight: 14 }}>
                    <input
                      type="checkbox"
                      checked={lang.allowed.includes(code)}
                      onChange={() => toggleLang(code)}
                    />{' '}
                    {label}
                  </label>
                ))}
              </div>
              {lang.allowed.length === 0 ? (
                <p style={small}>Pick at least one language, otherwise nothing is filtered.</p>
              ) : null}
              <label style={{ display: 'block', marginTop: 8 }}>
                Songs whose language could not be found out:{' '}
                <select
                  value={lang.unknown}
                  onChange={(e) => setLang({ unknown: e.target.value })}
                >
                  <option value="keep">keep them</option>
                  <option value="drop">drop them</option>
                </select>
              </label>
              <p style={small}>
                Instrumentals are always kept. &quot;Drop&quot; is stricter but
                removes many songs, since lyrics are missing for a lot of newer
                or smaller artists.
              </p>
              <label style={{ display: 'block' }}>
                <input
                  type="checkbox"
                  checked={lang.useLyrics}
                  onChange={(e) => setLang({ useLyrics: e.target.checked })}
                />{' '}
                Look up lyrics (sends artist and song title to lrclib.net)
              </label>
              <label style={{ display: 'block', marginTop: 4 }}>
                <input
                  type="checkbox"
                  checked={lang.useMusicBrainz}
                  onChange={(e) => setLang({ useMusicBrainz: e.target.checked })}
                />{' '}
                Use the artist&apos;s home country as a fallback (sends the artist name to musicbrainz.org, 1 request per second)
              </label>
              <label style={{ display: 'block', marginTop: 8 }}>
                New lookups per run{' '}
                <input
                  type="number"
                  min="5"
                  max="200"
                  value={lang.maxLookups}
                  onChange={(e) => setLang({ maxLookups: e.target.value })}
                  style={{ width: 70 }}
                />
              </label>
            </>
          ) : null}
          <p style={small}>
            For &quot;no Schlager&quot; and similar, the genre blocklist above is
            the more reliable tool.
          </p>
        </div>

        <LocaleExtras filters={filters} set={set} languageOptions={LANGUAGE_OPTIONS} />

        <div style={box}>
          <h4>AI-generated music</h4>
          <p style={small}>
            Best effort only: no service can reliably detect all AI music. Your
            blocked artists list is the most reliable tool.
          </p>
          <label style={{ display: 'block' }}>
            <input
              type="checkbox"
              checked={filters.ai.useDeezer}
              onChange={(e) => setAi({ useDeezer: e.target.checked })}
            />{' '}
            Check Deezer&apos;s AI label (experimental)
          </label>
          <label style={{ display: 'block', marginTop: 8 }}>
            <input
              type="checkbox"
              checked={filters.ai.heuristics}
              onChange={(e) => setAi({ heuristics: e.target.checked })}
            />{' '}
            Flag artists with no genres and at least{' '}
            <input
              type="number"
              min="1"
              value={filters.ai.heuristicReleaseThreshold}
              onChange={(e) =>
                setAi({ heuristicReleaseThreshold: e.target.value })
              }
              style={{ width: 60 }}
            />{' '}
            releases in the last 12 months, and{' '}
            <select
              value={filters.ai.heuristicAction}
              onChange={(e) => setAi({ heuristicAction: e.target.value })}
            >
              <option value="flag">only list them for review</option>
              <option value="block">also keep them out</option>
            </select>
          </label>
        </div>

        <button
          className="btn btn-primary spotify-button"
          disabled={busy}
          onClick={save}
          style={{ marginBottom: 16 }}
        >
          Save filters
        </button>

        {state.flaggedArtists.length > 0 ? (
          <div style={box}>
            <h4>Flagged as possibly AI</h4>
            {state.flaggedArtists.map((a) => (
              <div key={a.id}>
                {a.name} <span style={small}>({a.reason})</span>
                <button style={linkBtn} disabled={busy} onClick={() => block(a)}>
                  block
                </button>
                <button style={linkBtn} disabled={busy} onClick={() => dismiss(a)}>
                  not AI
                </button>
              </div>
            ))}
          </div>
        ) : null}

        <div style={box}>
          <h4>Blocked artists</h4>
          {filters.blockedArtists.length === 0 ? (
            <p style={small}>None yet. Block artists from the lists below.</p>
          ) : (
            filters.blockedArtists.map((a) => (
              <span key={a.id} style={chip}>
                {a.name}
                <button style={linkBtn} disabled={busy} onClick={() => unblock(a)}>
                  ×
                </button>
              </span>
            ))
          )}
        </div>

        <div style={box}>
          <h4>Weekly mail</h4>
          <p style={small}>
            Once a week you get a mail with that week&apos;s songs, covers and
            thumbs up/down links. A tap on a link asks once for confirmation and then
            counts as a rating, same as the buttons in the app.
          </p>
          {!mail.smtpConfigured && !(state.mail && state.mail.smtpConfigured) ? (
            <p style={{ color: '#f0a050' }}>
              The server has no SMTP settings yet (SMTP_HOST, MAIL_FROM, see the
              Unraid template), so no mail can be sent.
            </p>
          ) : null}
          <label style={{ display: 'block' }}>
            <input
              type="checkbox"
              checked={!!mail.enabled}
              onChange={(e) => setMail({ enabled: e.target.checked })}
            />{' '}
            Send me the weekly mail
          </label>
          <label style={{ display: 'block', marginTop: 8 }}>
            Address{' '}
            <input
              type="email"
              value={mail.address}
              onChange={(e) => setMail({ address: e.target.value })}
              style={{ width: 260 }}
            />
          </label>
          <label style={{ display: 'block', marginTop: 8 }}>
            Day{' '}
            <select value={mail.day} onChange={(e) => setMail({ day: Number(e.target.value) })}>
              {WEEKDAYS.map((d, i) => (
                <option key={d} value={i}>{d}</option>
              ))}
            </select>{' '}
            (sent after the daily update)
          </label>
          {state.mail && state.mail.lastSentAt ? (
            <p style={small}>Last sent {new Date(state.mail.lastSentAt).toLocaleString()}.</p>
          ) : null}
          <button style={{ marginTop: 10 }} disabled={busy} onClick={saveMail}>
            Save mail settings
          </button>{' '}
          <button disabled={busy || !mail.address} onClick={testMail}>
            Send test mail now
          </button>
        </div>

        <div style={box}>
          <h4>Your latest songs</h4>
          <p style={small}>
            <span role="img" aria-label="thumbs up">👍</span> /{' '}
            <span role="img" aria-label="thumbs down">👎</span> teach the app what you like (stronger than plays and
            likes; thumbs down also keeps the song out for good). &quot;More like
            this&quot; fills your &quot;Discover Daily Bonus&quot; playlist
            with songs around that one right away.
            {state.bonus && state.bonus.seed ? (
              <>
                {' '}Last bonus: {state.bonus.seed.name} ({state.bonus.count} songs){' '}
                <a
                  href={`https://open.spotify.com/playlist/${state.bonus.playlistId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: '#1db954' }}
                >
                  open
                </a>
              </>
            ) : null}
          </p>
          {state.recentTracks.length === 0 ? (
            <p style={small}>Nothing yet; this fills after the next update.</p>
          ) : (
            state.recentTracks.map(renderTrack)
          )}
          {extras
            .filter((e) => (e.recentTracks || []).length)
            .map((e) => (
              <details key={e.id} style={{ marginTop: 10 }}>
                <summary style={{ cursor: 'pointer', color: '#1db954' }}>
                  In {e.name}
                </summary>
                {e.recentTracks.map(renderTrack)}
              </details>
            ))}
        </div>

        {state.recentlyBlocked.length > 0 ? (
          <div style={box}>
            <h4>Kept out of the last playlist</h4>
            {state.recentlyBlocked.map((t) => (
              <div key={t.id} style={small}>
                {t.name} — {t.artists.map((a) => a.name).join(', ')}:{' '}
                {t.reason}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
