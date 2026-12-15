/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import Slider from '@material-ui/core/Slider';
import { Check } from '../components/ui';

/** Deep cuts toggle + share slider for the Smart features card. */
export default function DeepCutsSetting({ features, setFeature, busy }) {
  const dc = (features && features.deepCuts) || { enabled: false, share: 30 };
  const [share, setShare] = useState(dc.share || 30);
  useEffect(() => setShare(dc.share || 30), [dc.share]);
  return (
    <>
      <Check
        checked={!!dc.enabled}
        disabled={busy}
        onChange={(v) => setFeature({ deepCuts: { enabled: v, share } })}
        title="Deep cuts"
        desc="Mixes in lesser-known album tracks from artists you like instead of only their hits: songs from the middle and back of their albums, skipping the first three tracks."
      />
      {dc.enabled ? (
        <div className="dd-range">
          <div className="dd-range-head">
            <span className="dd-range-title" id="range-deepcuts">Share of the playlist</span>
            <span className="dd-range-value">{share}%</span>
          </div>
          <Slider
            value={share}
            min={10}
            max={60}
            step={5}
            disabled={busy}
            valueLabelDisplay="auto"
            aria-labelledby="range-deepcuts"
            onChange={(e, v) => setShare(v)}
            onChangeCommitted={(e, v) => setFeature({ deepCuts: { enabled: true, share: v } })}
          />
        </div>
      ) : null}
    </>
  );
}
