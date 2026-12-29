/* eslint-disable react/prop-types */
// Song detail card: opened from a track's cover. SongCardProvider (mounted once
// in Shell) owns the dialog, so pages only render TrackItem as before.
import React, {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import SongCardContext from './songCardContext';
import {
  Button, Cover, Feature, LinkButton, SkeletonLine, artistNames, spotifyTrackUrl,
} from './ui';

const STORAGE_KEY = 'dd_songCard';
const BARS = [
  ['energy', 'Energy'],
  ['danceability', 'Danceability'],
  ['valence', 'Positivity'],
  ['acousticness', 'Acousticness'],
  ['instrumentalness', 'Instrumentalness'],
];

export const songCardEnabled = () => {
  try { return localStorage.getItem(STORAGE_KEY) === '1'; } catch (e) { return false; }
};

// Opt-in switch, stored in this browser (default off).
export function SongCardToggle() {
  const [on, setOn] = useState(songCardEnabled());
  return (
    <Feature
      title="Song details card"
      desc="Click a song’s cover to see tempo, key, mood bars and why it was picked. Applies to this browser only."
      on={on}
      onToggle={(v) => {
        try { localStorage.setItem(STORAGE_KEY, v ? '1' : '0'); } catch (e) { /* private mode */ }
        setOn(v);
      }}
    />
  );
}

export const fmtDuration = (ms) => {
  if (typeof ms !== 'number' || ms <= 0) return null;
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function Bar({ label, value }) {
  const pct = Math.round(value * 100);
  return (
    <div className="dd-bar" role="img" aria-label={`${label} ${pct} percent`}>
      <span className="dd-bar-label">{label}</span>
      <span className="dd-bar-track"><span className="dd-bar-fill" style={{ width: `${pct}%` }} /></span>
      <span className="dd-bar-value">{pct}</span>
    </div>
  );
}

const FOCUSABLE = 'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])';

function SongCardDialog({ track, onClose }) {
  const [info, setInfo] = useState(null);
  const [failed, setFailed] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    let live = true;
    const stored = sessionStorage.getItem('discoverDaily_user');
    const user = stored && stored !== 'null' ? JSON.parse(stored) : null;
    if (!user || !track.id) { setFailed(true); return undefined; }
    DiscoverDailyHelper.authedPost('songInfo', user.userId, user.refreshToken, { trackId: track.id })
      .then((r) => live && setInfo(r))
      .catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [track.id]);

  useEffect(() => {
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const node = ref.current;
    const first = node && node.querySelector(FOCUSABLE);
    (first || node).focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
      if (e.key !== 'Tab' || !node) return;
      const items = [...node.querySelectorAll(FOCUSABLE)];
      if (!items.length) { e.preventDefault(); return; }
      const a = items[0];
      const z = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === a || document.activeElement === node)) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      if (previous && previous.focus) previous.focus();
    };
  }, [onClose]);

  const t = { ...track, ...((info && info.track) || {}) };
  const f = info && info.features;
  const loading = !info && !failed;
  const duration = fmtDuration(t.durationMs);
  const why = [...new Set([
    ...((info && info.why) || []),
    ...(track.reasons || []),
    ...(track.reason ? [`Left out: ${track.reason}`] : []),
  ])];
  const facts = [
    ['Tempo', f && f.tempo ? `${Math.round(f.tempo)} BPM` : null],
    ['Key', f && f.keyName],
    ['Duration', duration],
    ['Album', t.album],
    ['Year', t.year],
  ].filter(([, v]) => v);

  return (
    <div className="dd-modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dd-modal" role="dialog" aria-modal="true" aria-labelledby="dd-songcard-title" tabIndex={-1} ref={ref}>
        <button type="button" className="dd-icon-btn dd-modal-close" aria-label="Close" onClick={onClose}>✕</button>
        <div className="dd-songcard-head">
          <Cover src={t.image} size={160} large alt={t.album ? `Cover of ${t.album}` : ''} />
          <div className="dd-songcard-title">
            <h2 id="dd-songcard-title">{t.name || t.id}</h2>
            <div className="dd-muted">{artistNames(t)}</div>
          </div>
        </div>
        {facts.length ? (
          <dl className="dd-facts">
            {facts.map(([k, v]) => (
              <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
            ))}
          </dl>
        ) : null}
        {loading ? <SkeletonLine height={14} /> : null}
        {f ? (
          <div className="dd-bars">
            {BARS.map(([k, label]) => (typeof f[k] === 'number' ? <Bar key={k} label={label} value={f[k]} /> : null))}
          </div>
        ) : null}
        {!loading && !f ? <p className="dd-help">No audio data for this song</p> : null}
        {why.length ? (
          <>
            <h3 className="dd-subhead">Why it was picked</h3>
            <ul className="dd-track-why dd-modal-why">
              {why.map((r) => <li key={r}>{r}</li>)}
            </ul>
          </>
        ) : null}
        <div className="dd-btn-row dd-modal-foot">
          {t.id ? <LinkButton variant="primary" href={spotifyTrackUrl(t.id)} target="_blank" rel="noopener noreferrer">Open in Spotify</LinkButton> : null}
          <Button onClick={onClose}>Close</Button>
        </div>
      </div>
    </div>
  );
}

export function SongCardProvider({ children }) {
  const [track, setTrack] = useState(null);
  const close = useCallback(() => setTrack(null), []);
  const value = useMemo(() => (songCardEnabled() ? { open: setTrack } : null), []);
  return (
    <SongCardContext.Provider value={value}>
      {children}
      {track ? <SongCardDialog track={track} onClose={close} /> : null}
    </SongCardContext.Provider>
  );
}
