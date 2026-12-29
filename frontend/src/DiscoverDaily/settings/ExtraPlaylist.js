/* eslint-disable react/prop-types */
import React, { useState } from 'react';
import PlaylistPicker from '../../components/PlaylistPicker';
import SourcingEditor from '../../components/SourcingEditor';
import { SLIDER_ORDER, RANGE_HINT } from '../../helpers/sliderInfo';
import {
  Button, Feature, Field, Help, RangeField, fmtDate,
} from '../../components/ui';

// One extra playlist: name, target, sound and starting points of its own.
export default function ExtraPlaylist({
  extra, playlists, usedBy, busy, onSave, onPick, onRemove, onSaveSourcing,
}) {
  const [name, setName] = useState(extra.name);
  const [opts, setOpts] = useState(extra.playlistOptions);
  const last = extra.lastRun;

  return (
    <Feature
      title={extra.name}
      desc={last
        ? `Last update ${fmtDate(last.at)}: ${last.count} songs, ${last.fresh} new.`
        : 'Not filled yet. This happens on the next update.'}
      actions={<Button variant="link" disabled={busy} onClick={onRemove}>Remove</Button>}
    >
      <Field label="Name">
        <input
          className="dd-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name !== extra.name && onSave({ name, playlistOptions: opts })}
        />
      </Field>
      <PlaylistPicker
        playlists={playlists}
        value={extra.playlistId}
        onChange={onPick}
        disabled={busy}
        usedBy={usedBy}
        newLabel={`Create a new "${extra.name}" playlist`}
      />
      <details className="dd-details">
        <summary>Sound</summary>
        <Help>{RANGE_HINT}</Help>
        {SLIDER_ORDER.map((key) => (
          <RangeField
            key={key}
            name={key}
            value={opts[key]}
            minGap={20}
            compact
            onChange={(v) => setOpts({ ...opts, [key]: v })}
            onCommit={(v) => onSave({ name: extra.name, playlistOptions: { ...opts, [key]: v } })}
          />
        ))}
      </details>
      <details className="dd-details">
        <summary>Starting points</summary>
        <SourcingEditor
          key={JSON.stringify([extra.seedSource, extra.discovery])}
          source={extra.seedSource}
          discovery={extra.discovery}
          playlists={playlists}
          busy={busy}
          onSave={onSaveSourcing}
        />
      </details>
    </Feature>
  );
}
