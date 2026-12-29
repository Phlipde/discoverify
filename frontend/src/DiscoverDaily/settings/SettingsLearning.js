/* eslint-disable react/prop-types */
import React from 'react';
import Shell from '../Shell';
import useSettings from './useSettings';
import LearningCard from './LearningCard';
import GeminiCard from './GeminiCard';

// How the app learns from you and how the list is edited.
export default function SettingsLearning() {
  const s = useSettings();
  if (!s.ready) return <Shell title="Settings" section="settings" loading={!s.error} error={s.error} />;

  return (
    <Shell
      title="Settings"
      lead="What the app learns from, and the Gemini features."
      section="settings"
      width={860}
      message={s.message}
      error={s.error}
    >
      <LearningCard s={s} />
      <GeminiCard s={s} />
    </Shell>
  );
}
