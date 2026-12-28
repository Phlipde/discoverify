/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import { Button, Card, Help, Tag } from '../components/ui';
import RequestExplorer from './RequestExplorer';
import { AiHistory } from './AiEditor';

// Last 10 days of AI editor runs (what went in, what was kept, removed and why, errors).
function AiHistoryCard({ me, onError }) {
  const [ai, setAi] = useState(null);
  useEffect(() => {
    DiscoverDailyHelper.aiEditor(me.userId, me.refreshToken)
      .then((r) => setAi(r.ai))
      .catch((e) => onError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);
  if (!ai || !ai.configured) return null;
  return (
    <Card title="AI editor history">
      <AiHistory history={ai.history} />
    </Card>
  );
}

const COLOR = { ok: 'green', warn: 'amber', fail: 'red', skipped: undefined };

// Admin debug page: every assumption the app makes about Spotify, ReccoBeats
// and Deezer, one button each. A check costs at most one request per service,
// and Spotify checks are skipped while Spotify has paused the app.
export default function DebugPanel({ me, onError }) {
  const [checks, setChecks] = useState(null);
  const [results, setResults] = useState({});
  const [running, setRunning] = useState('');

  useEffect(() => {
    DiscoverDailyHelper.admin('debug', me.userId, me.refreshToken)
      .then((r) => setChecks(r.checks))
      .catch((e) => onError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);

  const run = async (id) => {
    setRunning(id);
    try {
      const r = await DiscoverDailyHelper.admin('debug', me.userId, me.refreshToken, { check: id });
      setResults((prev) => ({ ...prev, [id]: r.result }));
    } catch (e) {
      setResults((prev) => ({ ...prev, [id]: { status: 'fail', detail: e.message } }));
    }
    setRunning('');
  };

  // One after the other, never in parallel.
  const runAll = async () => {
    for (const c of checks) {
      // eslint-disable-next-line no-await-in-loop
      await run(c.id);
    }
  };

  if (!checks) return null;
  return (
    <>
    <Card
      title="Debug"
      actions={<Button size="sm" disabled={!!running} onClick={runAll}>Run all</Button>}
    >
      <Help>
        Checks the assumptions this app makes. Each one sends at most one request per service (the
        Spotify ones are paced and skipped while Spotify has paused the app). They use your most
        recent song as the example.
      </Help>
      <table className="dd-table">
        <tbody>
          {checks.map((c) => {
            const r = results[c.id];
            return (
              <tr key={c.id}>
                <td>
                  <strong>{c.title}</strong>
                  {c.spotify ? <> <Tag title="Sends one Spotify request">Spotify</Tag></> : null}
                  <div className="dd-muted">{c.assumption}</div>
                  {r ? (
                    <div>
                      <Tag color={COLOR[r.status]}>{r.status}</Tag> {r.detail}
                      {r.data ? (
                        <details>
                          <summary>Raw data</summary>
                          <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>{JSON.stringify(r.data, null, 2)}</pre>
                        </details>
                      ) : null}
                    </div>
                  ) : null}
                </td>
                <td style={{ width: 90 }}>
                  <Button size="sm" disabled={!!running} onClick={() => run(c.id)}>
                    {running === c.id ? 'Running…' : 'Run'}
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
    <AiHistoryCard me={me} onError={onError} />
    <RequestExplorer me={me} onError={onError} />
    </>
  );
}
