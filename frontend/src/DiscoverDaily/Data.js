import React, { useEffect, useRef, useState } from 'react';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import {
  Button, Card, Check, Help, Notice,
} from '../components/ui';
import Shell from './Shell';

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

export default function DiscoverDailyData() {
  const [user, setUser] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [file, setFile] = useState(null);
  const [learned, setLearned] = useState(false);
  const input = useRef(null);

  useEffect(() => {
    const stored = sessionStorage.getItem('discoverDaily_user');
    if (!stored || stored === 'null') {
      window.location = `${window.location.origin}/login`;
      return;
    }
    setUser(JSON.parse(stored));
  }, []);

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
    <Shell title="Data" lead="Take your data with you, or restore your settings from a file." error={error}>
      <Card title="Export">
        <Help>
          Downloads one JSON file with everything stored about you: settings, blocklist, ratings,
          taste profile, suggestion history and skipped songs. Your Spotify login and your
          ListenBrainz token are not included.
        </Help>
        <Button variant="primary" disabled={!user || !!busy} onClick={doExport}>
          {busy === 'export' ? 'Preparing…' : 'Download export'}
        </Button>
      </Card>

      <Card title="Import settings">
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
      </Card>
    </Shell>
  );
}
