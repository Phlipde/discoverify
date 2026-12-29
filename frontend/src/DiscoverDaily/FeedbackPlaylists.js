/* eslint-disable react/prop-types */
import React from 'react';
import { Button, Feature, Help } from '../components/ui';

const link = (id, label) => (
  <a href={`https://open.spotify.com/playlist/${id}`} target="_blank" rel="noopener noreferrer">{label}</a>
);

/** Feedback through two Spotify playlists. */
export default function FeedbackPlaylists({ state, busy, setFeature, onSync }) {
  const on = !!(state.features && state.features.feedbackPlaylists);
  const fb = state.feedback || {};
  const last = fb.last;
  const toggle = async (v) => {
    await setFeature({ feedbackPlaylists: v });
    // creates the two playlists right away
    if (v && !fb.upId) await onSync();
  };
  return (
    <Feature
      title="Feedback through Spotify"
      desc="Rate songs without opening this app: add them to one of two private playlists in Spotify."
      on={on}
      disabled={busy}
      onToggle={toggle}
      status={fb.lastSyncAt ? `Last read ${new Date(fb.lastSyncAt).toLocaleString()}${last ? `: ${last.newUp} new up, ${last.newDown} new down` : ''}.` : 'Not read yet.'}
      footer={fb.upId && fb.downId ? <Button variant="link" disabled={busy} onClick={onSync}>Read the playlists now</Button> : null}
    >
      <Help>
        “Mehr davon” gives its artists more weight, “Nie wieder” never brings the song back and shows its
        artists less. Each song counts once, when the daily run (or the button below) reads the playlists. A
        song in both counts as “Nie wieder”. Creates the two playlists in your Spotify account; reading them
        costs two requests per run.
      </Help>
      {fb.upId && fb.downId ? (
        <p className="dd-help">
          Open in Spotify: {link(fb.upId, 'Mehr davon')} · {link(fb.downId, 'Nie wieder')}
          {last ? ` (${last.up} / ${last.down} songs in total)` : ''}
        </p>
      ) : null}
    </Feature>
  );
}
