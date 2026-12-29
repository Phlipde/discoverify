/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import DiscoverDailyHelper from '../../helpers/DiscoverDailyHelper';
import {
  Button, Feature, LinkButton, SkeletonTracks, Tag, TrackItem,
} from '../../components/ui';

const BAND = { low: 40, high: 70 };
const SLIDERS = ['energy', 'danceability', 'valence', 'acousticness', 'instrumentalness'];

function band(range) {
  const mid = (range[0] + range[1]) / 2;
  if (mid < BAND.low) return 'low';
  if (mid > BAND.high) return 'high';
  return 'mid';
}

// One-off playlists for a situation (Focus, Gym ...), built on demand.
export default function MoodPlaylists({ s }) {
  const { state, user } = s;
  const [moods, setMoods] = useState([]);
  const [building, setBuilding] = useState('');
  const [progress, setProgress] = useState('');
  const [results, setResults] = useState({});
  const [built, setBuilt] = useState(state.moods || {});
  const enabled = !!(state.features && state.features.moods);

  useEffect(() => {
    if (!user) return;
    DiscoverDailyHelper.getMoods(user.userId, user.refreshToken)
      .then((m) => setMoods(m.moods || []))
      .catch((e) => s.setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const build = async (m) => {
    setBuilding(m.id);
    setProgress('');
    s.setError('');
    s.setMessage('');
    try {
      const res = await DiscoverDailyHelper.buildMood(user.userId, user.refreshToken, m.id, setProgress);
      setResults({ ...results, [m.id]: res.mood });
      setBuilt(res.moods || { ...built, [m.id]: res.mood });
      s.setMessage(`${m.label} playlist updated with ${res.mood.count} songs.`);
    } catch (e) {
      s.setError(e.message);
    } finally {
      setBuilding('');
    }
  };

  return (
    <Feature
      title="Mood playlists"
      desc="Up to five extra playlists for a situation, like Focus or Gym. They only change when you press Build."
      on={enabled}
      disabled={s.busy}
      onToggle={(v) => s.setFeature({ moods: v })}
    >
      {moods.map((m) => {
        const saved = built[m.id];
        const res = results[m.id];
        const playlistId = (res && res.playlistId) || (saved && saved.playlistId);
        const working = building === m.id;
        return (
          <div key={m.id} className="dd-mood">
            <div className="dd-feature-head">
              <div className="dd-feature-text">
                <div className="dd-subhead" style={{ margin: 0 }}>{m.label}</div>
                <p className="dd-feature-desc">{m.description}</p>
              </div>
              {saved && saved.builtAt ? <Tag>{saved.count} songs · {new Date(saved.builtAt).toLocaleDateString()}</Tag> : null}
            </div>
            <div className="dd-track-tags" style={{ marginTop: 8 }}>
              {SLIDERS.filter((k) => m.playlistOptions[k]).map((k) => (
                <Tag key={k} title={`${k} ${m.playlistOptions[k][0]}–${m.playlistOptions[k][1]}`}>
                  {k} {band(m.playlistOptions[k])}
                </Tag>
              ))}
            </div>
            <div className="dd-btn-row" style={{ marginTop: 12 }}>
              <Button variant="primary" size="sm" disabled={!!building} onClick={() => build(m)}>
                {working ? 'Building…' : saved ? 'Rebuild' : 'Build'}
              </Button>
              {playlistId ? (
                <LinkButton size="sm" href={`https://open.spotify.com/playlist/${playlistId}`} target="_blank" rel="noopener noreferrer">
                  Open in Spotify
                </LinkButton>
              ) : null}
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
          </div>
        );
      })}
    </Feature>
  );
}
