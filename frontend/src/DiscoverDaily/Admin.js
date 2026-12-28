import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import ServerSettings from './ServerSettings';
import DebugPanel from './DebugPanel';
import {
  Button, Card, Help, Notice, Tag, fmtDate,
} from '../components/ui';

import Shell from './Shell';

import './discoverDaily.scss';

export default function DiscoverDailyAdmin() {
  const [me, setMe] = useState(null);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [usage, setUsage] = useState(null);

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
      .then((res) => {
        setData(res);
        DiscoverDailyHelper.admin('usage', usr.userId, usr.refreshToken)
          .then((u) => setUsage(u.usage))
          .catch(() => {});
      })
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
    return <Shell title="Admin" loading={!error} error={error} />;
  }

  return (
    <Shell
      title="Admin"
      lead="Updates, users and server settings."
      width={1000}
      message={message}
      error={error}
      actions={(
        <div className="dd-btn-row">
          <Link className="dd-btn secondary" to="/preview">Preview today&apos;s songs</Link>
          <Button disabled={!!busy} onClick={reload}>Refresh</Button>
          <Button variant="primary" disabled={!!busy} onClick={updateAll}>
            {busy === 'all' ? 'Starting…' : 'Update all users now'}
          </Button>
        </div>
      )}
    >
      <Card title={`Users · ${data.users.length}`}>
        <Help>“Update now” runs the same update as the daily job: all playlists of a user, learning, archive and alerts.</Help>
        <table className="dd-table">
          <thead>
            <tr>
              <th>User</th>
              <th>Last update</th>
              <th>Playlists</th>
              <th>Suggested</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {data.users.map((u) => {
              const self = u.spotifyId === me.userId;
              const last = u.lastRun;
              return (
                <tr key={u.spotifyId || u.displayName}>
                  <td>
                    <strong>{u.displayName || '—'}</strong>
                    {self ? <> <Tag color="green">you</Tag></> : null}
                    <div className="dd-muted">{u.spotifyId || 'id unreadable'}</div>
                  </td>
                  <td data-label="Last update">
                    {fmtDate(u.lastUpdated)}
                    {last ? <div className="dd-muted">{last.count} songs, {last.fresh} new</div> : null}
                  </td>
                  <td data-label="Playlists">{1 + (u.extraPlaylists || 0)}</td>
                  <td data-label="Suggested">{u.historyCount}</td>
                  <td>
                    <div className="dd-btn-row">
                      <Button size="sm" disabled={!!busy || !u.spotifyId} onClick={() => updateOne(u)}>
                        {busy === `update-${u.spotifyId}` ? 'Updating…' : 'Update now'}
                      </Button>
                      {!self ? (
                        <Button size="sm" variant="danger" disabled={!!busy || !u.spotifyId} onClick={() => remove(u)}>
                          Remove
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <Card
        title="Alerts"
        actions={(
          <Button size="sm" disabled={!!busy} onClick={testNotify}>
            {busy === 'notify' ? 'Sending…' : 'Send test alert'}
          </Button>
        )}
      >
        <Help>
          Active channels:{' '}
          {data.notifyChannels.length
            ? data.notifyChannels.join(', ')
            : 'none. Set ntfy, Telegram or a webhook in the server settings below or in the container.'}
        </Help>
      </Card>

      {usage ? (
        <Card title="Spotify usage today">
          {usage.ban && usage.ban.limited ? (
            <Notice kind="warn">
              Spotify has paused this app (429). About {Math.ceil(usage.ban.retryAfterSec / 60)} minutes
              left; until then nothing is sent to Spotify.
            </Notice>
          ) : null}
          <Help>
            {usage.spotify.used} Spotify requests
            {usage.spotify.budget ? ` of ${usage.spotify.budget} budget` : ' (no budget set)'}
            {' '}({usage.day}, resets 00:00 UTC).
          </Help>
          <table className="dd-table">
            <thead>
              <tr><th>Feature</th><th>Spotify requests today</th><th>Uses today / limit</th></tr>
            </thead>
            <tbody>
              {usage.spotify.byFeature.map((f) => {
                const lim = usage.features.find((x) => x.feature === f.feature);
                return (
                  <tr key={f.feature}>
                    <td>{f.feature}</td>
                    <td data-label="Spotify requests today">{f.count}</td>
                    <td data-label="Uses today / limit">{lim ? `${lim.used} / ${lim.limit || '∞'}` : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <Help>
            Change the budget with SPOTIFY_DAILY_BUDGET and per-feature limits with LIMIT_&lt;FEATURE&gt;
            (preview, mood, manualUpdate, adminUpdate, explain, songInfo) in the container; 0 means unlimited.
          </Help>
        </Card>
      ) : null}

      <ServerSettings me={me} onMessage={setMessage} onError={setError} />

      <DebugPanel me={me} onError={setError} />
    </Shell>
  );
}
