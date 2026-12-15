import React, { useEffect, useMemo } from 'react';
import SpotifyHelper, { getRedirectUri } from '../helpers/SpotifyHelper';
import { images } from './images';

import './discoverDaily.scss';

const DiscoverDailyLogin = () => {
  const sendLoginRedirect = () => {
    window.location = SpotifyHelper.getOAuthCodeUrl(getRedirectUri());
  };

  // Trigger Spotify login immediately on mount.
  useEffect(() => {
    sendLoginRedirect();
  }, []);

  const covers = useMemo(
    () => Array.from({ length: 16 }, () => images[Math.floor(Math.random() * images.length)]),
    []
  );

  return (
    <div className="dd-landing">
      <div className="dd-landing-text">
        <h1>
          Discover Weekly…
          <span>but daily.</span>
        </h1>
        <p className="dd-landing-sub" role="status">
          Du wirst zu Spotify weitergeleitet, um dein Konto zu verbinden.
        </p>
        <div className="dd-landing-actions">
          <button type="button" className="spotify-button big" onClick={sendLoginRedirect}>
            Mit Spotify anmelden
          </button>
        </div>
      </div>
      <div className="discoverDailyRightColumn" aria-hidden="true">
        {[0, 4, 8, 12].map((x, index) => (
          <div key={x} className={`imageRow imageRow${index}`}>
            {[0, 1, 2, 3].map((c) => (
              <div key={c} className={`imageCol imageCol${c}`}>
                <img src={covers[x + c]} alt="" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};

export default DiscoverDailyLogin;
