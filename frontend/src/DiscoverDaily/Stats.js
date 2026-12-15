/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import {
  Card, Empty, Help, fmtDate, fmtDay,
} from '../components/ui';

import Shell from './Shell';

import './discoverDaily.scss';

function Tile({ label, value, hint }) {
  return (
    <div className="dd-tile">
      <div className="dd-tile-label">{label}</div>
      <div className="dd-tile-value">{value}</div>
      {hint ? <div className="dd-tile-hint">{hint}</div> : null}
    </div>
  );
}

function monthLabel(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleString('en-GB', { month: 'short' });
}

// Heat map: broad genre families x last six months.
function GenreMap({ map }) {
  if (!map || map.coverage.withGenres === 0) {
    return <Empty>No genre data yet. It fills up as the daily runs look up artists.</Empty>;
  }
  const max = Math.max(1, ...map.grid.flatMap((g) => g.byMonth));
  return (
    <>
      <div className="dd-heat-wrap">
        <table className="dd-heat">
          <thead>
            <tr>
              <th aria-label="Genre family" />
              {map.months.map((m) => <th key={m}>{monthLabel(m)}</th>)}
              <th className="num">Total</th>
            </tr>
          </thead>
          <tbody>
            {map.grid.map((g) => (
              <tr key={g.family}>
                <th scope="row">{g.family}</th>
                {g.byMonth.map((n, i) => (
                  <td
                    // eslint-disable-next-line react/no-array-index-key
                    key={i}
                    title={`${n} songs`}
                    className={n ? 'on' : ''}
                    style={n ? { '--heat': 0.15 + 0.85 * (n / max) } : undefined}
                  >
                    {n || ''}
                  </td>
                ))}
                <td className="num">{g.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Help>
        Songs per genre family and month (a song can count in several). Based on
        {' '}{map.coverage.withGenres} of {map.coverage.total} suggestions with genre data,
        {' '}{map.distinctGenres} distinct genres.
      </Help>
      <div className="dd-grid-2">
        <div>
          <h3 className="dd-subhead">New this month</h3>
          {map.newGenres.length === 0 ? (
            <p className="dd-muted">Nothing new yet (needs more than a month of history).</p>
          ) : (
            <div className="dd-chips">
              {map.newGenres.map((g) => <span key={g.genre} className="dd-chip" title={g.family}>{g.genre}</span>)}
            </div>
          )}
        </div>
        <div>
          <h3 className="dd-subhead">Blind spots</h3>
          {map.blindSpots.length === 0 ? (
            <p className="dd-muted">No gaps found, or not enough data yet.</p>
          ) : (
            <div className="dd-chips">
              {map.blindSpots.map((b) => <span key={b.family} className="dd-chip">{b.family} · {b.total}</span>)}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

// One row: label, bar for the like rate, "liked / suggested".
function RateRow({ label, liked, suggested, rate }) {
  return (
    <div className="dd-rate">
      <span className="dd-rate-label" title={label}>{label}</span>
      <span className="dd-rate-bar"><span style={{ width: `${rate}%` }} /></span>
      <span className="dd-rate-num">{rate}% · {liked}/{suggested}</span>
    </div>
  );
}

function Weeks({ weeks }) {
  const max = Math.max(1, ...weeks.map((w) => w.suggested));
  return (
    <div className="dd-weeks">
      {weeks.map((w) => (
        <div key={w.start} className="dd-week" title={`${w.liked} of ${w.suggested} liked`}>
          <div className="dd-week-bar">
            <span className="rest" style={{ height: `${((w.suggested - w.liked) / max) * 100}%` }} />
            <span className="liked" style={{ height: `${(w.liked / max) * 100}%` }} />
          </div>
          <div className="dd-week-label">{fmtDay(w.start)}</div>
        </div>
      ))}
    </div>
  );
}

function ScoreList({ items, empty }) {
  if (!items.length) return <p className="dd-muted">{empty}</p>;
  return (
    <ul className="dd-scores">
      {items.map((a) => (
        <li key={a.id}>
          <span>{a.name || a.id}</span>
          <span className={a.score > 0 ? 'pos' : 'neg'}>{a.score > 0 ? `+${a.score}` : a.score}</span>
        </li>
      ))}
    </ul>
  );
}

export default function DiscoverDailyStats() {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const stored = sessionStorage.getItem('discoverDaily_user');
    if (!stored || stored === 'null') {
      window.location = `${window.location.origin}/login`;
      return;
    }
    const usr = JSON.parse(stored);
    DiscoverDailyHelper.getStats(usr.userId, usr.refreshToken)
      .then((res) => setStats(res.stats))
      .catch((e) => setError(e.message));
  }, []);

  const lead = 'How the suggested songs land with you.';
  if (!stats) return <Shell title="Stats" lead={lead} loading={!error} error={error} />;

  const l = stats.learning;
  return (
    <Shell title="Stats" lead={lead} width={1100}>
      <div className="dd-tiles">
        <Tile label="Songs suggested" value={stats.total} hint={`${stats.last30} in the last 30 days`} />
        <Tile label="Liked" value={stats.liked} hint={`of the last ${stats.checked} suggestions`} />
        <Tile label="Like rate" value={`${stats.likeRate}%`} hint="saved to your library" />
      </div>

      {stats.total === 0 ? <Card><Empty>Nothing suggested yet. Stats fill up after the first updates.</Empty></Card> : null}

      <div className="dd-grid-2">
        <Card title="Last 8 weeks">
          <Help>Green: songs you saved to your library. Grey: the rest.</Help>
          <Weeks weeks={stats.weeks} />
        </Card>
        <Card title="Artists you liked most">
          {stats.topArtists.length === 0 ? <p className="dd-muted">None yet.</p> : null}
          {stats.topArtists.map((a) => <RateRow key={a.id} label={a.name} {...a} />)}
        </Card>
      </div>

      {stats.profiles.length > 1 ? (
        <Card title="By playlist">
          {stats.profiles.map((p) => <RateRow key={p.key} label={p.name} {...p} />)}
        </Card>
      ) : null}

      <Card title="Genre map">
        <GenreMap map={stats.genreMap} />
      </Card>

      <div className="dd-grid-2">
        <Card title="Genres that land">
          <Help>Like rate per genre, for genres with at least 3 suggestions.</Help>
          {stats.bestGenres.length === 0 ? <p className="dd-muted">Not enough data yet.</p> : null}
          {stats.bestGenres.map((g) => <RateRow key={g.genre} label={g.genre} {...g} />)}
        </Card>
        <Card title="Rarely liked">
          <Help>Candidates for your genre blocklist.</Help>
          {stats.worstGenres.length === 0 ? <p className="dd-muted">Nothing stands out.</p> : null}
          {stats.worstGenres.map((g) => <RateRow key={g.genre} label={g.genre} {...g} />)}
        </Card>
      </div>

      <Card title="What the learning picked up">
        <Help>
          {l.lastLearnedAt ? `Last checked ${fmtDate(l.lastLearnedAt)}.` : 'Nothing learned yet (or learning is off).'}
          {' '}Plus points come from plays and likes, minus points from songs you passed over on days you listened.
        </Help>
        <div className="dd-grid-2">
          <div>
            <h3 className="dd-subhead">Preferred</h3>
            <ScoreList items={l.favourites} empty="None yet." />
          </div>
          <div>
            <h3 className="dd-subhead">Left out</h3>
            <ScoreList items={l.avoided} empty="None." />
          </div>
        </div>
      </Card>

      {stats.withoutDetails > 0 ? (
        <Help>
          {stats.withoutDetails} older suggestions were saved before song details were stored
          and count only in the totals and weeks.
        </Help>
      ) : null}
    </Shell>
  );
}
