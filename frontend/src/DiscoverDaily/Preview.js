/* eslint-disable react/button-has-type */
/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import CircularProgress from '@material-ui/core/CircularProgress';
import Slider from '@material-ui/core/Slider';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import SliderInfo from '../components/SliderInfo';
import SLIDER_INFO, { SLIDER_ORDER } from '../helpers/sliderInfo';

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
const smallBtn = {
  background: '#1db954',
  border: 'none',
  borderRadius: 14,
  color: '#fff',
  padding: '4px 14px',
  fontSize: 14,
  marginRight: 8,
  cursor: 'pointer',
};
const SOURCE_LABEL = { reccobeats: 'ReccoBeats', lastfm: 'Last.fm', radar: 'Release radar' };
const BUCKET_LABEL = { new: 'new', yesterday: 'backfill', older: 'backfill', liked: 'in library' };

function Chip({ children, color = '#333' }) {
  return (
    <span style={{ background: color, borderRadius: 10, padding: '0 8px', fontSize: 12, marginRight: 6 }}>
      {children}
    </span>
  );
}

function TrackRow({ t, mark }) {
  const [open, setOpen] = useState(false);
  const color = mark === 'added' ? '#1db954' : mark === 'removed' ? '#c0392b' : null;
  return (
    <div style={{ padding: '6px 0', borderBottom: '1px solid #262626' }}>
      <div
        role="button"
        tabIndex={0}
        style={{ cursor: 'pointer', fontSize: 14 }}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => e.key === 'Enter' && setOpen(!open)}
      >
        {color ? <span style={{ color, fontWeight: 700, marginRight: 6 }}>{mark === 'added' ? '+' : '−'}</span> : null}
        <span style={small}>{t.position ? `${t.position}. ` : ''}</span>
        {t.name || t.id}{' '}
        <span style={small}>{(t.artists || []).map((a) => a.name).join(', ')}</span>{' '}
        {t.source ? <Chip>{SOURCE_LABEL[t.source]}</Chip> : null}
        {t.bucket ? <Chip color={t.bucket === 'new' ? '#1b5e35' : '#5a4a00'}>{BUCKET_LABEL[t.bucket]}</Chip> : null}
        {t.artistScore ? <Chip color={t.artistScore > 0 ? '#1b5e35' : '#5e1b1b'}>score {t.artistScore > 0 ? '+' : ''}{t.artistScore}</Chip> : null}
        <span style={{ ...small, marginLeft: 4 }}>{open ? '▲ why' : '▼ why'}</span>
      </div>
      {open ? (
        <ul style={{ ...small, margin: '4px 0 0 18px' }}>
          {(t.reasons || []).map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export default function DiscoverDailyPreview() {
  const [user, setUser] = useState(null);
  const [state, setState] = useState(null);
  const [profileId, setProfileId] = useState('main');
  const [result, setResult] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [progress, setProgress] = useState('');

  const profileSettings = (s, id) => {
    if (!s) return null;
    if (id === 'main') {
      return { playlistOptions: s.playlistOptions, discovery: s.discovery };
    }
    const e = (s.extraPlaylists || []).find((x) => x.id === id);
    return e ? { playlistOptions: e.playlistOptions, discovery: e.discovery } : null;
  };

  useEffect(() => {
    const stored = sessionStorage.getItem('discoverDaily_user');
    if (!stored || stored === 'null') {
      window.location = `${window.location.origin}/login`;
      return;
    }
    const usr = JSON.parse(stored);
    setUser(usr);
    DiscoverDailyHelper.getFilters(usr.userId, usr.refreshToken)
      .then((s) => {
        setState(s);
        setDraft(profileSettings(s, 'main'));
      })
      .catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (label, fn) => {
    setBusy(label);
    setProgress('');
    setError('');
    setMessage('');
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  const changes = () => {
    const cur = profileSettings(state, profileId);
    const o = {};
    if (JSON.stringify(draft.playlistOptions) !== JSON.stringify(cur.playlistOptions)) {
      o.playlistOptions = draft.playlistOptions;
    }
    if (draft.discovery !== cur.discovery) o.discovery = draft.discovery;
    return Object.keys(o).length ? o : null;
  };

  const doPreview = () =>
    run('preview', async () => {
      const res = await DiscoverDailyHelper.runPreview(user.userId, user.refreshToken, profileId, null, setProgress);
      setResult(res.preview);
    });

  const doCompare = () =>
    run('compare', async () => {
      const o = changes();
      if (!o) throw new Error('Change a slider first.');
      const res = await DiscoverDailyHelper.runPreview(user.userId, user.refreshToken, profileId, o, setProgress);
      setResult(res.preview);
    });

  const doApply = () =>
    run('apply', async () => {
      const o = changes();
      if (!o) return;
      let s;
      if (profileId === 'main') {
        if (o.playlistOptions) {
          await DiscoverDailyHelper.updatePlaylistOptions(o.playlistOptions, user.userId, user.refreshToken);
        }
        if (o.discovery !== undefined) {
          await DiscoverDailyHelper.updateSourcing(user.userId, user.refreshToken, 'main', { discovery: o.discovery });
        }
        s = await DiscoverDailyHelper.getFilters(user.userId, user.refreshToken);
      } else {
        s = await DiscoverDailyHelper.updateExtraPlaylist(user.userId, user.refreshToken, profileId, {
          playlistOptions: o.playlistOptions,
        });
        if (o.discovery !== undefined) {
          s = await DiscoverDailyHelper.updateSourcing(user.userId, user.refreshToken, profileId, { discovery: o.discovery });
        }
      }
      setState(s);
      setDraft(profileSettings(s, profileId));
      setMessage('Settings saved. They apply from the next update.');
    });

  if (!state || !draft) {
    return (
      <div className="DiscoverDailyMain" style={{ padding: 40, color: '#fff' }}>
        {error || <CircularProgress />}
      </div>
    );
  }

  const cur = profileSettings(state, profileId);
  const dirty = !!changes();
  const view = result && (result.changed || result.current);
  const removedIds = new Set(((result && result.diff && result.diff.removed) || []).map((t) => t.id));
  const addedIds = new Set(((result && result.diff && result.diff.added) || []).map((t) => t.id));

  return (
    <div className="DiscoverDailyMain" style={{ padding: '30px 5vw', overflowY: 'auto', height: '100vh' }}>
      <div style={{ maxWidth: 900, margin: '0 auto' }}>
        <h2 style={{ color: '#fff', textAlign: 'left' }}>Dry run</h2>
        <button
          className="btn btn-primary spotify-button"
          onClick={() => {
            window.location = `${window.location.origin}/filters`;
          }}
          style={{ marginBottom: 16 }}
        >
          Back
        </button>
        {message ? <p style={{ color: '#1db954', textAlign: 'left' }}>{message}</p> : null}
        {error ? <p style={{ color: '#ff6b6b', textAlign: 'left' }}>{error}</p> : null}

        <div style={box}>
          <p style={small}>
            Shows what today&apos;s playlist would contain and why, without
            touching Spotify or your history. Recommendations change a little
            from run to run, so a comparison runs both versions from the same
            seed songs.
          </p>
          <label>
            Playlist:{' '}
            <select
              value={profileId}
              disabled={!!busy}
              onChange={(e) => {
                setProfileId(e.target.value);
                setDraft(profileSettings(state, e.target.value));
                setResult(null);
              }}
            >
              <option value="main">Discover Daily</option>
              {(state.extraPlaylists || []).map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </label>{' '}
          <button style={smallBtn} disabled={!!busy} onClick={doPreview}>
            {busy === 'preview' ? 'Working…' : "Preview today's playlist"}
          </button>
          {busy === 'preview' || busy === 'compare' ? (
            <p style={{ ...small, marginTop: 8 }}>
              <CircularProgress size={14} style={{ color: '#1db954', marginRight: 8, verticalAlign: 'middle' }} />
              {progress || 'Gestartet'} (can take a few minutes)
            </p>
          ) : null}
        </div>

        <div style={box}>
          <h4>Try changes</h4>
          <p style={small}>Move sliders, then compare. Nothing is saved until you press Apply.</p>
          {[...SLIDER_ORDER, 'discovery'].map((key) => {
            const isDisc = key === 'discovery';
            const value = isDisc ? draft.discovery : draft.playlistOptions[key];
            const before = isDisc ? cur.discovery : cur.playlistOptions[key];
            const changed = JSON.stringify(value) !== JSON.stringify(before);
            return (
              <div key={key} style={{ marginBottom: 6 }}>
                <strong style={{ color: changed ? '#1db954' : '#fff' }}>
                  {SLIDER_INFO[key].title}
                  {changed ? ` (was ${Array.isArray(before) ? before.join('–') : before})` : ''}
                </strong>
                <Slider
                  value={value}
                  min={0}
                  max={100}
                  valueLabelDisplay="auto"
                  style={{ color: '#1db954' }}
                  onChange={(e, v) =>
                    setDraft(
                      isDisc
                        ? { ...draft, discovery: v }
                        : { ...draft, playlistOptions: { ...draft.playlistOptions, [key]: v } }
                    )
                  }
                />
                <SliderInfo name={key} part="ends" />
              </div>
            );
          })}
          <button style={smallBtn} disabled={!!busy || !dirty} onClick={doCompare}>
            {busy === 'compare' ? 'Comparing…' : 'Compare with current settings'}
          </button>
          <button style={smallBtn} disabled={!!busy || !dirty} onClick={doApply}>
            Apply these settings
          </button>
          <button
            style={{ ...smallBtn, background: '#3e3e3e' }}
            disabled={!!busy || !dirty}
            onClick={() => setDraft(cur)}
          >
            Reset
          </button>
        </div>

        {result ? (
          <>
            {result.diff ? (
              <div style={box}>
                <h4>What the change does</h4>
                <p>
                  <span style={{ color: '#1db954' }}>{result.diff.added.length} {result.diff.added.length === 1 ? 'song comes' : 'songs come'} in</span>,{' '}
                  <span style={{ color: '#ff6b6b' }}>{result.diff.removed.length} drop out</span>,{' '}
                  {result.diff.kept} stay.
                </p>
                {result.diff.removed.length ? (
                  <>
                    <h5>Would drop out</h5>
                    {result.diff.removed.map((t) => (
                      <TrackRow key={t.id} t={t} mark="removed" />
                    ))}
                  </>
                ) : null}
              </div>
            ) : null}

            <div style={box}>
              <h4>
                {result.diff ? 'Playlist with your changes' : 'Today\'s playlist'} ({view.tracks.length} songs)
              </h4>
              <p style={small}>
                Seeds: {result.seeds.map((s) => `${s.name} (${(s.artists || []).map((a) => a.name).join(', ')})`).join(' · ') || 'none'}
                {' · '}{view.candidateCount} candidates checked. Click a song to see why.
              </p>
              {view.tracks.map((t) => (
                <TrackRow key={t.id} t={t} mark={addedIds.has(t.id) ? 'added' : removedIds.has(t.id) ? 'removed' : null} />
              ))}
            </div>

            {view.blocked.length ? (
              <div style={box}>
                <h4>Kept out ({view.blocked.length})</h4>
                {view.blocked.map((t) => (
                  <div key={t.id} style={small}>
                    {t.name} — {(t.artists || []).map((a) => a.name).join(', ')}: {t.reason}
                  </div>
                ))}
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
