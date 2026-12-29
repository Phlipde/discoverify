/* eslint-disable react/prop-types */
import React, { useState } from 'react';
import PlaylistPicker from '../../components/PlaylistPicker';
import {
  Button, Feature, Field, Help, fmtDate,
} from '../../components/ui';
import Shell from '../Shell';
import useSettings from './useSettings';
import ExtraPlaylist from './ExtraPlaylist';
import MoodPlaylists from './MoodPlaylists';

const PRESET_LABELS = {
  '': 'Same settings as Discover Daily',
  chill: 'Chill (calm, acoustic)',
  energy: 'Energy (loud, danceable)',
  focus: 'Focus (calm, instrumental)',
};

// Where the songs go: the daily playlist, extra playlists, moods, the archive.
export default function SettingsPlaylists() {
  const s = useSettings({ withPlaylists: true });
  const [newName, setNewName] = useState('');
  const [newPreset, setNewPreset] = useState('chill');

  if (!s.ready) return <Shell title="Settings" section="settings" loading={!s.error} error={s.error} />;
  const { state, features } = s;
  const extras = state.extraPlaylists || [];
  const archiveOn = (features.archive || 'daily') !== 'off';

  const updateNow = () =>
    s.run(async () => {
      const res = await s.call('updateNow');
      s.apply(res);
      const r = res.run || {};
      const total = (r.results || []).reduce((n, x) => n + x.count, 0);
      if ((r.problems || []).length) throw new Error(r.problems.join(' / '));
      s.setMessage(`Updated ${(r.results || []).length} playlist(s), ${total} songs.`);
    });

  const addExtra = () =>
    s.run(async () => {
      const name = newName.trim() || (newPreset ? `Daily ${PRESET_LABELS[newPreset].split(' ')[0]}` : 'Discover Daily 2');
      s.apply(await s.call('addExtraPlaylist', name, newPreset));
      setNewName('');
    }, 'Playlist added. Choose where it goes, or a new one is created on the next update.');

  const saveExtra = (id, changes) =>
    s.run(async () => {
      s.apply(await s.call('updateExtraPlaylist', id, changes));
    }, 'Saved. Applies from the next update.');

  const removeExtra = (extra) => {
    // eslint-disable-next-line no-alert
    if (!window.confirm(`Remove "${extra.name}"? The Spotify playlist itself stays.`)) return;
    s.run(async () => {
      s.apply(await s.call('removeExtraPlaylist', extra.id));
    }, 'Removed.');
  };

  const arch = state.archive || {};

  return (
    <Shell
      title="Settings"
      lead="Where your songs go, where they come from, what is kept out and what the app learns."
      section="settings"
      width={860}
      message={s.message}
      error={s.error}
    >
      <Feature
        title="Discover Daily"
        desc="Your daily playlist. The chosen playlist is replaced completely on every update, every morning."
        footer={(
          <>
            <Button variant="primary" disabled={s.busy} onClick={updateNow}>
              {s.busy ? 'Working…' : 'Update all playlists now'}
            </Button>
            <span className="dd-muted" style={{ fontSize: 14 }}>Takes up to a minute.</span>
          </>
        )}
      >
        <PlaylistPicker
          playlists={s.playlists}
          value={s.playlistId}
          onChange={(id) => s.choosePlaylist(id, 'main')}
          disabled={s.busy}
          usedBy={s.usedByExcept('main')}
        />
      </Feature>

      <div className="dd-group-title">More playlists</div>
      {extras.map((e) => (
        <ExtraPlaylist
          key={`${e.id}-${JSON.stringify(e.playlistOptions)}-${e.name}`}
          extra={e}
          playlists={s.playlists}
          usedBy={s.usedByExcept(e.id)}
          busy={s.busy}
          onSave={(changes) => saveExtra(e.id, changes)}
          onPick={(id) => s.choosePlaylist(id, e.id)}
          onRemove={() => removeExtra(e)}
          onSaveSourcing={(changes) => s.saveSourcing(e.id, changes)}
        />
      ))}
      {extras.length < (state.maxExtraPlaylists || 5) ? (
        <Feature
          title="Add a playlist"
          desc={`More daily playlists with their own sound, e.g. “Daily Chill”. Same filters, never the same songs on the same day. Up to ${state.maxExtraPlaylists || 5}.`}
          open
        >
          <div className="dd-grid-2">
            <Field label="Name">
              <input className="dd-input" value={newName} placeholder="e.g. Daily Chill" onChange={(e) => setNewName(e.target.value)} />
            </Field>
            <Field label="Starting sound">
              <select className="dd-select" value={newPreset} onChange={(e) => setNewPreset(e.target.value)}>
                {Object.entries(PRESET_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
            </Field>
          </div>
          <Button variant="primary" disabled={s.busy} onClick={addExtra}>Add playlist</Button>
        </Feature>
      ) : null}
      <MoodPlaylists s={s} />

      <div className="dd-group-title">Keep</div>
      <Feature
        title="Archive"
        desc="Collects every day’s songs in a separate playlist so nothing is lost when the daily one is replaced. Songs are only added, never removed."
        on={archiveOn}
        disabled={s.busy}
        onToggle={(v) => s.setFeature({ archive: v ? 'daily' : 'off' })}
        status={arch.lastArchivedAt ? `Last run ${fmtDate(arch.lastArchivedAt)}, ${arch.lastCount} songs added.` : null}
      >
        <Field label="When">
          <select
            className="dd-select"
            value={features.archive || 'daily'}
            disabled={s.busy}
            onChange={(e) => s.setFeature({ archive: e.target.value })}
          >
            <option value="daily">Add every day’s songs</option>
            <option value="weekly">Add the week’s songs every Sunday</option>
          </select>
        </Field>
        <PlaylistPicker
          playlists={s.playlists}
          value={arch.playlistId || null}
          onChange={(id) => s.choosePlaylist(id, 'archive')}
          disabled={s.busy}
          usedBy={s.usedByExcept('archive')}
          newLabel={'Create a new "Discover Daily Archiv" playlist'}
          appends
        />
        <Help>
          {arch.playlistId ? (
            <a href={`https://open.spotify.com/playlist/${arch.playlistId}`} target="_blank" rel="noopener noreferrer">
              Open archive in Spotify
            </a>
          ) : 'It is created on the next update.'}
        </Help>
      </Feature>
    </Shell>
  );
}
