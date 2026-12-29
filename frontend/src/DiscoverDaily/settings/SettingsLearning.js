/* eslint-disable react/prop-types */
import React from 'react';
import { Button, Feature, fmtDate } from '../../components/ui';
import Shell from '../Shell';
import useSettings from './useSettings';
import FeedbackPlaylists from '../FeedbackPlaylists';
import AiEditor from '../AiEditor';

// How the app learns from you and how the list is edited.
export default function SettingsLearning() {
  const s = useSettings();
  if (!s.ready) return <Shell title="Settings" section="settings" loading={!s.error} error={s.error} />;
  const { state, features } = s;
  const taste = state.taste || {};

  return (
    <Shell
      title="Settings"
      lead="What the app learns from you, and the AI that edits the daily list."
      section="settings"
      width={860}
      message={s.message}
      error={s.error}
    >
      <Feature
        title="Learn from what I play and like"
        desc="Liked songs steer the next playlist; artists you keep passing over show up less and eventually not at all."
        on={features.learning !== false}
        disabled={s.busy}
        onToggle={(v) => s.setFeature({ learning: v })}
        status={taste.lastLearnedAt
          ? `So far: ${taste.likedArtists} artists you like, ${taste.avoidedArtists} avoided. Last checked ${fmtDate(taste.lastLearnedAt)}.`
          : 'Nothing learned yet.'}
        footer={(
          <Button
            variant="link"
            disabled={s.busy}
            onClick={() => s.run(async () => { s.apply(await s.call('resetTaste')); }, 'Learned preferences reset.')}
          >
            Reset what was learned
          </Button>
        )}
      >
        <p className="dd-help">
          “Passed over” means not played on a day you did listen to the playlist. Thumbs in Songs → Latest and the
          feedback playlists below count too. Release radar (Sources) needs this switched on.
        </p>
      </Feature>

      <Feature
        title="Never repeat a song"
        desc={`New songs always come first; older suggestions only fill up when there aren’t enough new ones. ${state.historyCount} songs suggested so far.`}
        on={features.noRepeat !== false}
        disabled={s.busy}
        onToggle={(v) => s.setFeature({ noRepeat: v })}
      />

      <FeedbackPlaylists
        state={state}
        busy={s.busy}
        setFeature={s.setFeature}
        onSync={() => s.run(async () => { s.apply(await s.call('syncFeedback')); }, 'Feedback playlists read.')}
      />

      <Feature
        title="Keep my listening history up to date"
        desc="Once an hour the app reads your last 50 played songs from Spotify and adds them to the history that the daily mix learns from."
        on={state.features.historySync !== false}
        disabled={s.busy}
        onToggle={(v) => s.setFeature({ historySync: v })}
        status={state.historySync && state.historySync.lastAt
          ? `${Number(state.historySync.plays).toLocaleString()} plays stored. Last read ${fmtDate(state.historySync.lastAt)}${state.historySync.lastError ? ` (${state.historySync.lastError})` : `, ${state.historySync.lastAdded} new`}.`
          : 'Not read yet.'}
      >
        <p className="dd-help">
          Works with or without an imported Spotify data download, and fills the gap after the download ends
          (it is a few days old when it arrives). Spotify’s list has no skip flag. The app estimates skips from
          the time between two songs: a song that stopped well before its end counts as a skip, a pause counts
          as nothing. That only sees songs you stopped after about 30 seconds, never the quick ones, and one
          estimated skip counts for less than one from the data download. Artists you skip nearly every time
          are left out of future playlists. One request per hour.
        </p>
      </Feature>

      <AiEditor state={state} user={s.user} busy={s.busy} setFeature={s.setFeature} onError={s.setError} />
    </Shell>
  );
}
