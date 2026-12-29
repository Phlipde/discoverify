/* eslint-disable react/prop-types */
import React, { useState } from 'react';
import { Redirect } from 'react-router-dom';
import {
  Button, Card, Empty, Help, TrackItem,
} from '../components/ui';
import Shell from './Shell';
import SkippedList from './Skipped';
import useSettings from './settings/useSettings';

// The songs of the latest updates, with thumbs, and the ones an update left out.
function Latest({ s }) {
  const [why, setWhy] = useState({});
  const { state, filters } = s;
  const extras = state.extraPlaylists || [];
  const ratings = state.ratings || {};
  const blockedIds = new Set(filters.blockedArtists.map((a) => a.id));
  const keptIds = new Set(((filters.allow && filters.allow.artists) || []).map((a) => a.id));

  const rule = (a, action) =>
    s.run(async () => { s.apply(await s.call('artistRule', { id: a.id, name: a.name }, action)); },
      action === 'never' ? `Never: ${a.name}.` : action === 'always' ? `Always keep: ${a.name}.` : `Rule removed: ${a.name}.`);
  const rate = (t, r) =>
    s.run(async () => {
      const current = ratings[t.id] || 0;
      s.apply(await s.call('rateTrack', t, current === r ? 0 : r));
    });
  const moreLikeThis = (t) =>
    s.run(async () => { s.apply(await s.call('moreLikeThis', t.id)); }, `"Discover Daily Bonus" now has songs like "${t.name}".`);
  const explain = () =>
    s.run(async () => {
      const res = await s.call('explainTracks', 'main');
      setWhy(res.explanations || {});
    }, 'Open the arrow next to a song to read why it fits.');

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
                {blockedIds.has(a.id) || keptIds.has(a.id) ? (
                  <>
                    {' '}
                    ({blockedIds.has(a.id) ? 'never' : 'always'})
                    <Button variant="link" size="sm" disabled={s.busy} onClick={() => rule(a, 'none')} title={`Remove the rule for ${a.name}`}>undo</Button>
                  </>
                ) : (
                  <>
                    <Button variant="link" size="sm" disabled={s.busy} onClick={() => rule(a, 'never')} title={`Never suggest ${a.name}`}>never</Button>
                    <Button variant="link" size="sm" disabled={s.busy} onClick={() => rule(a, 'always')} title={`Always keep ${a.name}, whatever other rules say`}>always</Button>
                  </>
                )}
              </span>
            ))}
          </>
        )}
        actions={(
          <>
            <button type="button" className="dd-icon-btn" aria-pressed={r === 1} disabled={s.busy} title="More like this, please" aria-label="Thumbs up" onClick={() => rate(t, 1)}>
              <span aria-hidden="true">👍</span>
            </button>
            <button type="button" className="dd-icon-btn" aria-pressed={r === -1} disabled={s.busy} title="Not for me" aria-label="Thumbs down" onClick={() => rate(t, -1)}>
              <span aria-hidden="true">👎</span>
            </button>
            <Button variant="link" size="sm" disabled={s.busy} onClick={() => moreLikeThis(t)}>More like this</Button>
          </>
        )}
      />
    );
  };

  return (
    <Card title="Latest songs">
      <Help>
        Thumbs teach the app what you like; thumbs down also keeps a song out for good.
        “More like this” fills your “Discover Daily Bonus” playlist right away.
        {state.bonus && state.bonus.seed ? (
          <>
            {' '}Last bonus: {state.bonus.seed.name} ({state.bonus.count} songs).{' '}
            <a href={`https://open.spotify.com/playlist/${state.bonus.playlistId}`} target="_blank" rel="noopener noreferrer">Open in Spotify</a>
          </>
        ) : null}
      </Help>
      {state.geminiConfigured && state.recentTracks.length ? (
        <p>
          <Button variant="secondary" size="sm" disabled={s.busy} onClick={explain}>Explain with Gemini</Button>{' '}
          <span className="dd-help">Sends these song titles, artists and your thumbs to Google Gemini.</span>
        </p>
      ) : null}
      {state.recentTracks.length === 0 ? (
        <Empty>Nothing yet. This fills after the next update.</Empty>
      ) : (
        <ul className="dd-tracks">{state.recentTracks.map(trackItem)}</ul>
      )}
      {extras.filter((e) => (e.recentTracks || []).length).map((e) => (
        <details key={e.id} className="dd-details">
          <summary>{`In ${e.name}`}</summary>
          <ul className="dd-tracks">{e.recentTracks.map(trackItem)}</ul>
        </details>
      ))}
    </Card>
  );
}

function LatestPage() {
  const s = useSettings();
  if (!s.ready) return <Shell title="Songs" section="songs" loading={!s.error} error={s.error} />;
  return (
    <Shell title="Songs" lead="What the latest updates brought, and what they left out." section="songs" message={s.message} error={s.error}>
      <Latest s={s} />
    </Shell>
  );
}

export default function Songs({ match }) {
  const { tab } = match.params;
  if (tab === 'skipped') {
    return (
      <Shell title="Songs" lead="Songs an update left out, and why." section="songs">
        <SkippedList />
      </Shell>
    );
  }
  if (tab !== 'latest') return <Redirect to="/songs/latest" />;
  return <LatestPage />;
}
