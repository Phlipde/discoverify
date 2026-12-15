/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import { Button, Card, Field, Help } from '../components/ui';

const SOURCE_TEXT = { admin: 'set here', env: 'from environment', unset: 'not set' };

export default function ServerSettings({ me, onMessage, onError }) {
  const [items, setItems] = useState(null);
  const [edits, setEdits] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    DiscoverDailyHelper.admin('settings', me.userId, me.refreshToken)
      .then((res) => setItems(res.settings))
      .catch((e) => onError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!items) return null;

  const save = async () => {
    setBusy(true);
    try {
      const res = await DiscoverDailyHelper.admin('saveSettings', me.userId, me.refreshToken, { values: edits });
      setItems(res.settings);
      setEdits({});
      onMessage('Settings saved. The schedule applies right away, SMTP from the next mail.');
    } catch (e) {
      onError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const groups = [...new Set(items.map((i) => i.group))];
  const changed = Object.keys(edits).length;
  return (
    <Card
      title="Server settings"
      footer={(
        <div className="dd-btn-row">
          <Button variant="primary" disabled={busy || !changed} onClick={save}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
          {changed ? <Button variant="ghost" disabled={busy} onClick={() => setEdits({})}>Discard</Button> : null}
        </div>
      )}
    >
      <Help>
        Values set here win over environment variables. Saving a field empty removes it, so the
        environment variable applies again. Secrets are stored encrypted and never shown.
      </Help>
      {groups.map((g, gi) => {
        const own = items.filter((i) => i.group === g);
        const setCount = own.filter((i) => i.source !== 'unset').length;
        return (
          <details key={g} className="dd-details" open={gi === 0}>
            <summary>
              {g}
              <span className="dd-muted">{` · ${setCount} of ${own.length} set`}</span>
            </summary>
            <div className="dd-grid-2">
              {own.map((i) => (
                <Field key={i.key} label={i.label} hint={SOURCE_TEXT[i.source]}>
                  <input
                    className="dd-input"
                    type={i.secret ? 'password' : 'text'}
                    autoComplete="off"
                    placeholder={i.secret ? (i.isSet ? '•••••• (set; type to replace)' : '') : i.placeholder}
                    value={edits[i.key] !== undefined ? edits[i.key] : i.value}
                    onChange={(e) => setEdits({ ...edits, [i.key]: e.target.value })}
                  />
                </Field>
              ))}
            </div>
          </details>
        );
      })}
    </Card>
  );
}
