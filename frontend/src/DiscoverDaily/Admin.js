/* eslint-disable react/button-has-type */
import React, { useEffect, useState } from 'react';
import CircularProgress from '@material-ui/core/CircularProgress';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import ServerSettings from './ServerSettings';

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
const cell = { padding: '8px 6px', borderBottom: '1px solid #2a2a2a', fontSize: 14, verticalAlign: 'top' };
const smallBtn = {
  background: '#1db954',
  border: 'none',
  borderRadius: 14,
  color: '#fff',
  padding: '3px 12px',
  fontSize: 13,
  marginRight: 6,
  cursor: 'pointer',
};

function when(v) {
  return v ? new Date(v).toLocaleString() : 'never';
}

export default function DiscoverDailyAdmin() {
  const [me, setMe] = useState(null);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const call = async (action, body, label, afterStart) => {
    setBusy(label || action);
    setMessage('');
    setError('');
    try {
      const res = await DiscoverDailyHelper.admin(action, me.userId, me.refreshToken, body);
      return afterStart ? await afterStart(res) : res;
    } catch (e) {
      setError(e.message);
      return null;
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    const stored = sessionStorage.getItem('discoverDaily_user');
    if (!stored || stored === 'null') {
      window.location = `${window.location.origin}/login`;
      return;
    }
    const usr = JSON.parse(stored);
    setMe(usr);
    DiscoverDailyHelper.admin('users', usr.userId, usr.refreshToken)
      .then(setData)
      .catch(() => setError('No access. Only the Spotify user set as ADMIN_USERID can open this page.'));
  }, []);

  const reload = async () => {
    const res = await call('users', {}, 'reload');
    if (res) setData(res);
  };

  const updateOne = async (u) => {
    const res = await call('update', { target: u.spotifyId }, `update-${u.spotifyId}`, async (started) =>
      DiscoverDailyHelper.pollJob('admin/update/status', started.jobId, me.userId, me.refreshToken)
    );
    if (!res) return;
    setData(res);
    const run = res.run || {};
    const songs = (run.results || []).reduce((n, r) => n + r.count, 0);
    if ((run.problems || []).length) setError(`${u.displayName || u.spotifyId}: ${run.problems.join(' / ')}`);
    else setMessage(`${u.displayName || u.spotifyId}: ${(run.results || []).length} playlist(s) updated, ${songs} songs.`);
  };

  const updateAll = async () => {
    const res = await call('updateAll', {}, 'all');
    if (res) {
      setMessage(`Update started for ${res.started} user(s). It runs in the background (about a minute per user); press Refresh to see the result.`);
    }
  };

  const remove = async (u) => {
    // eslint-disable-next-line no-alert
    const ok = window.confirm(
      `Remove ${u.displayName || u.spotifyId}? Their settings and history are deleted. Their Spotify playlists stay.`
    );
    if (!ok) return;
    const res = await call('deleteUser', { target: u.spotifyId }, `delete-${u.spotifyId}`);
    if (res) {
      setData(res);
      setMessage(`${u.displayName || u.spotifyId} removed.`);
    }
  };

  const testNotify = async () => {
    const res = await call('testNotify', {}, 'notify');
    if (!res) return;
    if (!res.channels.length) setError('No alert channel configured (NTFY_URL, Telegram or WEBHOOK_URL).');
    else if (res.sent < res.channels.length) setError(`Sent to ${res.sent} of ${res.channels.length} channels; check the container log.`);
    else setMessage(`Test alert sent via ${res.channels.join(', ')}.`);
  };

  if (!data) {
    return (
      <div className="DiscoverDailyMain" style={{ padding: 40, color: '#fff' }}>
        {error || <CircularProgress />}
      </div>
    );
  }

  return (
    <div className="DiscoverDailyMain" style={{ padding: '30px 5vw', overflowY: 'auto', height: '100vh' }}>
      <div style={{ maxWidth: 1000, margin: '0 auto' }}>
        <h2 style={{ color: '#fff', textAlign: 'left' }}>Admin</h2>
        <button
          className="btn btn-primary spotify-button"
          onClick={() => {
            window.location = window.location.origin;
          }}
          style={{ marginBottom: 16 }}
        >
          Back
        </button>
        {message ? <p style={{ color: '#1db954', textAlign: 'left' }}>{message}</p> : null}
        {error ? <p style={{ color: '#ff6b6b', textAlign: 'left' }}>{error}</p> : null}

        <div style={box}>
          <h4>Manual update</h4>
          <p style={small}>
            Runs the same update as the daily job: all playlists of a user,
            learning, archive and alerts.
          </p>
          <button style={smallBtn} disabled={!!busy} onClick={updateAll}>
            {busy === 'all' ? 'Starting…' : 'Update all users now'}
          </button>
          <button style={{ ...smallBtn, background: '#3e3e3e' }} disabled={!!busy} onClick={reload}>
            Refresh
          </button>
        </div>

        <div style={box}>
          <h4>Users ({data.users.length})</h4>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ ...small, textAlign: 'left' }}>
                  <th style={cell}>User</th>
                  <th style={cell}>Last update</th>
                  <th style={cell}>Playlists</th>
                  <th style={cell}>Suggested</th>
                  <th style={cell}> </th>
                </tr>
              </thead>
              <tbody>
                {data.users.map((u) => {
                  const self = u.spotifyId === me.userId;
                  const last = u.lastRun;
                  return (
                    <tr key={u.spotifyId || Math.random()}>
                      <td style={cell}>
                        {u.displayName || '—'}
                        {self ? <span style={small}> (you)</span> : null}
                        <div style={small}>{u.spotifyId || 'id unreadable'}</div>
                      </td>
                      <td style={cell}>
                        {when(u.lastUpdated)}
                        {last ? (
                          <div style={small}>
                            {last.count} songs, {last.fresh} new
                          </div>
                        ) : null}
                      </td>
                      <td style={cell}>{1 + (u.extraPlaylists || 0)}</td>
                      <td style={cell}>{u.historyCount}</td>
                      <td style={{ ...cell, whiteSpace: 'nowrap' }}>
                        <button
                          style={smallBtn}
                          disabled={!!busy || !u.spotifyId}
                          onClick={() => updateOne(u)}
                        >
                          {busy === `update-${u.spotifyId}` ? 'Updating…' : 'Update now'}
                        </button>
                        {!self ? (
                          <button
                            style={{ ...smallBtn, background: '#c0392b' }}
                            disabled={!!busy || !u.spotifyId}
                            onClick={() => remove(u)}
                          >
                            Remove
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <ServerSettings me={me} onMessage={setMessage} onError={setError} />

        <div style={box}>
          <h4>Alerts</h4>
          <p style={small}>
            Active channels: {data.notifyChannels.length ? data.notifyChannels.join(', ') : 'none (set ntfy, Telegram or webhook in the server settings below or in the container)'}
          </p>
          <button style={smallBtn} disabled={!!busy} onClick={testNotify}>
            {busy === 'notify' ? 'Sending…' : 'Send test alert'}
          </button>
        </div>
      </div>
    </div>
  );
}
