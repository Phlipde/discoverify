/* eslint-disable react/button-has-type */
/* eslint-disable react/prop-types */
import React, { useState } from 'react';
import Slider from '@material-ui/core/Slider';
import PlaylistPicker from './PlaylistPicker';
import SliderInfo from './SliderInfo';

const small = { color: '#b3b3b3', fontSize: 13 };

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
  const band = disc <= 33 ? 'Familiar' : disc >= 67 ? 'New artists only' : 'Mixed';

  return (
    <div style={{ textAlign: 'left' }}>
      <strong>Based on</strong>
      <label style={{ display: 'block', marginTop: 4 }}>
        <input
          type="radio"
          checked={type === 'top'}
          onChange={() => setType('top')}
        />{' '}
        Your top tracks and artists{' '}
        <span style={small}>(which time ranges: Playlist options → Recommendation Seeds)</span>
      </label>
      <label style={{ display: 'block' }}>
        <input
          type="radio"
          checked={type === 'playlist'}
          onChange={() => setType('playlist')}
        />{' '}
        A playlist of yours{' '}
        <span style={small}>(5 random songs from it each day)</span>
      </label>
      {type === 'playlist' ? (
        <div style={{ margin: '6px 0 10px 22px' }}>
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

      <div style={{ marginTop: 10 }}>
        <strong>Discovery: {band}</strong>
        <SliderInfo name="discovery" part="what" />
        <Slider
          value={disc}
          min={0}
          max={100}
          valueLabelDisplay="auto"
          onChange={(e, v) => setDisc(v)}
          style={{ color: '#1db954' }}
        />
        <SliderInfo name="discovery" part="ends" />
        <div style={small}>
          0 to 33: artists you know first. 34 to 66: no preference. 67 to
          100: artists you know are left out (they only fill up if fewer
          than 10 new-artist songs are found).
        </div>
      </div>
      <button
        className="btn btn-primary spotify-button"
        style={{ marginTop: 8 }}
        disabled={busy || !changed || !valid}
        onClick={() =>
          onSave({
            seedSource: { type, playlistId: type === 'playlist' ? playlistId : null },
            discovery: disc,
          })
        }
      >
        Save
      </button>
    </div>
  );
}
