/* eslint-disable react/button-has-type */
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
const PAGE = 50;

const KIND_LABEL = {
  blocked_artist: 'Gesperrter Künstler',
  ai: 'KI-Verdacht',
  genre: 'Genre',
  audiobook: 'Hörbuch',
  length: 'Zu lang',
  taste: 'Oft übersprungen',
  known_artist: 'Bekannter Künstler',
  thumbs_down: 'Daumen runter',
  other: 'Sonstiges',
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

  const chip = (key, label, n) => (
    <button
      key={key}
      onClick={() => {
        setOffset(0);
        setKind(key);
      }}
      style={{
        background: kind === key ? '#1db954' : '#333',
        border: 'none',
        borderRadius: 12,
        color: '#fff',
        padding: '2px 12px',
        fontSize: 13,
        marginRight: 6,
        marginBottom: 6,
        cursor: 'pointer',
      }}
    >
      {label}
      {n !== undefined ? ` (${n})` : ''}
    </button>
  );

  const counts = (data && data.counts) || {};
  const all = Object.values(counts).reduce((a, b) => a + b, 0);

  return (
    <div className="DiscoverDailyMain" style={{ padding: '30px 5vw', overflowY: 'auto', height: '100vh' }}>
      <div style={{ maxWidth: 900, margin: '0 auto' }}>
        <h2 style={{ color: '#fff', textAlign: 'left' }}>Übersprungen</h2>
        <button
          className="btn btn-primary spotify-button"
          onClick={() => {
            window.location = `${window.location.origin}/filters`;
          }}
          style={{ marginBottom: 16 }}
        >
          Zurück
        </button>
        {error ? <p style={{ color: '#ff6b6b', textAlign: 'left' }}>{error}</p> : null}
        <div style={box}>
          <p style={small}>
            Songs, die bei den letzten Updates aussortiert wurden, mit Grund (max. {(data && data.cap) || 2000}).
          </p>
          <div>
            {chip('', 'Alle', data ? all : undefined)}
            {Object.keys(counts).map((k) => chip(k, KIND_LABEL[k] || k, counts[k]))}
          </div>
        </div>
        <div style={box}>
          {!data ? <CircularProgress /> : null}
          {data && data.items.length === 0 ? <p style={small}>Nichts übersprungen.</p> : null}
          {data
            ? data.items.map((t) => (
                <div key={`${t.trackId}-${t.reason}`} style={{ padding: '6px 0', borderBottom: '1px solid #262626', fontSize: 14 }}>
                  {t.name || t.trackId}{' '}
                  <span style={small}>{(t.artists || []).map((a) => a.name).join(', ')}</span>
                  <div>
                    <span style={{ background: '#5e1b1b', borderRadius: 10, padding: '0 8px', fontSize: 12, marginRight: 6 }}>
                      {KIND_LABEL[t.kind] || t.kind}
                    </span>
                    <span style={small}>
                      {t.reason} · {new Date(t.at).toLocaleString()}
                    </span>
                  </div>
                </div>
              ))
            : null}
          {data ? (
            <div style={{ marginTop: 12 }}>
              <button
                className="btn btn-primary spotify-button"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - PAGE))}
              >
                Zurück
              </button>{' '}
              <button
                className="btn btn-primary spotify-button"
                disabled={offset + PAGE >= data.total}
                onClick={() => setOffset(offset + PAGE)}
              >
                Weiter
              </button>{' '}
              <span style={small}>
                {data.total ? `${offset + 1}–${Math.min(offset + PAGE, data.total)} von ${data.total}` : ''}
              </span>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
