/* eslint-disable react/prop-types */
import React, { useState } from 'react';
import PlaylistPicker from './PlaylistPicker';
import { Check, Help, RangeField } from './ui';

let counter = 0;

// Where the recommendations start from, and how new the artists should be.
export default function SourcingEditor({ source, discovery, playlists, busy, onSave }) {
  const [group] = useState(() => { counter += 1; return `seedsource-${counter}`; });
  const [type, setType] = useState((source && source.type) || 'top');
  const [playlistId, setPlaylistId] = useState((source && source.playlistId) || null);
  const [disc, setDisc] = useState(typeof discovery === 'number' ? discovery : 50);

  const commit = (patch) => {
    const next = {
      type, playlistId, disc, ...patch,
    };
    if (next.type === 'playlist' && !next.playlistId) return; // wait until a playlist is chosen
    onSave({
      seedSource: { type: next.type, playlistId: next.type === 'playlist' ? next.playlistId : null },
      discovery: next.disc,
    });
  };

  return (
    <div>
      <div className="dd-subhead">Based on</div>
      <Check
        type="radio"
        name={group}
        checked={type === 'top'}
        onChange={() => { setType('top'); commit({ type: 'top' }); }}
        title="Your top tracks and artists"
        desc="The time ranges are the starting points above."
      />
      <Check
        type="radio"
        name={group}
        checked={type === 'playlist'}
        onChange={() => { setType('playlist'); commit({ type: 'playlist' }); }}
        title="A playlist of yours"
        desc="5 random songs from it each day."
      />
      {type === 'playlist' ? (
        <div style={{ margin: '4px 0 12px 34px' }}>
          <PlaylistPicker
            playlists={playlists}
            value={playlistId}
            onChange={(id) => { setPlaylistId(id); commit({ playlistId: id }); }}
            disabled={busy}
            allowNew={false}
            emptyLabel="Choose the playlist to start from"
          />
        </div>
      ) : null}

      <RangeField name="discovery" value={disc} onChange={setDisc} onCommit={(v) => commit({ disc: v })} />
      <Help>
        0 to 33: artists you know first. 34 to 66: no preference. 67 to 100:
        artists you know are left out (they only fill up if fewer than 10
        new-artist songs are found).
      </Help>
    </div>
  );
}
