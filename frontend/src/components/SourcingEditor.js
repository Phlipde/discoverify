/* eslint-disable react/prop-types */
import React, { useState } from 'react';
import PlaylistPicker from './PlaylistPicker';
import { Button, Check, Help, RangeField } from './ui';

// Where the recommendations start from, and how new the artists should be.
export default function SourcingEditor({ source, discovery, playlists, busy, onSave }) {
  const [type, setType] = useState((source && source.type) || 'top');
  const [playlistId, setPlaylistId] = useState((source && source.playlistId) || null);
  const [disc, setDisc] = useState(typeof discovery === 'number' ? discovery : 50);

  const changed =
    type !== ((source && source.type) || 'top') ||
    (type === 'playlist' && playlistId !== ((source && source.playlistId) || null)) ||
    disc !== discovery;
  const valid = type === 'top' || !!playlistId;

  return (
    <div>
      <div className="dd-subhead">Based on</div>
      <Check
        type="radio"
        name="seedsource"
        checked={type === 'top'}
        onChange={() => setType('top')}
        title="Your top tracks and artists"
        desc="The time ranges are set on the Sound page."
      />
      <Check
        type="radio"
        name="seedsource"
        checked={type === 'playlist'}
        onChange={() => setType('playlist')}
        title="A playlist of yours"
        desc="5 random songs from it each day."
      />
      {type === 'playlist' ? (
        <div style={{ margin: '4px 0 12px 34px' }}>
          <PlaylistPicker
            playlists={playlists}
            value={playlistId}
            onChange={setPlaylistId}
            disabled={busy}
            allowNew={false}
            emptyLabel="Choose the playlist to start from"
          />
        </div>
      ) : null}

      <RangeField name="discovery" value={disc} before={discovery} onChange={setDisc} />
      <Help>
        0 to 33: artists you know first. 34 to 66: no preference. 67 to 100:
        artists you know are left out (they only fill up if fewer than 10
        new-artist songs are found).
      </Help>
      <Button
        variant="primary"
        disabled={busy || !changed || !valid}
        onClick={() =>
          onSave({
            seedSource: { type, playlistId: type === 'playlist' ? playlistId : null },
            discovery: disc,
          })
        }
      >
        Save
      </Button>
    </div>
  );
}
