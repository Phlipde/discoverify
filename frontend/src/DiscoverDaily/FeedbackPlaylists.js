/* eslint-disable react/prop-types */
import React from 'react';
import { Button, Card, Check, Help } from '../components/ui';

const link = (id, label) => (
  <a href={`https://open.spotify.com/playlist/${id}`} target="_blank" rel="noopener noreferrer">{label}</a>
);

/** Feedback through two Spotify playlists, for the Filters page. */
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
    <Card title="Feedback through Spotify">
      <Help>
        Rate songs without opening this app: add a song to one of two private
        playlists in Spotify. “Mehr davon” gives its artists more weight, “Nie
        wieder” never brings the song back and shows its artists less. Each song
        counts once, when the daily run (or the button below) reads the
        playlists. A song in both counts as “Nie wieder”.
      </Help>
      <Check
        checked={on}
        disabled={busy}
        onChange={toggle}
        title="Learn from the feedback playlists"
        desc="Creates the two playlists in your Spotify account. Reading them costs two requests per run."
      />
      {on && fb.upId && fb.downId ? (
        <>
          <p className="dd-help">
            Open in Spotify: {link(fb.upId, 'Mehr davon')} · {link(fb.downId, 'Nie wieder')}
            {fb.lastSyncAt
              ? `. Last read ${new Date(fb.lastSyncAt).toLocaleString()}${
                last ? `: ${last.newUp} new up, ${last.newDown} new down (${last.up} / ${last.down} songs in total)` : ''
              }.`
              : '. Not read yet.'}
          </p>
          <div className="dd-card-foot">
            <Button variant="link" disabled={busy} onClick={onSync}>Read the playlists now</Button>
          </div>
        </>
      ) : null}
    </Card>
  );
}
