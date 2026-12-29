/* eslint-disable react/prop-types */
import React from 'react';
import Shell from '../Shell';
import useSettings from './useSettings';
import SoundSettings from './SoundSettings';
import DailyMix from '../DailyMix';
import PlaylistExtras from './PlaylistExtras';
import ListenBrainz from './ListenBrainz';

// Where new songs start from and how they should sound.
export default function SettingsSources() {
  const s = useSettings({ withPlaylists: true });
  if (!s.ready) return <Shell title="Settings" section="settings" loading={!s.error} error={s.error} />;
  const { features } = s;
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
      <DailyMix features={features} playlists={s.playlists} setFeature={s.setFeature} busy={s.busy} />
      <PlaylistExtras s={s} />
      <ListenBrainz s={s} />
    </Shell>
  );
}
