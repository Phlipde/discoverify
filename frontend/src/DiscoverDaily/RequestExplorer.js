/* eslint-disable react/prop-types */
import React, { useEffect, useMemo, useState } from 'react';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import { Button, Card, Help, Notice, Tag } from '../components/ui';

const GROUP_TITLE = {
  spotify: 'Spotify', reccobeats: 'ReccoBeats', lastfm: 'Last.fm', listenbrainz: 'ListenBrainz',
  musicbrainz: 'MusicBrainz', lrclib: 'LRCLIB', deezer: 'Deezer', gemini: 'Gemini',
};

const FOUND_KIND = {
  track: 'track', tracks: 'track', artist: 'artist', album: 'album', playlist: 'playlist',
  isrc: 'isrc', recordingMbid: 'recordingMbid', artistMbid: 'artistMbid', deezerAlbum: 'deezerAlbum',
};

// Admin debug: every read-only request the app sends, one per click, with the
// full raw answer. Test values come from the database (no extra requests).
export default function RequestExplorer({ me, onError }) {
  const [catalog, setCatalog] = useState(null);
  const [samples, setSamples] = useState(null);
  const [values, setValues] = useState({});
  const [found, setFound] = useState([]);
  const [selected, setSelected] = useState('');
  const [running, setRunning] = useState(false);
  const [response, setResponse] = useState(null);

  useEffect(() => {
    const call = (body) => DiscoverDailyHelper.admin('debug', me.userId, me.refreshToken, body);
    Promise.all([call({ action: 'catalog' }), call({ action: 'samples' })])
      .then(([c, s]) => {
        setCatalog(c.catalog);
        setSamples(s.samples);
        setValues({ ...c.catalog.defaults, ...Object.fromEntries(Object.entries(s.samples.defaults).filter(([, v]) => v)) });
      })
      .catch((e) => onError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);

  const groups = useMemo(() => {
    const g = {};
    ((catalog && catalog.requests) || []).forEach((r) => { (g[r.group] = g[r.group] || []).push(r); });
    return g;
  }, [catalog]);

  if (!catalog || !samples) return null;
  const current = catalog.requests.find((r) => r.id === selected);

  const options = (p) => {
    const def = catalog.params[p];
    const base = (def.options || []).map((o) => ({ value: o, label: o }));
    const fromDb = (list, label) => (list || []).map((x) => ({ value: x.id, label: label ? label(x) : x.label }));
    let rows = [];
    if (def.picker === 'tracks') {
      if (p === 'trackName') rows = (samples.tracks || []).map((t) => ({ value: t.name, label: t.label }));
      else if (p === 'artistName') rows = (samples.tracks || []).map((t) => ({ value: t.artistName, label: t.label }));
      else if (p === 'albumName') rows = (samples.tracks || []).filter((t) => t.album).map((t) => ({ value: t.album, label: t.label }));
      else rows = fromDb(samples.tracks);
    } else if (def.picker === 'artists') rows = fromDb(samples.artists);
    else if (def.picker === 'playlists') rows = fromDb(samples.playlists);
    const fromAnswer = found
      .filter((f) => f.kind === p || (p === 'track' && f.kind === 'track') || (p === 'tracks' && f.kind === 'track'))
      .map((f) => ({ value: f.value, label: `${f.label} (from last answer)` }));
    return [...base, ...rows.filter((r) => r.value), ...fromAnswer];
  };

  const run = async () => {
    setRunning(true);
    setResponse(null);
    try {
      const r = await DiscoverDailyHelper.admin('debug', me.userId, me.refreshToken, {
        action: 'request', request: selected, values,
      });
      setResponse(r.response);
      if (r.response.found && r.response.found.length) setFound(r.response.found);
    } catch (e) {
      setResponse({ error: e.message });
    }
    setRunning(false);
  };

  const pickFound = (f) => {
    const key = FOUND_KIND[f.kind];
    const target = key === 'track' ? 'track' : key;
    setValues((v) => ({ ...v, [target]: f.value, ...(key === 'track' ? { tracks: f.value } : {}) }));
  };

  return (
    <Card title="Request explorer">
      <Help>
        Sends one request per click and shows the full answer. Spotify requests are paced and are
        not sent at all while Spotify has paused the app. Test values come from your own data in the
        database; ids found in an answer can be used for the next request. Nothing that changes
        data is offered.
      </Help>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '8px 0' }}>
        {Object.keys(groups).map((g) => (
          <details key={g} style={{ minWidth: 220 }}>
            <summary>{GROUP_TITLE[g] || g} ({groups[g].length})</summary>
            {groups[g].map((r) => (
              <div key={r.id}>
                <Button size="sm" variant={selected === r.id ? 'primary' : 'secondary'} onClick={() => { setSelected(r.id); setResponse(null); }}>
                  {r.title}
                </Button>
              </div>
            ))}
          </details>
        ))}
      </div>

      {current ? (
        <div>
          <strong>{GROUP_TITLE[current.group]} · {current.title}</strong>
          {current.params.map((p) => {
            const def = catalog.params[p];
            const opts = options(p);
            const listId = `dbg-${p}`;
            return (
              <div key={p} style={{ margin: '6px 0' }}>
                <label htmlFor={listId} className="dd-muted">{def.label}</label>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <input
                    className="dd-input"
                    id={listId}
                    style={{ flex: '1 1 260px' }}
                    value={values[p] || ''}
                    onChange={(e) => setValues({ ...values, [p]: e.target.value })}
                  />
                  {opts.length ? (
                    <select
                      className="dd-select inline"
                      aria-label={`Pick a real value for ${def.label}`}
                      value=""
                      onChange={(e) => e.target.value !== '' && setValues({ ...values, [p]: opts[Number(e.target.value)].value })}
                    >
                      <option value="">Pick a real value…</option>
                      {opts.map((o, i) => <option key={`${o.value}-${i}`} value={i}>{o.label}</option>)}
                    </select>
                  ) : null}
                </div>
              </div>
            );
          })}
          <Button disabled={running} onClick={run}>{running ? 'Sending…' : 'Send this request'}</Button>
        </div>
      ) : <div className="dd-muted">Pick a request above.</div>}

      {response ? (
        <div style={{ marginTop: 12 }}>
          {response.error ? <Notice kind="error">{response.error}</Notice> : null}
          {response.skipped ? <Notice kind="warn">{response.reason}</Notice> : null}
          {response.request ? <div className="dd-muted">{response.request.method} {response.request.url}</div> : null}
          {response.status ? (
            <div>
              <Tag color={response.ok ? 'green' : 'red'}>{response.status}</Tag> {response.ms} ms
              {response.truncated ? ' · answer cut at 1.5M characters' : ''}
            </div>
          ) : null}
          {response.headers && Object.keys(response.headers).length ? (
            <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>{Object.entries(response.headers).map(([k, v]) => `${k}: ${v}`).join('\n')}</pre>
          ) : null}
          {response.body ? (
            <>
              <Button size="sm" onClick={() => navigator.clipboard && navigator.clipboard.writeText(response.body)}>Copy answer</Button>
              <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, maxHeight: 520, overflow: 'auto' }}>{response.body}</pre>
            </>
          ) : null}
          {response.found && response.found.length ? (
            <div>
              <div className="dd-muted">Use as test value:</div>
              {response.found.slice(0, 30).map((f) => (
                <Button key={`${f.kind}-${f.value}`} size="sm" variant="secondary" onClick={() => pickFound(f)}>
                  {f.kind}: {f.label}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
