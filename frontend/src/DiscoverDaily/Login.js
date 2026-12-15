import React, { useEffect } from 'react';
import SpotifyHelper, { getRedirectUri } from '../helpers/SpotifyHelper';
import { images } from './images';
import CoverStrips from '../components/CoverStrips';

import './discoverDaily.scss';

const DiscoverDailyLogin = () => {
  const sendLoginRedirect = () => {
    window.location = SpotifyHelper.getOAuthCodeUrl(getRedirectUri());
  };

  // Trigger Spotify login immediately on mount.
  useEffect(() => {
    sendLoginRedirect();
  }, []);

  return (
    <div className="dd-landing">
      <div className="dd-landing-text">
        <h1>
          Discover Weekly…
          <span>but daily.</span>
        </h1>
        <p className="dd-landing-sub" role="status">
          Taking you to Spotify to connect your account…
        </p>
        <div className="dd-landing-actions">
          <button type="button" className="dd-btn primary lg" onClick={sendLoginRedirect}>
            Log in with Spotify
          </button>
        </div>
      </div>
      <CoverStrips images={images} perColumn={8} />
    </div>
  );
};

export default DiscoverDailyLogin;
