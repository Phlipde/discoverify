/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import {
  Button, Feature, Field, Notice,
} from '../../components/ui';
import Shell from '../Shell';
import useSettings from './useSettings';
import DataTools from '../Data';
import { SongCardToggle } from '../../components/SongCard';
import DiscoverDailyHelper from '../../helpers/DiscoverDailyHelper';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function WeeklyMail({ s }) {
  const { state } = s;
  const saved = state.mail || { enabled: false, address: '', day: 0 };
  const smtpReady = !!saved.smtpConfigured;
  const [address, setAddress] = useState(saved.address || '');
  useEffect(() => setAddress(saved.address || ''), [saved.address]);
  const save = (patch) =>
    s.run(async () => {
      s.apply(await s.call('updateMail', { ...saved, address, ...patch }));
    }, 'Weekly mail saved.');
  const test = () =>
    s.run(async () => {
      s.apply(await s.call('updateMail', { ...saved, address }));
      s.apply(await s.call('sendTestMail'));
    }, 'Test mail sent. Check your inbox (and spam folder).');
  return (
    <Feature
      title="Weekly mail"
      desc="Once a week: that week’s songs with covers and thumbs up/down links that count as ratings."
      on={!!saved.enabled}
      disabled={s.busy || !smtpReady}
      onToggle={(v) => save({ enabled: v })}
      status={saved.lastSentAt ? `Last sent ${new Date(saved.lastSentAt).toLocaleString('en-GB')}.` : null}
      footer={<Button disabled={s.busy || !address || !smtpReady} onClick={test}>Send a test mail</Button>}
    >
      {!smtpReady ? (
        <Notice kind="warn">The server can’t send mail yet. Set up SMTP on the Admin page (Server settings → Weekly mail).</Notice>
      ) : null}
      <div className="dd-grid-2">
        <Field label="Address">
          <input
            className="dd-input"
            type="email"
            disabled={!smtpReady}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            onBlur={() => address !== (saved.address || '') && save({})}
          />
        </Field>
        <Field label="Day" hint="Sent after the daily update.">
          <select className="dd-select" disabled={!smtpReady} value={saved.day} onChange={(e) => save({ day: Number(e.target.value) })}>
            {WEEKDAYS.map((d, i) => (<option key={d} value={i}>{d}</option>))}
          </select>
        </Field>
      </div>
    </Feature>
  );
}

function Unsubscribe({ s }) {
  const stop = async () => {
    // eslint-disable-next-line no-alert
    if (!window.confirm('Stop the daily playlist? It will no longer be updated.')) return;
    s.run(async () => {
      const { success } = await DiscoverDailyHelper.unsubscribeUser(s.user.userId, s.user.refreshToken);
      if (success) {
        sessionStorage.setItem('discoverDaily_user', null);
        sessionStorage.setItem('discoverDaily_spotifyUser', null);
        window.location = `${window.location.origin}/`;
      }
    });
  };
  return (
    <Feature
      title="Stop the daily playlist"
      desc="The playlists stay in Spotify but are no longer updated. You can sign up again from the start page."
    >
      <Button variant="ghost" disabled={s.busy} onClick={stop}>Unsubscribe</Button>
    </Feature>
  );
}

// Things about you rather than the music: mail, this browser, your data, leaving.
export default function SettingsAccount() {
  const s = useSettings();
  if (!s.ready) return <Shell title="Settings" section="settings" loading={!s.error} error={s.error} />;
  return (
    <Shell
      title="Settings"
      lead="Mail, this browser, your data."
      section="settings"
      width={860}
      message={s.message}
      error={s.error}
    >
      <WeeklyMail s={s} />
      <SongCardToggle />
      <div className="dd-group-title">Your data</div>
      <DataTools />
      <div className="dd-group-title">Leave</div>
      <Unsubscribe s={s} />
    </Shell>
  );
}
