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
    () => Array.from({ length: 12 }, () => images[Math.floor(Math.random() * images.length)]),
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
      <div className="dd-landing-mosaic" aria-hidden="true">
        {covers.map((src, i) => (
          // eslint-disable-next-line react/no-array-index-key
          <img key={i} src={src} alt="" loading="lazy" />
        ))}
      </div>
    </div>
  );
};

export default DiscoverDailyLogin;
