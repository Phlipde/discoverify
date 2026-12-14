/* eslint-disable react/button-has-type */
/* eslint-disable jsx-a11y/label-has-associated-control */
import React, { useEffect, useState } from 'react';
import CircularProgress from '@material-ui/core/CircularProgress';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';

import './discoverDaily.scss';

const box = {
  background: '#181818',
  borderRadius: 8,
  padding: '16px 20px',
  marginBottom: 16,
  color: '#fff',
  textAlign: 'left',
};
const small = { color: '#b3b3b3', fontSize: 13 };
const chip = {
  display: 'inline-block',
  background: '#333',
  borderRadius: 16,
  padding: '2px 10px',
  margin: '0 6px 6px 0',
};
const linkBtn = {
  background: 'none',
  border: 'none',
  color: '#1db954',
  cursor: 'pointer',
  padding: '0 4px',
};

export default function DiscoverDailyFilters() {
  const [user, setUser] = useState(null);
  const [state, setState] = useState(null);
  const [filters, setFilters] = useState(null);
  const [playlists, setPlaylists] = useState([]);
  const [playlistId, setPlaylistId] = useState(null);
  const [newGenre, setNewGenre] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const apply = (s) => {
    setState(s);
    setFilters(s.filters);
  };

  const run = async (fn, okMessage) => {
    setBusy(true);
    setMessage('');
    try {
      const result = await fn();
      if (okMessage) setMessage(okMessage);
      return result;
    } catch (e) {
      setMessage(`Something went wrong: ${e.message}`);
      return null;
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const stored = sessionStorage.getItem('discoverDaily_user');
    if (!stored || stored === 'null') {
      window.location = `${window.location.origin}/login`;
      return;
    }
    const usr = JSON.parse(stored);
    setUser(usr);
    run(async () => {
      apply(await DiscoverDailyHelper.getFilters(usr.userId, usr.refreshToken));
      const pl = await DiscoverDailyHelper.getOwnPlaylists(
        usr.userId,
        usr.refreshToken
      );
      setPlaylists(pl.playlists);
      setPlaylistId(pl.playlistId);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!filters) {
    return (
      <div className="DiscoverDailyMain" style={{ padding: 40, color: '#fff' }}>
        {message || <CircularProgress />}
      </div>
    );
  }

  const set = (patch) => setFilters({ ...filters, ...patch });
  const setAi = (patch) => set({ ai: { ...filters.ai, ...patch } });

  const save = () =>
    run(async () => {
      apply(
        await DiscoverDailyHelper.updateFilters(
          user.userId,
          user.refreshToken,
          filters
        )
      );
    }, 'Filters saved. They apply from the next playlist update.');

  const block = (artist) =>
    run(async () => {
      apply(
        await DiscoverDailyHelper.blockArtist(user.userId, user.refreshToken, {
          id: artist.id,
          name: artist.name,
        })
      );
    }, `Blocked ${artist.name}.`);

  const unblock = (artist) =>
    run(async () => {
      apply(
        await DiscoverDailyHelper.unblockArtist(
          user.userId,
          user.refreshToken,
          artist.id
        )
      );
    }, `Unblocked ${artist.name}.`);

  const dismiss = (artist) =>
    run(async () => {
      apply(
        await DiscoverDailyHelper.dismissFlag(
          user.userId,
          user.refreshToken,
          artist.id
        )
      );
    });

  const choosePlaylist = (id) =>
    run(async () => {
      const res = await DiscoverDailyHelper.setPlaylist(
        user.userId,
        user.refreshToken,
        id || null
      );
      setPlaylistId(res.playlistId);
    }, id ? 'Playlist chosen.' : 'A new "Discover Daily" playlist will be created on the next update.');

  const blockedIds = new Set(filters.blockedArtists.map((a) => a.id));

  return (
    <div
      className="DiscoverDailyMain"
      style={{ padding: '30px 5vw', overflowY: 'auto', height: '100vh' }}
    >
      <div style={{ maxWidth: 800, margin: '0 auto' }}>
        <h2 style={{ color: '#fff', textAlign: 'left' }}>
          Filters &amp; Playlist
        </h2>
        <button
          className="btn btn-primary spotify-button"
          onClick={() => {
            window.location = window.location.origin;
          }}
          style={{ marginBottom: 16 }}
        >
          Back
        </button>
        {message ? <p style={{ color: '#1db954' }}>{message}</p> : null}

        <div style={box}>
          <h4>Target playlist</h4>
          <p style={small}>
            Pick one of your own playlists, or let the app create &quot;Discover
            Daily&quot;. Warning: the chosen playlist is completely replaced on
            every update.
          </p>
          <select
            value={playlistId || ''}
            disabled={busy}
            onChange={(e) => choosePlaylist(e.target.value)}
            style={{ width: '100%', padding: 6 }}
          >
            <option value="">Create a new &quot;Discover Daily&quot; playlist</option>
            {playlists.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div style={box}>
          <h4>Blocked genres</h4>
          <p style={small}>
            A track is skipped if any of its artists has a Spotify genre containing
            one of these words (accents are ignored).
          </p>
          <div>
            {filters.blockedGenres.map((g) => (
              <span key={g} style={chip}>
                {g}
                <button
                  style={linkBtn}
                  onClick={() =>
                    set({
                      blockedGenres: filters.blockedGenres.filter((x) => x !== g),
                    })
                  }
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <input
            value={newGenre}
            placeholder="add a genre keyword, e.g. hörspiel"
            onChange={(e) => setNewGenre(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newGenre.trim()) {
                set({
                  blockedGenres: [...filters.blockedGenres, newGenre.trim()],
                });
                setNewGenre('');
              }
            }}
            style={{ width: '100%', padding: 6, marginTop: 6 }}
          />

          <label style={{ display: 'block', marginTop: 12 }}>
            <input
              type="checkbox"
              checked={filters.blockAudiobookPatterns}
              onChange={(e) => set({ blockAudiobookPatterns: e.target.checked })}
            />{' '}
            Skip audiobook-looking tracks (titles like &quot;Kapitel 12&quot;,
            &quot;Chapter 4&quot;, &quot;Folge 7&quot;; albums with
            &quot;Hörbuch&quot;, &quot;Hörspiel&quot;, &quot;ungekürzt&quot;)
          </label>
          <label style={{ display: 'block', marginTop: 8 }}>
            Skip tracks longer than{' '}
            <input
              type="number"
              min="0"
              value={filters.maxDurationMinutes}
              onChange={(e) => set({ maxDurationMinutes: e.target.value })}
              style={{ width: 70 }}
            />{' '}
            minutes (0 = no limit)
          </label>
        </div>

        <div style={box}>
          <h4>AI-generated music</h4>
          <p style={small}>
            Best effort only: no service can reliably detect all AI music. Your
            blocked artists list is the most reliable tool.
          </p>
          <label style={{ display: 'block' }}>
            <input
              type="checkbox"
              checked={filters.ai.useDeezer}
              onChange={(e) => setAi({ useDeezer: e.target.checked })}
            />{' '}
            Check Deezer&apos;s AI label (experimental)
          </label>
          <label style={{ display: 'block', marginTop: 8 }}>
            <input
              type="checkbox"
              checked={filters.ai.heuristics}
              onChange={(e) => setAi({ heuristics: e.target.checked })}
            />{' '}
            Flag artists with no genres and at least{' '}
            <input
              type="number"
              min="1"
              value={filters.ai.heuristicReleaseThreshold}
              onChange={(e) =>
                setAi({ heuristicReleaseThreshold: e.target.value })
              }
              style={{ width: 60 }}
            />{' '}
            releases in the last 12 months, and{' '}
            <select
              value={filters.ai.heuristicAction}
              onChange={(e) => setAi({ heuristicAction: e.target.value })}
            >
              <option value="flag">only list them for review</option>
              <option value="block">also keep them out</option>
            </select>
          </label>
        </div>

        <button
          className="btn btn-primary spotify-button"
          disabled={busy}
          onClick={save}
          style={{ marginBottom: 16 }}
        >
          Save filters
        </button>

        {state.flaggedArtists.length > 0 ? (
          <div style={box}>
            <h4>Flagged as possibly AI</h4>
            {state.flaggedArtists.map((a) => (
              <div key={a.id}>
                {a.name} <span style={small}>({a.reason})</span>
                <button style={linkBtn} disabled={busy} onClick={() => block(a)}>
                  block
                </button>
                <button style={linkBtn} disabled={busy} onClick={() => dismiss(a)}>
                  not AI
                </button>
              </div>
            ))}
          </div>
        ) : null}

        <div style={box}>
          <h4>Blocked artists</h4>
          {filters.blockedArtists.length === 0 ? (
            <p style={small}>None yet. Block artists from the lists below.</p>
          ) : (
            filters.blockedArtists.map((a) => (
              <span key={a.id} style={chip}>
                {a.name}
                <button style={linkBtn} disabled={busy} onClick={() => unblock(a)}>
                  ×
                </button>
              </span>
            ))
          )}
        </div>

        <div style={box}>
          <h4>In your last playlist</h4>
          {state.recentTracks.length === 0 ? (
            <p style={small}>Nothing yet; this fills after the next update.</p>
          ) : (
            state.recentTracks.map((t) => (
              <div key={t.id} style={{ marginBottom: 4 }}>
                {t.name} <span style={small}>{t.album ? `· ${t.album}` : ''}</span>
                <div style={small}>
                  {t.artists.map((a) => (
                    <span key={a.id} style={{ marginRight: 10 }}>
                      {a.name}
                      {blockedIds.has(a.id) ? (
                        ' (blocked)'
                      ) : (
                        <button
                          style={linkBtn}
                          disabled={busy}
                          onClick={() => block(a)}
                        >
                          block
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>

        {state.recentlyBlocked.length > 0 ? (
          <div style={box}>
            <h4>Kept out of the last playlist</h4>
            {state.recentlyBlocked.map((t) => (
              <div key={t.id} style={small}>
                {t.name} — {t.artists.map((a) => a.name).join(', ')}:{' '}
                {t.reason}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
