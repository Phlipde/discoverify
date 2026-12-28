/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import { SLIDER_ORDER } from '../helpers/sliderInfo';
import {
  Button, Card, Check, Cover, Empty, Field, Help, RangeField, SkeletonTracks, Tag, TrackItem, artistNames,
} from '../components/ui';

import Shell from './Shell';

import './discoverDaily.scss';

const SOURCE_LABEL = { reccobeats: 'ReccoBeats', lastfm: 'Last.fm', radar: 'Release radar', listenbrainz: 'ListenBrainz', gemini: 'Gemini',
  'mix-saved': 'Daily mix: your saved songs', 'mix-recent': 'Daily mix: recently played', 'mix-top': 'Daily mix: your top songs', 'mix-revisit': 'Daily mix: your saved playlists', deepcut: 'Deep cuts' };
const BUCKET_LABEL = { new: 'new', yesterday: 'backfill', older: 'backfill', liked: 'in library' };

// Tags only for what is unusual; "new" is the normal case and needs none.
function trackTags(t) {
  const tags = [];
  if (t.bucket && t.bucket !== 'new') {
    tags.push(<Tag key="b" color="amber">{BUCKET_LABEL[t.bucket] || t.bucket}</Tag>);
  }
  if (t.artistScore) {
    tags.push(
      <Tag key="s" color={t.artistScore > 0 ? 'green' : 'red'} title="Learned from your likes and skips">
        {t.artistScore > 0 ? 'artist you like' : 'artist you skip'}
      </Tag>
    );
  }
  return tags;
}

// The source moves into the "why" list instead of a tag on every row.
const whyOf = (t) => [
  ...(t.source ? [`Found via ${SOURCE_LABEL[t.source] || t.source}`] : []),
  ...(t.reasons || []),
];

