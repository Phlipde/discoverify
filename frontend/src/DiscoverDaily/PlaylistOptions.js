/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import { SLIDER_ORDER } from '../helpers/sliderInfo';
import { Button, Card, Help, RangeField } from '../components/ui';

import Shell from './Shell';

import './discoverDaily.scss';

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

export default function DiscoverDailyPlaylistOptions() {
  const [user, setUser] = useState(null);
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const handleError = (e) => {
    if (e && e.deletedUser) {
      sessionStorage.clear();
      window.location = `${window.location.origin}/login`;
      return;
    }
    setError((e && e.message) || 'Something went wrong.');
  };

  const load = (usr) => {
    setUser(usr);
    sessionStorage.setItem('discoverDaily_user', JSON.stringify(usr));
    setSaved(pick(usr.playlistOptions));
    setDraft(pick(usr.playlistOptions));
  };

  useEffect(() => {
    const stored = sessionStorage.getItem('discoverDaily_user');
    if (!stored || stored === 'null') {
      window.location = `${window.location.origin}/login`;
      return;
    }
    const usr = JSON.parse(stored);
    if (usr.playlistOptions) {
      load(usr);
    } else {
      DiscoverDailyHelper.restorePlaylistOptions(usr.userId, usr.refreshToken).then(load).catch(handleError);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (fn, done) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      load(await fn());
      setMessage(done);
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(false);
    }
  };

  const lead = 'What your daily songs are built from and how they should sound.';
  if (!draft) return <Shell title="Sound" lead={lead} loading={!error} error={error} />;

  const count = (id) => draft.seeds.filter((s) => s === id).length;
  const addSeed = (id) => draft.seeds.length < MAX_SEEDS && setDraft({ ...draft, seeds: [...draft.seeds, id] });
  const removeSeed = (id) => {
    const i = draft.seeds.lastIndexOf(id);
    if (i < 0 || draft.seeds.length <= 1) return;
    const seeds = draft.seeds.slice();
    seeds.splice(i, 1);
    setDraft({ ...draft, seeds });
  };
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  return (
    <Shell title="Sound" lead={lead} message={message} error={error}>
      <Card
        title="Starting points"
        actions={<span className="dd-muted">{draft.seeds.length} of {MAX_SEEDS}</span>}
      >
        <Help>
          Each update picks songs similar to a few of your top tracks and artists. Choose up to five;
          picking one kind twice gives it more weight.
        </Help>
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
                    disabled={busy || !n || draft.seeds.length <= 1}
                    onClick={() => removeSeed(k.id)}
                  >
                    −
                  </button>
                  <span className="dd-seed-count" aria-live="polite">{n}</span>
                  <button
                    type="button"
                    className="dd-icon-btn"
                    aria-label={`More ${k.label}, ${k.span}`}
                    disabled={busy || draft.seeds.length >= MAX_SEEDS}
                    onClick={() => addSeed(k.id)}
                  >
                    +
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      </Card>

      <Card title="Sound">
        <Help>
          Each slider keeps songs whose value lies between the two handles. A wide range brings
          variety, a narrow one more of the same. Handles stay at least {MIN_GAP} apart.
        </Help>
        <div className="dd-grid-2">
          {SLIDER_ORDER.map((key) => (
            <RangeField
              key={key}
              name={key}
              value={draft[key]}
              before={saved[key]}
              minGap={MIN_GAP}
              disabled={busy}
              onChange={(v) => setDraft({ ...draft, [key]: v })}
            />
          ))}
        </div>
      </Card>

      <div className="dd-savebar" data-dirty={dirty}>
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => run(
            () => DiscoverDailyHelper.restorePlaylistOptions(user.userId, user.refreshToken),
            'Defaults restored.'
          )}
        >
          Restore defaults
        </Button>
        <span className="dd-btn-row">
          <span className="dd-muted">{dirty ? 'Unsaved changes' : 'All changes saved'}</span>
          <Button variant="ghost" disabled={busy || !dirty} onClick={() => setDraft(saved)}>Reset</Button>
          <Button
            variant="primary"
            disabled={busy || !dirty}
            onClick={() => run(
              () => DiscoverDailyHelper.updatePlaylistOptions(draft, user.userId, user.refreshToken),
              'Saved. Applies from the next update.'
            )}
          >
            Save
          </Button>
        </span>
      </div>
    </Shell>
  );
}
