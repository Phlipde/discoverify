/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import { Feature, Field, Help } from '../components/ui';

// "Gemini picks": only shown when the server has a Gemini key (state.geminiConfigured).
export default function GeminiCurator({ state, busy, setFeature }) {
  const cur = (state.features && state.features.geminiCurator) || { enabled: false, count: 30 };
  const [count, setCount] = useState(String(cur.count));
  useEffect(() => setCount(String(cur.count)), [cur.count]);
  if (!state.geminiConfigured) return null;

  const commit = () => {
    const n = Math.max(10, Math.min(50, Math.round(Number(count)) || 30));
    setCount(String(n));
    if (n !== cur.count) setFeature({ geminiCurator: { ...cur, count: n } });
  };

  return (
    <Feature
      title="Gemini picks"
      desc="Gemini adds songs of its own to the candidates. They go through the same filters and ranking and show up as “Gemini” in the admin preview."
      on={!!cur.enabled}
      disabled={busy}
      onToggle={(v) => setFeature({ geminiCurator: { ...cur, enabled: v } })}
    >
      <Field label="Songs to ask for (10 to 50)">
        <input
          className="dd-input"
          type="number"
          min="10"
          max="50"
          value={count}
          disabled={busy}
          onChange={(e) => setCount(e.target.value)}
          onBlur={commit}
        />
      </Field>
      <Help>
        What is sent to Google: the titles and artists of your top songs and
        top artists, the songs you gave a thumbs up or down, and the artists you
        blocked. No account details or Spotify tokens. Gemini answers once a
        day; the answer is reused by previews and the real update.
      </Help>
    </Feature>
  );
}
