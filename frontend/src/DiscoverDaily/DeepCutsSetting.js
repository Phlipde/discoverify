/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import Slider from '@material-ui/core/Slider';
import { Feature } from '../components/ui';

/** Deep cuts: switch plus the share of the playlist. */
export default function DeepCutsSetting({ features, setFeature, busy }) {
  const dc = (features && features.deepCuts) || { enabled: false, share: 30 };
  const [share, setShare] = useState(dc.share || 30);
  useEffect(() => setShare(dc.share || 30), [dc.share]);
  return (
    <Feature
      title="Deep cuts"
      desc="Mixes in lesser-known album tracks from artists you like instead of only their hits."
      on={!!dc.enabled}
      disabled={busy}
      onToggle={(v) => setFeature({ deepCuts: { enabled: v, share } })}
    >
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
        <p className="dd-help">Songs from the middle and back of their albums, skipping the first three tracks.</p>
      </div>
    </Feature>
  );
}
