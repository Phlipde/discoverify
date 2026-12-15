/* eslint-disable react/button-has-type */
/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import CircularProgress from '@material-ui/core/CircularProgress';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';

import './discoverDaily.scss';

const box = {
  background: '#181818',
  borderRadius: 8,
  padding: '16px 20px',
  marginBottom: 16,
  color: '#fff',
  textAlign: 'left',
};
const small = { color: '#b3b3b3', fontSize: 13 };
const GREEN = '#1db954';

function Tile({ label, value, hint }) {
  return (
    <div style={{ flex: '1 1 140px', background: '#222', borderRadius: 8, padding: 12 }}>
      <div style={small}>{label}</div>
      <div style={{ fontSize: 28, fontWeight: 700 }}>{value}</div>
      {hint ? <div style={small}>{hint}</div> : null}
    </div>
  );
}

function monthLabel(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleString(undefined, { month: 'short' });
}

const chip = {
  display: 'inline-block',
  background: '#2a2a2a',
  borderRadius: 12,
  padding: '2px 10px',
  margin: '2px 6px 2px 0',
  fontSize: 13,
};

// Heat map: broad genre families x last six months.
function GenreMap({ map }) {
  if (!map || map.coverage.withGenres === 0) {
    return <p style={small}>No genre data yet. It fills up as the daily runs look up artists.</p>;
  }
  const max = Math.max(1, ...map.grid.flatMap((g) => g.byMonth));
  return (
    <>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'separate', borderSpacing: 3, fontSize: 13, width: '100%' }}>
          <thead>
            <tr>
              <th />
              {map.months.map((m) => (
                <th key={m} style={{ ...small, fontWeight: 400, textAlign: 'center' }}>{monthLabel(m)}</th>
              ))}
              <th style={{ ...small, fontWeight: 400, textAlign: 'right' }}>Total</th>
            </tr>
          </thead>
          <tbody>
            {map.grid.map((g) => (
              <tr key={g.family}>
                <td style={{ whiteSpace: 'nowrap', paddingRight: 8 }}>{g.family}</td>
                {g.byMonth.map((n, i) => (
                  <td
                    // eslint-disable-next-line react/no-array-index-key
                    key={i}
                    title={`${n} songs`}
                    style={{
                      minWidth: 34,
                      height: 22,
                      textAlign: 'center',
                      borderRadius: 4,
                      fontSize: 11,
                      background: n ? `rgba(29,185,84,${0.15 + 0.85 * (n / max)})` : '#222',
                      color: n ? '#fff' : '#555',
                    }}
                  >
                    {n || ''}
                  </td>
                ))}
                <td style={{ textAlign: 'right', ...small }}>{g.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p style={small}>
        Songs per genre family and month (a song can count in several families).
        Based on {map.coverage.withGenres} of {map.coverage.total} suggestions
        that have genre data, {map.distinctGenres} distinct genres.
      </p>
      <h5 style={{ marginTop: 14 }}>New this month</h5>
      {map.newGenres.length === 0 ? (
        <p style={small}>Nothing new yet (needs more than a month of history).</p>
      ) : (
        map.newGenres.map((g) => (
          <span key={g.genre} style={chip} title={g.family}>{g.genre}</span>
        ))
      )}
      <h5 style={{ marginTop: 14 }}>Blind spots</h5>
      {map.blindSpots.length === 0 ? (
        <p style={small}>No gaps found, or not enough data yet.</p>
      ) : (
        <>
          <p style={small}>Families that almost never show up in your playlists.</p>
          {map.blindSpots.map((b) => (
            <span key={b.family} style={chip}>{b.family} ({b.total})</span>
          ))}
        </>
      )}
    </>
  );
}

// One row: label, bar for the like rate, "liked / suggested".
function RateRow({ label, liked, suggested, rate }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '4px 0', fontSize: 14 }}>
      <div style={{ width: 170, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {label}
      </div>
      <div style={{ flex: 1, background: '#2a2a2a', borderRadius: 4, height: 10 }}>
        <div style={{ width: `${rate}%`, background: GREEN, height: 10, borderRadius: 4 }} />
      </div>
      <div style={{ width: 110, textAlign: 'right', ...small }}>
        {rate}% · {liked}/{suggested}
      </div>
    </div>
  );
}

function Weeks({ weeks }) {
  const max = Math.max(1, ...weeks.map((w) => w.suggested));
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: 140, marginTop: 8 }}>
      {weeks.map((w) => (
        <div key={w.start} style={{ flex: 1, textAlign: 'center' }} title={`${w.liked} of ${w.suggested} liked`}>
          <div style={{ height: 110, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
            <div style={{ background: '#3e3e3e', height: `${((w.suggested - w.liked) / max) * 100}%` }} />
            <div style={{ background: GREEN, height: `${(w.liked / max) * 100}%` }} />
          </div>
          <div style={{ ...small, fontSize: 11 }}>
            {new Date(w.start).toLocaleDateString(undefined, { day: 'numeric', month: 'numeric' })}
          </div>
        </div>
      ))}
    </div>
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

  const back = (
    <button
      className="btn btn-primary spotify-button"
      onClick={() => {
        window.location = `${window.location.origin}/filters`;
      }}
      style={{ marginBottom: 16 }}
    >
      Back
    </button>
  );

  if (!stats) {
    return (
      <div className="DiscoverDailyMain" style={{ padding: 40, color: '#fff' }}>
        {error ? <p>Could not load stats: {error}</p> : <CircularProgress />}
      </div>
    );
  }

  const l = stats.learning;
  return (
    <div className="DiscoverDailyMain" style={{ padding: '30px 5vw', overflowY: 'auto', height: '100vh' }}>
      <div style={{ maxWidth: 800, margin: '0 auto' }}>
        <h2 style={{ color: '#fff', textAlign: 'left' }}>Stats</h2>
        {back}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 16, color: '#fff', textAlign: 'left' }}>
          <Tile label="Songs suggested" value={stats.total} hint={`${stats.last30} in the last 30 days`} />
          <Tile label="Liked" value={stats.liked} hint={`of the last ${stats.checked} suggestions`} />
          <Tile label="Like rate" value={`${stats.likeRate}%`} />
        </div>

        {stats.total === 0 ? (
          <div style={box}>
            <p style={small}>Nothing suggested yet. Stats fill up after the first updates.</p>
          </div>
        ) : null}

        <div style={box}>
          <h4>Last 8 weeks</h4>
          <p style={small}>Green = songs you saved to your library, grey = the rest.</p>
          <Weeks weeks={stats.weeks} />
        </div>

        {stats.profiles.length > 1 ? (
          <div style={box}>
            <h4>By playlist</h4>
            {stats.profiles.map((p) => (
              <RateRow key={p.key} label={p.name} {...p} />
            ))}
          </div>
        ) : null}

        <div style={box}>
          <h4>Genre map</h4>
          <GenreMap map={stats.genreMap} />
        </div>

        <div style={box}>
          <h4>Genres that land</h4>
          <p style={small}>
            Like rate per genre (genres with at least 3 suggestions). Genres come
            from the artist data the filters already looked up.
          </p>
          {stats.bestGenres.length === 0 ? (
            <p style={small}>Not enough data yet.</p>
          ) : (
            stats.bestGenres.map((g) => <RateRow key={g.genre} label={g.genre} {...g} />)
          )}
          {stats.worstGenres.length > 0 ? (
            <>
              <h5 style={{ marginTop: 14 }}>Rarely liked</h5>
              <p style={small}>Candidates for your genre blocklist.</p>
              {stats.worstGenres.map((g) => (
                <RateRow key={g.genre} label={g.genre} {...g} />
              ))}
            </>
          ) : null}
        </div>

        <div style={box}>
          <h4>Artists you liked most</h4>
          {stats.topArtists.length === 0 ? (
            <p style={small}>None yet.</p>
          ) : (
            stats.topArtists.map((a) => <RateRow key={a.id} label={a.name} {...a} />)
          )}
        </div>

        <div style={box}>
          <h4>What the learning picked up</h4>
          <p style={small}>
            {l.lastLearnedAt
              ? `Last checked ${new Date(l.lastLearnedAt).toLocaleString()}.`
              : 'Nothing learned yet (or learning is off).'}{' '}
            Plus points come from plays and likes, minus points from songs you
            passed over on days you listened.
          </p>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <h5>Preferred</h5>
              {l.favourites.length === 0 ? <p style={small}>None yet.</p> : null}
              {l.favourites.map((a) => (
                <div key={a.id} style={{ fontSize: 14 }}>
                  {a.name || a.id} <span style={small}>+{a.score}</span>
                </div>
              ))}
            </div>
            <div style={{ flex: 1, minWidth: 220 }}>
              <h5>Left out</h5>
              {l.avoided.length === 0 ? <p style={small}>None.</p> : null}
              {l.avoided.map((a) => (
                <div key={a.id} style={{ fontSize: 14 }}>
                  {a.name || a.id} <span style={small}>{a.score}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {stats.withoutDetails > 0 ? (
          <p style={small}>
            {stats.withoutDetails} older suggestions were saved before song
            details were stored and count only in the totals and weeks.
          </p>
        ) : null}
      </div>
    </div>
  );
}
