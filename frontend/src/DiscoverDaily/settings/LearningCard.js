/* eslint-disable react/prop-types */
import React from 'react';
import { Button, Check, Feature, Help, fmtDate } from '../../components/ui';

const link = (id, label) => (
  <a href={`https://open.spotify.com/playlist/${id}`} target="_blank" rel="noopener noreferrer">{label}</a>
);
const MIN_SETTLED = 15;
const LABEL = { saved: 'Saved songs', recent: 'Recently played', top: 'Top songs', revisit: 'Saved playlists as seed' };

// Everything the app learns from, in one card: what counts as feedback and what it changes.
export default function LearningCard({ s }) {
  const { state, features } = s;
  const taste = state.taste || {};
  const mix = features.dailyMix || {};
  const fb = state.feedback || {};
  const last = fb.last;
  const stats = state.mixStats || {};
  const setMix = (patch) => s.setFeature({ dailyMix: { ...mix, ...patch } });
  const sync = () => s.run(async () => { s.apply(await s.call('syncFeedback')); }, 'Feedback playlists read.');
  const toggleFeedback = async (v) => {
    await s.setFeature({ feedbackPlaylists: v });
    if (v && !fb.upId) await sync();
  };
  const hs = state.historySync;

  return (
    <Feature
      title="Learning"
      desc="What the app takes as feedback, and what it changes: liked songs steer the next playlist, artists you keep passing over show up less."
      on={features.learning !== false}
      disabled={s.busy}
      onToggle={(v) => s.setFeature({ learning: v })}
      status={taste.lastLearnedAt
        ? `So far: ${taste.likedArtists} artists you like, ${taste.avoidedArtists} avoided. Last checked ${fmtDate(taste.lastLearnedAt)}.`
        : 'Nothing learned yet.'}
      footer={(
        <Button variant="link" disabled={s.busy} onClick={() => s.run(async () => { s.apply(await s.call('resetTaste')); }, 'Learned preferences reset.')}>
          Reset what was learned
        </Button>
      )}
    >
      <Help>
        “Passed over” means not played on a day you did listen to the playlist. Thumbs in Songs → Latest always count.
      </Help>
      <div className="dd-subhead">Where feedback comes from</div>
      <Check
        checked={!!features.feedbackPlaylists}
        disabled={s.busy}
        onChange={toggleFeedback}
        title="Two Spotify playlists"
        desc={`Add songs to “Mehr davon” or “Nie wieder” in Spotify; each counts once. A song in both counts as “Nie wieder”.${fb.lastSyncAt ? ` Last read ${new Date(fb.lastSyncAt).toLocaleString()}${last ? `: ${last.newUp} new up, ${last.newDown} new down` : ''}.` : ''}`}
      />
      {features.feedbackPlaylists && fb.upId && fb.downId ? (
        <p className="dd-help">
          Open in Spotify: {link(fb.upId, 'Mehr davon')} · {link(fb.downId, 'Nie wieder')}{' '}
          <Button variant="link" disabled={s.busy} onClick={sync}>Read them now</Button>
        </p>
      ) : null}
      <Check
        checked={features.historySync !== false}
        disabled={s.busy}
        onChange={(v) => s.setFeature({ historySync: v })}
        title="Keep my listening history up to date"
        desc={`Once an hour the app reads your last 50 played songs and adds them to the history the daily mix learns from. ${hs && hs.lastAt ? `${Number(hs.plays).toLocaleString()} plays stored, last read ${fmtDate(hs.lastAt)}${hs.lastError ? ` (${hs.lastError})` : `, ${hs.lastAdded} new`}.` : 'Not read yet.'}`}
      />
      <div className="dd-subhead">What it changes</div>
      <Check
        checked={features.noRepeat !== false}
        disabled={s.busy}
        onChange={(v) => s.setFeature({ noRepeat: v })}
        title="Never repeat a song"
        desc={`New songs come first; older suggestions only fill up when there aren’t enough new ones. ${state.historyCount} songs suggested so far.`}
      />
      <Check
        checked={mix.useHistory !== false}
        disabled={s.busy}
        onChange={(v) => setMix({ useHistory: v })}
        title="Leave out artists you mostly skip"
        desc="Artists your data download shows you skip almost every time (at least 5 plays, 70% skipped) stay out. They show up in Songs → Skipped with the reason."
      />
      <Check
        checked={mix.weighting !== false}
        disabled={s.busy}
        onChange={(v) => setMix({ weighting: v })}
        title="Take more from sources that work for you"
        desc="Daily mix sources with a better hit rate get more slots, none less than 15% of the recommendations. Needs about 15 rated songs per source."
      />
      {Object.keys(stats).length ? (
        <div className="dd-muted" style={{ fontSize: 'var(--dd-fs-sm)', margin: 'var(--dd-s3) 0' }}>
          Last 30 days:{' '}
          {Object.entries(stats).map(([src, st]) => (
            <span key={src} style={{ marginRight: 12 }}>
              {LABEL[src] || src}{' '}
              {st.settled >= MIN_SETTLED ? `${Math.round((100 * st.kept) / st.settled)}% kept` : `${st.settled}/${MIN_SETTLED} rated`}
            </span>
          ))}
        </div>
      ) : null}
    </Feature>
  );
}
