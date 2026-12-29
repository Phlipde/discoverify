/* eslint-disable react/prop-types */
import React from 'react';
import { Feature } from '../../components/ui';
import Shell from '../Shell';
import useSettings from './useSettings';
import SoundSettings from './SoundSettings';
import DailyMix from '../DailyMix';
import DeepCutsSetting from '../DeepCutsSetting';
import GeminiCurator from '../GeminiCurator';
import ListenBrainz from './ListenBrainz';

// Where new songs start from and how they should sound.
export default function SettingsSources() {
  const s = useSettings({ withPlaylists: true });
  if (!s.ready) return <Shell title="Settings" section="settings" loading={!s.error} error={s.error} />;
  const { state, features } = s;
  return (
    <Shell
      title="Settings"
      lead="Where new songs start from and how they should sound."
      section="settings"
      width={860}
      message={s.message}
      error={s.error}
    >
      <SoundSettings s={s} />

      <div className="dd-group-title">Extra sources</div>
      <DailyMix features={features} playlists={s.playlists} setFeature={s.setFeature} busy={s.busy} mixStats={state.mixStats} />
      <Feature
        title="Release radar"
        desc="New releases (last 4 weeks) from up to 10 artists you like most go to the top of Discover Daily, at most 5 a day. Needs “Learn from what I play and like”."
        on={features.releaseRadar !== false}
        disabled={s.busy || features.learning === false}
        onToggle={(v) => s.setFeature({ releaseRadar: v })}
      />
      <DeepCutsSetting features={features} setFeature={s.setFeature} busy={s.busy} />
      <GeminiCurator state={state} busy={s.busy} setFeature={s.setFeature} />
      <ListenBrainz s={s} />
    </Shell>
  );
}
