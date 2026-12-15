/* eslint-disable camelcase */
/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import SpotifyHelper, { getRedirectUri } from '../helpers/SpotifyHelper';
import PlaylistPicker from '../components/PlaylistPicker';
import { SLIDER_ORDER, RANGE_HINT } from '../helpers/sliderInfo';
import {
  Button, Card, Help, Notice, RangeField, SkeletonTracks,
} from '../components/ui';

import './discoverDaily.scss';

const DEFAULTS = {
  acousticness: [10, 90],
  danceability: [10, 90],
  energy: [10, 90],
  instrumentalness: [10, 90],
  popularity: [50, 100],
  valence: [10, 90],
};
const STEPS = ['Sound', 'Playlist'];

export default function DiscoverDailySetup() {
  const [step, setStep] = useState(0);
  const [options, setOptions] = useState(DEFAULTS);
  const [submitting, setSubmitting] = useState(false);
  const [refreshToken, setRefreshToken] = useState(null);
  const [spotifyUser, setSpotifyUser] = useState(null);
  const [playlists, setPlaylists] = useState(null);
  const [playlistId, setPlaylistId] = useState(null);
  const [playlistError, setPlaylistError] = useState('');

  useEffect(() => {
    if (!spotifyUser || !spotifyUser.id || !refreshToken || refreshToken === 'null') {
      return;
    }
    DiscoverDailyHelper.getOwnPlaylists(spotifyUser.id, refreshToken)
      .then((res) => setPlaylists(res.playlists))
      .catch((e) => {
        setPlaylists([]);
        setPlaylistError(`Could not load your playlists (${e.message}). A new one will be created.`);
      });
  }, [spotifyUser, refreshToken]);

  const sendToLogin = () => {
    window.location = `${window.location.origin}/login`;
  };

  const sendToMain = () => {
    window.location = window.location.origin;
  };

  const getUserState = async () => {
    const userFromSessionStorage = sessionStorage.getItem('discoverDaily_user');
    if (userFromSessionStorage && userFromSessionStorage !== 'null') {
      sendToMain();
      return;
    }

    const code = sessionStorage.getItem('discoverDaily_code');
    const refreshTkn = localStorage.getItem('discoverDaily_refreshToken');
    setRefreshToken(refreshTkn);

    if (refreshTkn && refreshTkn !== 'null') {
      const accessToken = await DiscoverDailyHelper.getAccessToken(refreshTkn);

      if (accessToken) {
        const spotifyUsr = await SpotifyHelper.getUserInfo(accessToken);
        if (!spotifyUsr.id) {
          setPlaylistError(`Login could not be verified: ${spotifyUsr.error}`);
          return;
        }
        sessionStorage.setItem(
          'discoverDaily_spotifyUser',
          JSON.stringify(spotifyUsr)
        );

        setSpotifyUser(spotifyUsr);

        const usr = (await DiscoverDailyHelper.getUser(spotifyUsr.id, accessToken)).user;
        if (usr && usr.userId) {
          sendToMain();
        }

        return;
      }
    }

    if (code && code !== 'null') {
      const {
        access_token,
        refresh_token,
      } = await DiscoverDailyHelper.getRefreshToken(
        code,
        getRedirectUri()
      );
      localStorage.setItem('discoverDaily_refreshToken', refresh_token || null);
      setRefreshToken(refresh_token);

      if (!access_token) sendToLogin();

      const spotifyUsr = await SpotifyHelper.getUserInfo(access_token);
      if (!spotifyUsr.id) {
        setPlaylistError(`Login could not be verified: ${spotifyUsr.error}`);
        return;
      }
      sessionStorage.setItem(
        'discoverDaily_spotifyUser',
        JSON.stringify(spotifyUsr)
      );

      setSpotifyUser(spotifyUsr);

      const usr = (await DiscoverDailyHelper.getUser(spotifyUsr.id, access_token)).user;
      if (usr && usr.userId) {
        sendToMain();
      }
      return;
    }

    sendToLogin();
  };

  useEffect(() => {
    async function init() {
      await getUserState();
    }

    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    getUserState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const signupUser = async () => {
    if (!spotifyUser || !spotifyUser.id || !refreshToken) {
      window.location = `${window.location.origin}/login`;
      return;
    }
    setSubmitting(true);
    await DiscoverDailyHelper.signupUser(spotifyUser.id, refreshToken, options, playlistId);
    window.location = `${window.location.origin}/`;
  };

  return (
    <div className="dd-shell">
      <main className="dd-container dd-setup" style={{ maxWidth: 820 }}>
        <div className="dd-steps" aria-hidden="true">
          {STEPS.map((s, i) => (
            <span key={s} className={`dd-step${i <= step ? ' done' : ''}`} />
          ))}
        </div>
        <header className="dd-pagehead">
          <div>
            <p className="dd-muted">Step {step + 1} of {STEPS.length}</p>
            <h1 className="dd-title">{step === 0 ? 'How should it sound?' : 'Where should the songs go?'}</h1>
            <p className="dd-lead">
              {step === 0
                ? `Set the range for each slider. ${RANGE_HINT} You can change all of this later.`
                : 'Pick one of your playlists to fill every day, or let the app create a new private “Discover Daily” playlist.'}
            </p>
          </div>
        </header>

        {step === 0 ? (
          <Card>
            <div className="dd-grid-2">
              {SLIDER_ORDER.map((key) => (
                <RangeField
                  key={key}
                  name={key}
                  value={options[key]}
                  minGap={20}
                  onChange={(v) => setOptions({ ...options, [key]: v })}
                />
              ))}
            </div>
          </Card>
        ) : (
          <Card>
            <Help>The chosen playlist is completely replaced on every update.</Help>
            {playlists === null ? (
              <SkeletonTracks rows={4} />
            ) : (
              <PlaylistPicker
                playlists={playlists}
                value={playlistId}
                onChange={setPlaylistId}
                disabled={submitting}
              />
            )}
            {playlistError ? <Notice kind="warn">{playlistError}</Notice> : null}
          </Card>
        )}

        <div className="dd-savebar" data-dirty="true">
          {step > 0 ? (
            <Button variant="ghost" disabled={submitting} onClick={() => setStep(step - 1)}>Back</Button>
          ) : <span />}
          {step < STEPS.length - 1 ? (
            <Button variant="primary" onClick={() => setStep(step + 1)}>Next</Button>
          ) : (
            <Button variant="primary" disabled={submitting} onClick={signupUser}>
              {submitting ? 'Setting up…' : 'Get your daily playlist'}
            </Button>
          )}
        </div>
      </main>
    </div>
  );
}
