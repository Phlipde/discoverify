import React, { useEffect, useRef, useState } from 'react';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import {
  Button, Check, Feature, Help, Notice,
} from '../components/ui';

import './discoverDaily.scss';

const LABELS = {
  playlistOptions: 'sound sliders',
  filters: 'filters and blocklist',
  seedSource: 'seed source',
  discovery: 'discovery slider',
  features: 'feature switches',
  mail: 'weekly mail',
  listenbrainz: 'ListenBrainz username',
  extraPlaylists: 'extra playlists',
  taste: 'taste profile',
  ratings: 'ratings',
  history: 'suggestion history',
};

// Export, import and the Spotify data download, shown under Settings → Account.
export default function DataTools() {
  const [user, setUser] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [file, setFile] = useState(null);
  const [learned, setLearned] = useState(false);
  const input = useRef(null);
  const spInput = useRef(null);
  const [sp, setSp] = useState(null); // {stats, signals} of the imported Spotify files
  const [spMsg, setSpMsg] = useState('');

  useEffect(() => {
    const stored = sessionStorage.getItem('discoverDaily_user');
    if (!stored || stored === 'null') {
      window.location = `${window.location.origin}/login`;
      return;
    }
    const u = JSON.parse(stored);
    setUser(u);
    DiscoverDailyHelper.spotifyExportStatus(u.userId, u.refreshToken).then(setSp).catch(() => {});
  }, []);

  const pickSpotify = async (ev) => {
    const files = [...(ev.target.files || [])];
    ev.target.value = '';
    if (!files.length) return;
    setBusy('spotify');
    setError('');
    setSpMsg('');
    const lines = [];
    try {
      for (let i = 0; i < files.length; i += 1) {
        const f = files[i];
        setSpMsg(`Reading ${f.name} (${i + 1} of ${files.length})…`);
        let json;
        try {
          json = JSON.parse(await f.text());
        } catch (e) {
          lines.push(`${f.name}: not a JSON file, skipped`);
          continue;
        }
        try {
          // eslint-disable-next-line no-await-in-loop
          const r = await DiscoverDailyHelper.importSpotifyFile(user.userId, user.refreshToken, json);
          lines.push(`${f.name}: ${r.added} new of ${r.rows} entries`);
        } catch (e) {
          lines.push(`${f.name}: ${e.message}`);
        }
      }
      setSp(await DiscoverDailyHelper.spotifyExportStatus(user.userId, user.refreshToken));
      setSpMsg(lines.join('\n'));
    } catch (e) {
      setError(e.message);
    }
    setBusy('');
  };

  const dropSpotify = async () => {
    setBusy('spotify');
    try {
      await DiscoverDailyHelper.deleteSpotifyExport(user.userId, user.refreshToken);
      setSp(await DiscoverDailyHelper.spotifyExportStatus(user.userId, user.refreshToken));
      setSpMsg('Imported Spotify data deleted.');
    } catch (e) {
      setError(e.message);
    }
    setBusy('');
  };

  const doExport = async () => {
    setBusy('export');
    setError('');
    setDone('');
    try {
      const data = await DiscoverDailyHelper.exportData(user.userId, user.refreshToken);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `discoverify-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      setDone('Export downloaded.');
    } catch (e) {
      setError(e.message);
    }
    setBusy('');
  };

  const pick = async (ev) => {
    const f = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    setError('');
    setDone('');
    setFile(null);
    setLearned(false);
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text());
      if (!parsed || parsed.format !== 'discoverify-export' || !parsed.settings) {
        throw new Error('This is not a Discoverify export file.');
      }
      setFile({ name: f.name, parsed });
    } catch (e) {
      setError(e.message.includes('Discoverify') ? e.message : 'The file could not be read as JSON.');
    }
  };

  const doImport = async () => {
    setBusy('import');
    setError('');
    try {
      const r = await DiscoverDailyHelper.importSettings(user.userId, user.refreshToken, file.parsed, learned);
      const what = r.applied.map((k) => LABELS[k] || k).join(', ');
      setDone(`Settings restored: ${what}.`);
      setFile(null);
      setLearned(false);
    } catch (e) {
      setError(e.message);
    }
    setBusy('');
  };

  const hasLearned = !!(file && file.parsed.data
    && (file.parsed.data.taste || file.parsed.data.ratings || file.parsed.data.trackHistory));

  return (
    <>
      {error ? <Notice kind="err">{error}</Notice> : null}
      <Feature title="Export" desc="Download everything stored about you as one file." open={false}>
        <Help>
          Downloads one JSON file with everything stored about you: settings, blocklist, ratings,
          taste profile, suggestion history and skipped songs. Your Spotify login and your
          ListenBrainz token are not included.
        </Help>
        <Button variant="primary" disabled={!user || !!busy} onClick={doExport}>
          {busy === 'export' ? 'Preparing…' : 'Download export'}
        </Button>
      </Feature>

      <Feature title="Import settings" desc="Restore your settings from an export file." open={false}>
        <Help>
          Reads the settings from an export file: sliders, filters and blocklist, seed source, features,
          weekly mail, ListenBrainz username and extra playlists (matched by name). Your Spotify
          playlists are not touched. Taste profile, ratings and history are only restored if you tick the box below.
        </Help>
        <input ref={input} type="file" accept="application/json,.json" onChange={pick} hidden />
        <Button disabled={!user || !!busy} onClick={() => input.current && input.current.click()}>
          Choose file…
        </Button>
        {file ? (
          <div style={{ marginTop: 'var(--dd-s4)' }}>
            <Notice kind="warn">
              {`Apply the settings from “${file.name}”? They replace your current settings.`}
            </Notice>
            {hasLearned ? (
              <Check
                checked={learned}
                onChange={setLearned}
                title="Also restore taste profile, ratings and suggestion history"
                desc="Taste and ratings replace the current ones. History rows are added to what is already stored."
              />
            ) : null}
            <div className="dd-btn-row" style={{ marginTop: 'var(--dd-s3)' }}>
              <Button variant="primary" disabled={!!busy} onClick={doImport}>
                {busy === 'import' ? 'Importing…' : 'Import settings'}
              </Button>
              <Button variant="ghost" disabled={!!busy} onClick={() => setFile(null)}>Cancel</Button>
            </div>
          </div>
        ) : null}
        {done ? <div style={{ marginTop: 'var(--dd-s4)' }}><Notice>{done}</Notice></div> : null}
      </Feature>

      <Feature title="Spotify data download" desc="Import your Spotify listening and search history so the daily mix can learn from it." open={false}>
        <Help>
          Request your data in Spotify under Account, Privacy settings, “Download your data”. The
          “Extended streaming history” package holds every play since you joined, the “Account data”
          package holds your search queries and library. Unzip them and choose the .json files here
          (Streaming_History_Audio_*.json, StreamingHistory_music_*.json, SearchQueries.json,
          YourLibrary.json). They are stored only on this server and are used to learn your taste
          (favourite artists, what you skip, what you searched for). You can import the same file twice.
        </Help>
        <input ref={spInput} type="file" accept="application/json,.json" multiple onChange={pickSpotify} hidden />
        <div className="dd-btn-row">
          <Button disabled={!user || !!busy} onClick={() => spInput.current && spInput.current.click()}>
            {busy === 'spotify' ? 'Importing…' : 'Choose files…'}
          </Button>
          {sp && (sp.stats.plays || sp.stats.searches || sp.stats.library) ? (
            <Button variant="ghost" disabled={!!busy} onClick={dropSpotify}>Delete imported data</Button>
          ) : null}
        </div>
        {spMsg ? <div style={{ marginTop: 'var(--dd-s4)', whiteSpace: 'pre-line' }}><Notice>{spMsg}</Notice></div> : null}
        {sp && (sp.stats.plays || sp.stats.searches || sp.stats.library) ? (
          <div style={{ marginTop: 'var(--dd-s4)' }}>
            <Help>
              {`Stored: ${sp.stats.plays} plays`}
              {sp.stats.firstPlay ? ` (${sp.stats.firstPlay.slice(0, 10)} to ${sp.stats.lastPlay.slice(0, 10)})` : ''}
              {`, ${sp.stats.searches} searches, ${sp.stats.library} library songs.`}
            </Help>
            {sp.signals.topArtists.length ? (
              <Help>{`Top artists (recent plays count more): ${sp.signals.topArtists.map((a) => a.artist).join(', ')}.`}</Help>
            ) : null}
            {sp.signals.skippedArtists.length ? (
              <Help>{`Mostly skipped: ${sp.signals.skippedArtists.map((a) => a.artist).join(', ')}.`}</Help>
            ) : null}
            {sp.signals.searches.length ? (
              <Help>{`Latest searches: ${sp.signals.searches.map((q) => q.query).join(', ')}.`}</Help>
            ) : null}
          </div>
        ) : null}
      </Feature>
    </>
  );
}
