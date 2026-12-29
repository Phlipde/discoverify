/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import DiscoverDailyHelper from '../../helpers/DiscoverDailyHelper';
import { SLIDER_ORDER } from '../../helpers/sliderInfo';
import SourcingEditor from '../../components/SourcingEditor';
import {
  Button, Feature, RangeField,
} from '../../components/ui';

// The seeds are a multiset: each kind may be picked more than once, 1–5 in all.
const SEED_KINDS = [
  { id: 'ST', label: 'Top tracks', span: 'last 4 weeks' },
  { id: 'MT', label: 'Top tracks', span: 'last 6 months' },
  { id: 'AT', label: 'Top tracks', span: 'all time' },
  { id: 'SA', label: 'Top artists', span: 'last 4 weeks' },
  { id: 'MA', label: 'Top artists', span: 'last 6 months' },
  { id: 'AA', label: 'Top artists', span: 'all time' },
];
const MAX_SEEDS = 5;
const MIN_GAP = 20;

const pick = (o) => (o ? {
  seeds: [...(o.seeds || [])],
  ...Object.fromEntries(SLIDER_ORDER.map((k) => [k, o[k]])),
} : null);

// Starting points, sound and "based on" of the Discover Daily playlist.
// Saved as soon as something changes.
export default function SoundSettings({ s }) {
  const { state, user } = s;
  const [draft, setDraft] = useState(pick(state.playlistOptions));
  useEffect(() => setDraft(pick(state.playlistOptions)), [state.playlistOptions]);
  if (!draft) return null;

  const save = (next, done = 'Saved. Applies from the next update.') => {
    setDraft(next);
    s.run(async () => {
      const u = await DiscoverDailyHelper.updatePlaylistOptions(next, user.userId, user.refreshToken);
      if (u) sessionStorage.setItem('discoverDaily_user', JSON.stringify(u));
    }, done);
  };
  const count = (id) => draft.seeds.filter((x) => x === id).length;
  const addSeed = (id) => draft.seeds.length < MAX_SEEDS && save({ ...draft, seeds: [...draft.seeds, id] });
  const removeSeed = (id) => {
    const i = draft.seeds.lastIndexOf(id);
    if (i < 0 || draft.seeds.length <= 1) return;
    const seeds = draft.seeds.slice();
    seeds.splice(i, 1);
    save({ ...draft, seeds });
  };
  const restore = () => s.run(async () => {
    const u = await DiscoverDailyHelper.restorePlaylistOptions(user.userId, user.refreshToken);
    if (u) {
      sessionStorage.setItem('discoverDaily_user', JSON.stringify(u));
      setDraft(pick(u.playlistOptions));
    }
  }, 'Defaults restored.');

  return (
    <>
      <Feature
        title="Starting points"
        desc={`New songs are found next to your top tracks and artists. ${draft.seeds.length} of ${MAX_SEEDS} picked; a pick twice counts double.`}
        open
      >
        <div className="dd-seeds">
          {SEED_KINDS.map((k) => {
            const n = count(k.id);
            return (
              <div key={k.id} className={`dd-seed${n ? ' on' : ''}`}>
                <span className="dd-seed-label">
                  <strong>{k.label}</strong>
                  <span className="dd-muted">{k.span}</span>
                </span>
                <span className="dd-btn-row">
                  <button
                    type="button"
                    className="dd-icon-btn"
                    aria-label={`Less ${k.label}, ${k.span}`}
                    disabled={s.busy || !n || draft.seeds.length <= 1}
                    onClick={() => removeSeed(k.id)}
                  >
                    −
                  </button>
                  <span className="dd-seed-count" aria-live="polite">{n}</span>
                  <button
                    type="button"
                    className="dd-icon-btn"
                    aria-label={`More ${k.label}, ${k.span}`}
                    disabled={s.busy || draft.seeds.length >= MAX_SEEDS}
                    onClick={() => addSeed(k.id)}
                  >
                    +
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      </Feature>

      <Feature
        title="Sound"
        desc="Songs between the two handles are preferred. Wide means variety, narrow means more of the same."
        open={false}
        footer={<Button variant="link" disabled={s.busy} onClick={restore}>Restore default sound</Button>}
      >
        <div className="dd-grid-2">
          {SLIDER_ORDER.map((key) => (
            <RangeField
              key={key}
              name={key}
              value={draft[key]}
              compact
              minGap={MIN_GAP}
              disabled={s.busy}
              onChange={(v) => setDraft({ ...draft, [key]: v })}
              onCommit={(v) => save({ ...draft, [key]: v })}
            />
          ))}
        </div>
      </Feature>

      <Feature
        title="Based on"
        desc="Start from your top songs or from one of your playlists, and decide how new the artists should be."
        open={false}
      >
        <SourcingEditor
          key={JSON.stringify([state.seedSource, state.discovery])}
          source={state.seedSource}
          discovery={state.discovery}
          playlists={s.playlists}
          busy={s.busy}
          onSave={(changes) => s.saveSourcing('main', changes)}
        />
      </Feature>
    </>
  );
}
