/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import Slider from '@material-ui/core/Slider';
import { Check, Feature } from '../../components/ui';

// Songs that get a fixed slot in the daily list: new releases and deep cuts.
export default function PlaylistExtras({ s }) {
  const { features } = s;
  const dc = features.deepCuts || { enabled: false, share: 30 };
  const [share, setShare] = useState(dc.share || 30);
  useEffect(() => setShare(dc.share || 30), [dc.share]);
  return (
    <Feature title="Extra slots" desc="Songs that get a fixed place in the daily list next to the recommendations.">
      <Check
        checked={features.releaseRadar !== false}
        disabled={s.busy || features.learning === false}
        onChange={(v) => s.setFeature({ releaseRadar: v })}
        title="New releases"
        desc="Releases of the last 4 weeks from up to 10 artists you like most, at most 5 a day. Needs “Learning”."
      />
      <Check
        checked={!!dc.enabled}
        disabled={s.busy}
        onChange={(v) => s.setFeature({ deepCuts: { enabled: v, share } })}
        title="Deep cuts"
        desc="Lesser-known album tracks (not the first three) from artists you like instead of only their hits."
      />
      {dc.enabled ? (
        <div className="dd-range">
          <div className="dd-range-head">
            <span className="dd-range-title" id="range-deepcuts">Deep cuts: share of the playlist</span>
            <span className="dd-range-value">{share}%</span>
          </div>
          <Slider
            value={share}
            min={10}
            max={60}
            step={5}
            disabled={s.busy}
            valueLabelDisplay="auto"
            aria-labelledby="range-deepcuts"
            onChange={(e, v) => setShare(v)}
            onChangeCommitted={(e, v) => s.setFeature({ deepCuts: { enabled: true, share: v } })}
          />
        </div>
      ) : null}
    </Feature>
  );
}
