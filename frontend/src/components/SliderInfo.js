/* eslint-disable react/prop-types */
import React from 'react';
import SLIDER_INFO from '../helpers/sliderInfo';

const row = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: 16,
  color: '#b3b3b3',
  fontSize: 13,
  marginTop: 2,
};

// Shows what a slider measures (part="what", above the slider) and what its
// two ends mean (part="ends", below it). Without part it shows both.
export default function SliderInfo({ name, value, part }) {
  const info = SLIDER_INFO[name];
  if (!info) return null;
  if (part === 'what') {
    return (
      <div style={{ color: '#ddd', fontSize: 15, margin: '4px 0 8px', textAlign: 'left' }}>
        {info.what}
      </div>
    );
  }
  return (
    <div style={{ textAlign: 'left', marginBottom: 8 }}>
      {part !== 'ends' ? (
        <div style={{ color: '#ddd', fontSize: 14, marginBottom: 4 }}>
          {info.what}
        </div>
      ) : null}
      <div style={row}>
        <span>
          <strong style={{ color: '#fff' }}>0</strong> = {info.low}
        </span>
        <span style={{ textAlign: 'right' }}>
          {info.high} = <strong style={{ color: '#fff' }}>100</strong>
        </span>
      </div>
      {Array.isArray(value) ? (
        <div style={{ ...row, justifyContent: 'center', color: '#1db954' }}>
          Your range: {value[0]} to {value[1]}
        </div>
      ) : null}
    </div>
  );
}
