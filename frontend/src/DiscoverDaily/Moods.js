/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import {
  Button, Card, Check, Empty, Help, LinkButton, SkeletonTracks, Tag, TrackItem,
} from '../components/ui';

import Shell from './Shell';

import './discoverDaily.scss';

const BAND = { low: 40, high: 70 };
const SLIDERS = ['energy', 'danceability', 'valence', 'acousticness', 'instrumentalness'];

function band(range) {
  const mid = (range[0] + range[1]) / 2;
  if (mid < BAND.low) return 'low';
  if (mid > BAND.high) return 'high';
  return 'mid';
}

export default function DiscoverDailyMoods() {
  const [user, setUser] = useState(null);
  const [state, setState] = useState(null);
  const [moods, setMoods] = useState([]);
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState('');
  const [results, setResults] = useState({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const stored = sessionStorage.getItem('discoverDaily_user');
    if (!stored || stored === 'null') {
      window.location = `${window.location.origin}/login`;
      return;
    }
    const usr = JSON.parse(stored);
    setUser(usr);
    Promise.all([
      DiscoverDailyHelper.getFilters(usr.userId, usr.refreshToken),
      DiscoverDailyHelper.getMoods(usr.userId, usr.refreshToken),
    ])
      .then(([s, m]) => {
        setState(s);
        setMoods(m.moods || []);
      })
      .catch((e) => setError(e.message));
  }, []);

  const lead = 'One-off playlists for a situation. Each mood uses its own sound preset with your usual seeds and filters, and replaces its playlist in Spotify every time you build it.';

  if (!state) return <Shell title="Moods" lead={lead} loading={!error} error={error} />;

  const enabled = !!(state.features && state.features.moods);

  const toggle = async (on) => {
    setError('');
    try {
      const s = await DiscoverDailyHelper.updateFeatures(user.userId, user.refreshToken, { ...state.features, moods: on });
      setState(s);
    } catch (e) {
      setError(e.message);
    }
  };

  const build = async (m) => {
    setBusy(m.id);
    setProgress('');
    setError('');
    setMessage('');
    try {
      const res = await DiscoverDailyHelper.buildMood(user.userId, user.refreshToken, m.id, setProgress);
      setResults({ ...results, [m.id]: res.mood });
      setState((s) => ({ ...s, moods: res.moods || { ...(s.moods || {}), [m.id]: res.mood } }));
      setMessage(`${m.label} playlist updated with ${res.mood.count} songs.`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  return (
    <Shell title="Moods" lead={lead} width={1080} message={message} error={error}>
      <Card title="Mood playlists">
        <Check
          checked={enabled}
          onChange={toggle}
          title="Enable mood playlists"
          desc="Adds up to five extra playlists named Discover Daily Mood: Focus, Gym and so on. They only change when you press Build."
        />
      </Card>
      <div className="dd-grid-2" style={{ marginTop: 16 }}>
        {moods.map((m) => {
          const saved = (state.moods || {})[m.id];
          const res = results[m.id];
          const playlistId = (res && res.playlistId) || (saved && saved.playlistId);
          const working = busy === m.id;
          return (
            <Card
              key={m.id}
              title={m.label}
              actions={saved && saved.builtAt ? <Tag>{saved.count} songs · {new Date(saved.builtAt).toLocaleDateString()}</Tag> : null}
              footer={(
                <div className="dd-btn-row">
                  <Button variant="primary" disabled={!enabled || !!busy} onClick={() => build(m)}>
                    {working ? 'Building…' : saved ? 'Rebuild' : 'Build'}
                  </Button>
                  {playlistId ? (
                    <LinkButton href={`https://open.spotify.com/playlist/${playlistId}`} target="_blank" rel="noopener noreferrer">
                      Open in Spotify
                    </LinkButton>
                  ) : null}
                </div>
              )}
            >
              <p className="dd-help">{m.description}</p>
              <div className="dd-track-tags" style={{ marginTop: 8 }}>
                {SLIDERS.filter((k) => m.playlistOptions[k]).map((k) => (
                  <Tag key={k} title={`${k} ${m.playlistOptions[k][0]}–${m.playlistOptions[k][1]}`}>
                    {k} {band(m.playlistOptions[k])}
                  </Tag>
                ))}
              </div>
              {working ? (
                <>
                  <div className="dd-working" role="status">
                    <span className="dd-pulse" />
                    <span>{progress || 'Starting'}… This can take a few minutes.</span>
                  </div>
                  <SkeletonTracks rows={3} />
                </>
              ) : null}
              {!working && res ? (
                <ul className="dd-tracks">
                  {res.tracks.map((t) => <TrackItem key={t.id} t={t} />)}
                </ul>
              ) : null}
            </Card>
          );
        })}
      </div>
      {!enabled ? (
        <Empty>
          <Help>Turn on mood playlists above to build them.</Help>
        </Empty>
      ) : null}
    </Shell>
  );
}
