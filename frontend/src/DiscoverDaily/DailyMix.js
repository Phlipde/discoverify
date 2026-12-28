/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import Slider from '@material-ui/core/Slider';
import PlaylistPicker from '../components/PlaylistPicker';
import { Card, Check, Chip, Help } from '../components/ui';

const DEFAULT = {
  enabled: false,
  playlists: [],
  savedShare: 25,
  weighting: true,
  useHistory: true,
  sources: { saved: true, recent: true, top: true, revisit: true, history: true, rediscover: true },
};
const LABEL = { saved: 'Saved songs', recent: 'Recently played', top: 'Top songs', revisit: 'Saved playlists as seed' };
const MIN_SETTLED = 15;
const PRESELECT = /discover weekly arch/i;
const MAX = 3;

const SOURCES = [
  ['saved', 'Your saved songs', 'Songs from the playlists chosen below, e.g. your Discover Weekly archive. A different sample every day.'],
  ['recent', 'Based on what you played lately', 'New songs similar to your last played songs, with different seeds every day.'],
  ['top', 'Based on your top songs', 'New songs similar to a daily rotating pick from your top songs of all time ranges.'],
  ['revisit', 'Based on your saved songs', 'New songs similar to songs from your saved playlists.'],
  ['history', 'Based on your listening history', 'New songs similar to what you played most over the years. Needs your Spotify data download (Data page); without it this source stays empty.'],
  ['rediscover', 'Forgotten favourites', 'A few songs you played often but not for a year or more. Needs your Spotify data download.'],
];

/** Daily mix card for the Filters page: sources, saved playlists, share. */
export default function DailyMix({ features, playlists, setFeature, busy, mixStats }) {
  const mix = { ...DEFAULT, ...((features && features.dailyMix) || {}) };
  const sources = { ...DEFAULT.sources, ...(mix.sources || {}) };
  const [share, setShare] = useState(mix.savedShare || 25);
  useEffect(() => setShare(mix.savedShare || 25), [mix.savedShare]);

  const save = (patch) => setFeature({ dailyMix: { ...mix, sources, ...patch } });
  const byId = new Map((playlists || []).map((p) => [p.id, p]));

  const toggle = (v) => {
    if (v && !mix.playlists.length) {
      // preselect the Discover Weekly archive when there is one
      const guess = (playlists || []).find((p) => PRESELECT.test(p.name));
      save({ enabled: true, playlists: guess ? [guess.id] : [] });
    } else {
      save({ enabled: v });
    }
  };
  const usedBy = Object.fromEntries(mix.playlists.map((id) => [id, 'in the mix']));

  return (
    <Card title="Daily mix">
      <Help>
        Instead of one recommendation run with the same seeds, the playlist is
        blended from several sources that change every day. Spotify’s own
        Discover Weekly and Daily Mix playlists and your search history are not
        available to apps, so your saved playlist, recently played and top songs
        stand in for them. New releases of artists you like, deep cuts and
        Gemini picks are added on top when switched on.
      </Help>
      <Check
        checked={!!mix.enabled}
        disabled={busy}
        onChange={toggle}
        title="Mix from several sources"
        desc="Applies to the main Discover Daily playlist. Songs from the last days are not repeated."
      />
      {mix.enabled ? (
        <details className="dd-details" open>
          <summary>Sources</summary>
          {SOURCES.map(([key, title, desc]) => (
            <Check
              key={key}
              checked={sources[key]}
              disabled={busy}
              onChange={(v) => save({ sources: { ...sources, [key]: v } })}
              title={title}
              desc={desc}
            />
          ))}
          <Check
            checked={mix.weighting !== false}
            disabled={busy}
            onChange={(v) => save({ weighting: v })}
            title="Take more from sources that work for you"
            desc="Songs you like, play or thumb up count as hits, songs passed over or thumbed down as misses. Sources with a better hit rate get more slots, none less than 15% of the recommendations. Needs about 15 rated songs per source."
          />
          {Object.keys(mixStats || {}).length ? (
            <div className="dd-muted" style={{ fontSize: 'var(--dd-fs-sm)', margin: 'var(--dd-s3) 0' }}>
              Last 30 days:{' '}
              {Object.entries(mixStats).map(([src, st]) => (
                <span key={src} style={{ marginRight: 12 }}>
                  {LABEL[src] || src}{' '}
                  {st.settled >= MIN_SETTLED
                    ? `${Math.round((100 * st.kept) / st.settled)}% kept`
                    : `${st.settled}/${MIN_SETTLED} rated`}
                </span>
              ))}
            </div>
          ) : null}
          <Check
            checked={mix.useHistory !== false}
            disabled={busy}
            onChange={(v) => save({ useHistory: v })}
            title="Leave out artists you mostly skip"
            desc="Artists your data download shows you skip almost every time (at least 5 plays, 70% skipped) stay out of the playlist. They show up in Skipped with the reason."
          />
          {sources.saved || sources.revisit ? (
            <>
              <div className="dd-field-label" style={{ marginTop: 'var(--dd-s4)' }}>Saved playlists (up to {MAX})</div>
              {mix.playlists.length ? (
                <div className="dd-chips">
                  {mix.playlists.map((id) => (
                    <Chip
                      key={id}
                      disabled={busy}
                      removeLabel="Remove playlist"
                      onRemove={() => save({ playlists: mix.playlists.filter((x) => x !== id) })}
                    >
                      {(byId.get(id) && byId.get(id).name) || 'Playlist'}
                    </Chip>
                  ))}
                </div>
              ) : (
                <Help>No playlist chosen yet. Pick e.g. your “Discover Weekly Archive”.</Help>
              )}
              {mix.playlists.length < MAX ? (
                <PlaylistPicker
                  playlists={playlists}
                  value={null}
                  allowNew={false}
                  emptyLabel="Add a playlist"
                  usedBy={usedBy}
                  disabled={busy}
                  onChange={(id) => id && save({ playlists: [...mix.playlists, id] })}
                />
              ) : null}
            </>
          ) : null}
          {sources.saved && mix.playlists.length ? (
            <div className="dd-range">
              <div className="dd-range-head">
                <span className="dd-range-title" id="range-mix-saved">Share of saved songs</span>
                <span className="dd-range-value">{share}%</span>
              </div>
              <Slider
                value={share}
                min={10}
                max={60}
                step={5}
                disabled={busy}
                valueLabelDisplay="auto"
                aria-labelledby="range-mix-saved"
                onChange={(e, v) => setShare(v)}
                onChangeCommitted={(e, v) => save({ savedShare: v })}
              />
            </div>
          ) : null}
        </details>
      ) : null}
    </Card>
  );
}
