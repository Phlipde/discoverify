/* eslint-disable react/prop-types */
import React from 'react';
import { Feature } from '../../components/ui';
import { CuratorBody } from '../GeminiCurator';
import { AiEditorBody } from '../AiEditor';

// Everything Gemini does, in one place: it shares one daily budget and one privacy note.
export default function GeminiCard({ s }) {
  if (!s.state.geminiConfigured) return null;
  return (
    <Feature
      title="Gemini"
      desc="Extra song ideas and an editor for the daily list. Both use the app’s shared daily Gemini budget; each is off until you switch it on."
    >
      <CuratorBody state={s.state} busy={s.busy} setFeature={s.setFeature} />
      <AiEditorBody state={s.state} user={s.user} busy={s.busy} setFeature={s.setFeature} onError={s.setError} />
    </Feature>
  );
}