export default function DiscoverDailyPreview() {
  const [user, setUser] = useState(null);
  const [state, setState] = useState(null);
  const [profileId, setProfileId] = useState('main');
  const [result, setResult] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [progress, setProgress] = useState('');
  const [live, setLive] = useState(true);
  const [pending, setPending] = useState(false);

  const profileSettings = (s, id) => {
    if (!s) return null;
    if (id === 'main') return { playlistOptions: s.playlistOptions, discovery: s.discovery };
    const e = (s.extraPlaylists || []).find((x) => x.id === id);
    return e ? { playlistOptions: e.playlistOptions, discovery: e.discovery } : null;
  };

  useEffect(() => {
    const stored = sessionStorage.getItem('discoverDaily_user');
    if (!stored || stored === 'null') {
      window.location = `${window.location.origin}/login`;
      return;
    }
    const usr = JSON.parse(stored);
    setUser(usr);
    DiscoverDailyHelper.getFilters(usr.userId, usr.refreshToken)
      .then((s) => {
        setState(s);
        setDraft(profileSettings(s, 'main'));
      })
      .catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (label, fn) => {
    setBusy(label);
    setProgress('');
    setError('');
    setMessage('');
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  const changes = () => {
    const cur = profileSettings(state, profileId);
    const o = {};
    if (JSON.stringify(draft.playlistOptions) !== JSON.stringify(cur.playlistOptions)) {
      o.playlistOptions = draft.playlistOptions;
    }
    if (draft.discovery !== cur.discovery) o.discovery = draft.discovery;
    return Object.keys(o).length ? o : null;
  };

  const doPreview = () =>
    run('preview', async () => {
      const res = await DiscoverDailyHelper.runPreview(user.userId, user.refreshToken, profileId, null, setProgress);
      setResult(res.preview);
    });

  const doCompare = () =>
    run('compare', async () => {
      const o = changes();
      if (!o) throw new Error('Change a slider first.');
      const res = await DiscoverDailyHelper.runPreview(user.userId, user.refreshToken, profileId, o, setProgress);
      setResult(res.preview);
    });

  // Live preview: after a slider is let go, compare again once nothing else
  // runs. Several quick changes collapse into one run.
  useEffect(() => {
    if (!live || !pending || busy || !state || !draft) return undefined;
    const t = setTimeout(() => {
      setPending(false);
      if (changes()) doCompare();
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, pending, busy, draft]);

  const doApply = () =>
    run('apply', async () => {
      const o = changes();
      if (!o) return;
      let s;
      if (profileId === 'main') {
        if (o.playlistOptions) {
          await DiscoverDailyHelper.updatePlaylistOptions(o.playlistOptions, user.userId, user.refreshToken);
        }
        if (o.discovery !== undefined) {
          await DiscoverDailyHelper.updateSourcing(user.userId, user.refreshToken, 'main', { discovery: o.discovery });
        }
        s = await DiscoverDailyHelper.getFilters(user.userId, user.refreshToken);
      } else {
        s = await DiscoverDailyHelper.updateExtraPlaylist(user.userId, user.refreshToken, profileId, {
          playlistOptions: o.playlistOptions,
        });
        if (o.discovery !== undefined) {
          s = await DiscoverDailyHelper.updateSourcing(user.userId, user.refreshToken, profileId, { discovery: o.discovery });
        }
      }
      setState(s);
      setDraft(profileSettings(s, profileId));
      setMessage('Settings saved. They apply from the next update.');
    });

  const lead = "Today's songs and why they were picked. Nothing is saved until you press Apply.";

  if (!state || !draft) {
    return <Shell title="Preview" lead={lead} loading={!error} error={error} />;
  }

  const cur = profileSettings(state, profileId);
  const dirty = !!changes();
  const view = result && (result.changed || result.current);
  const removedIds = new Set(((result && result.diff && result.diff.removed) || []).map((t) => t.id));
  const addedIds = new Set(((result && result.diff && result.diff.added) || []).map((t) => t.id));
  const working = busy === 'preview' || busy === 'compare';

  const setValue = (key, v) =>
    setDraft(
      key === 'discovery'
        ? { ...draft, discovery: v }
        : { ...draft, playlistOptions: { ...draft.playlistOptions, [key]: v } }
    );

  const sidebar = (
    <aside className="dd-split-side">
      <Card
        title="Settings"
        footer={(
          <div className="dd-btn-row">
            {live ? null : (
              <Button disabled={!!busy || !dirty} onClick={doCompare}>
                {busy === 'compare' ? 'Comparing…' : 'Compare'}
              </Button>
            )}
            <Button variant="primary" disabled={!!busy || !dirty} onClick={doApply}>Apply</Button>
            <Button variant="ghost" disabled={!!busy || !dirty} onClick={() => setDraft(cur)}>Reset</Button>
          </div>
        )}
      >
        <Field label="Playlist">
          <select
            className="dd-select"
            value={profileId}
            disabled={!!busy}
            onChange={(e) => {
              setProfileId(e.target.value);
              setDraft(profileSettings(state, e.target.value));
              setResult(null);
            }}
          >
            <option value="main">Discover Daily</option>
            {(state.extraPlaylists || []).map((e) => (
              <option key={e.id} value={e.id}>{e.name}</option>
            ))}
          </select>
        </Field>
        <Check
          checked={live}
          onChange={setLive}
          title="Update automatically"
          desc="Compares again when you let go of a slider."
        />
        {[...SLIDER_ORDER, 'discovery'].map((key) => (
          <RangeField
            key={key}
            name={key}
            compact
            value={key === 'discovery' ? draft.discovery : draft.playlistOptions[key]}
            before={key === 'discovery' ? cur.discovery : cur.playlistOptions[key]}
            onChange={(v) => setValue(key, v)}
            onCommit={() => setPending(true)}
          />
        ))}
      </Card>
    </aside>
  );

  let results;
  if (working) {
    results = (
      <Card>
        <div className="dd-working" role="status">
          <span className="dd-pulse" />
          <span>{progress || 'Starting'}… This can take a few minutes.</span>
        </div>
        <SkeletonTracks rows={8} />
      </Card>
    );
  } else if (!result) {
    results = (
      <Card>
        <Empty>
          <p>Run a preview to see today&apos;s songs with their covers and why each one was picked.</p>
          <Button variant="primary" onClick={doPreview}>Preview today&apos;s playlist</Button>
        </Empty>
      </Card>
    );
  } else {
    results = (
      <>
        {result.diff ? (
          <Card title="What the change does">
            <div className="dd-diff">
              <Tag color="green">+{result.diff.added.length} in</Tag>
              <Tag color="red">−{result.diff.removed.length} out</Tag>
              <Tag>{result.diff.kept} stay</Tag>
            </div>
            {result.diff.removed.length ? (
              <>
                <h3 className="dd-subhead">Would drop out</h3>
                <ul className="dd-tracks">
                  {result.diff.removed.map((t) => (
                    <TrackItem key={t.id} t={t} mark="removed" tags={trackTags(t)} why={whyOf(t)} />
                  ))}
                </ul>
              </>
            ) : null}
          </Card>
        ) : null}

        <Card
          title={`${result.diff ? 'With your changes' : "Today's playlist"} · ${view.tracks.length} songs`}
          actions={<Button size="sm" disabled={!!busy} onClick={doPreview}>Run again</Button>}
        >
          {(result.seeds || []).length ? (
            <div className="dd-seedrow">
              <span className="dd-help">Based on</span>
              {result.seeds.map((s) => (
                <span key={s.id} className="dd-seedrow-item" title={`${s.name} · ${artistNames(s)}`}>
                  <Cover src={s.image} size={32} />
                  <span>{s.name}</span>
                </span>
              ))}
            </div>
          ) : null}
          <Help>{view.candidateCount} candidates checked.</Help>
          <ul className="dd-tracks">
            {view.tracks.map((t) => (
              <TrackItem
                key={t.id}
                t={t}
                tags={trackTags(t)}
                why={whyOf(t)}
                mark={addedIds.has(t.id) ? 'added' : removedIds.has(t.id) ? 'removed' : undefined}
              />
            ))}
          </ul>
        </Card>

        {view.blocked.length ? (
          <details className="dd-details">
            <summary>{`Kept out by your filters · ${view.blocked.length}`}</summary>
            <ul className="dd-tracks">
              {view.blocked.map((t) => (
                <TrackItem key={t.id} t={t} sub={`${artistNames(t)} · ${t.reason}`} />
              ))}
            </ul>
          </details>
        ) : null}
      </>
    );
  }

  return (
    <Shell title="Preview" lead={lead} width={1180} message={message} error={error}>
      <div className="dd-split">
        {sidebar}
        <div className="dd-split-main">{results}</div>
      </div>
    </Shell>
  );
}
