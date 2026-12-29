/* eslint-disable react/prop-types */
import React, { useState } from 'react';
import {
  Button, Check, Feature, Field, Tag,
} from '../../components/ui';

// ListenBrainz: more similar songs, optionally your most played songs as starting points.
export default function ListenBrainz({ s }) {
  const { state } = s;
  const saved = state.listenbrainz || {};
  const [lb, setLb] = useState({ username: saved.username || '', token: '', useAsSeed: !!saved.useAsSeed });
  const send = (next, done) =>
    s.run(async () => {
      const body = { username: next.username, useAsSeed: next.useAsSeed };
      if (next.token) body.token = next.token;
      s.apply(await s.call('updateListenbrainz', body));
      setLb({ ...next, token: '' });
    }, done);

  return (
    <Feature
      title="ListenBrainz"
      desc="Similar songs from ListenBrainz when the main source finds too few, and optionally your most played songs as starting points."
      actions={<Tag>optional</Tag>}
      open={false}
      footer={(
        <>
          <Button variant="primary" disabled={s.busy} onClick={() => send(lb, 'ListenBrainz settings saved.')}>Save login</Button>
          <Button
            disabled={s.busy || !lb.username}
            onClick={() => s.run(async () => {
              const r = await s.call('testListenbrainz', { username: lb.username, token: lb.token });
              s.setMessage(`ListenBrainz: ${r.result.message}`);
            })}
          >
            Test connection
          </Button>
        </>
      )}
    >
      <div className="dd-grid-2">
        <Field label="Username">
          <input className="dd-input" value={lb.username} onChange={(e) => setLb({ ...lb, username: e.target.value })} />
        </Field>
        <Field label="User token" hint="Stored encrypted and never shown again.">
          <input
            className="dd-input"
            type="password"
            autoComplete="off"
            placeholder={saved.hasToken ? 'Saved (type to replace)' : 'Optional'}
            value={lb.token}
            onChange={(e) => setLb({ ...lb, token: e.target.value })}
          />
        </Field>
      </div>
      <Check
        checked={lb.useAsSeed}
        disabled={s.busy}
        onChange={(v) => {
          const next = { ...lb, useAsSeed: v };
          setLb(next);
          send(next, 'Saved.');
        }}
        title="Use my ListenBrainz top songs as starting points"
      />
    </Feature>
  );
}
