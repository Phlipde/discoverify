import React, { useEffect, useState } from 'react';
import CircularProgress from '@material-ui/core/CircularProgress';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import {
  Button, Card, Empty, Help, Tag, TrackItem, artistNames, fmtDate,
} from '../components/ui';

import Shell from './Shell';

import './discoverDaily.scss';

const PAGE = 50;

const KIND_LABEL = {
  blocked_artist: 'Blocked artist',
  ai: 'Possibly AI',
  genre: 'Genre',
  audiobook: 'Audiobook',
  length: 'Too long',
  taste: 'Often skipped',
  known_artist: 'Known artist',
  thumbs_down: 'Thumbs down',
  other: 'Other',
};

export default function DiscoverDailySkipped() {
  const [user, setUser] = useState(null);
  const [data, setData] = useState(null);
  const [kind, setKind] = useState('');
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    const stored = sessionStorage.getItem('discoverDaily_user');
    if (!stored || stored === 'null') {
      window.location = `${window.location.origin}/login`;
      return;
    }
    setUser(JSON.parse(stored));
  }, []);

  useEffect(() => {
    if (!user) return;
    setData(null);
    DiscoverDailyHelper.getSkipped(user.userId, user.refreshToken, { reason: kind, offset, limit: PAGE })
      .then(setData)
      .catch((e) => setError(e.message));
  }, [user, kind, offset]);

  const counts = (data && data.counts) || {};
  const all = Object.values(counts).reduce((a, b) => a + b, 0);
  const filter = (key, label, n) => (
    <button
      key={key || 'all'}
      type="button"
      className="dd-filterchip"
      aria-pressed={kind === key}
      onClick={() => {
        setOffset(0);
        setKind(key);
      }}
    >
      {label}
      {n !== undefined ? <span className="dd-tab-count">{n}</span> : null}
    </button>
  );

  return (
    <Shell title="Skipped" lead="Songs an update left out, and why." error={error}>
      <Card>
        <div className="dd-chips" role="group" aria-label="Filter by reason">
          {filter('', 'All', data ? all : undefined)}
          {Object.keys(counts).map((k) => filter(k, KIND_LABEL[k] || k, counts[k]))}
        </div>
        <Help>The last {(data && data.cap) || 2000} skipped songs are kept.</Help>

        {!data && !error ? <CircularProgress size={22} style={{ color: 'var(--dd-accent)' }} /> : null}
        {data && data.items.length === 0 ? (
          <Empty>Nothing skipped yet. When an update leaves songs out, they show up here with the reason.</Empty>
        ) : null}
        {data && data.items.length ? (
          <ul className="dd-tracks">
            {data.items.map((t) => (
              <TrackItem
                key={`${t.trackId}-${t.reason}-${t.at}`}
                cover={false}
                t={{ ...t, id: t.trackId }}
                sub={`${artistNames(t)} · ${fmtDate(t.at)}`}
                tags={[
                  <Tag key="k" color="red">{KIND_LABEL[t.kind] || t.kind}</Tag>,
                  t.reason ? <span key="r" className="dd-muted">{t.reason}</span> : null,
                ]}
              />
            ))}
          </ul>
        ) : null}

        {data && data.total > PAGE ? (
          <div className="dd-btn-row" style={{ marginTop: 'var(--dd-s4)' }}>
            <Button size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
              Previous
            </Button>
            <Button size="sm" disabled={offset + PAGE >= data.total} onClick={() => setOffset(offset + PAGE)}>
              Next
            </Button>
            <span className="dd-muted">
              {`${offset + 1}–${Math.min(offset + PAGE, data.total)} of ${data.total}`}
            </span>
          </div>
        ) : null}
      </Card>
    </Shell>
  );
}
