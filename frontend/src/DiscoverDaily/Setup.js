/* eslint-disable camelcase */
/* eslint-disable react/button-has-type */
/* eslint-disable react/destructuring-assignment */
/* eslint-disable react/prop-types */
import React, { useEffect, useState, useRef } from 'react';
import Row from 'react-bootstrap/Row';
import Col from 'react-bootstrap/Col';
import Slider from '@material-ui/core/Slider';
import CircularProgress from '@material-ui/core/CircularProgress';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import SpotifyHelper, { getRedirectUri } from '../helpers/SpotifyHelper';
import SliderInfo from '../components/SliderInfo';
import PlaylistPicker from '../components/PlaylistPicker';
import { RANGE_HINT } from '../helpers/sliderInfo';

const LAST_STEP = 6;

export default function DiscoverDailySetup() {
  const [curInput, setCurInput] = useState(0);
  const [acousticness, setAcousticness] = useState([10, 90]);
  const [danceability, setDanceability] = useState([10, 90]);
  const [energy, setEnergy] = useState([10, 100]);
  const [instrumentalness, setInstrumentalness] = useState([10, 90]);
  const [popularity, setPopularity] = useState([50, 100]);
  const [valence, setValence] = useState([10, 90]);
  const [options, setOptions] = useState({});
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
      .catch(() => {
        setPlaylists([]);
        setPlaylistError('Could not load your playlists. A new one will be created.');
      });
  }, [spotifyUser, refreshToken]);

  const optionRef = useRef(options);

  useEffect(() => {
    optionRef.current = {
      acousticness: [10, 90],
      danceability: [10, 90],
      energy: [10, 90],
      instrumentalness: [10, 90],
      popularity: [50, 100],
      valence: [10, 90],
    };

    setOptions(optionRef.current);
  }, []);

  const arrowClicked = (increment) => {
    const currentDiv = document.getElementById(`setupInput${curInput}`);
    const nextDiv = document.getElementById(
      `setupInput${curInput + increment}`
    );

    if (nextDiv) {
      currentDiv.style.left = `${100 * increment * -1}vw`;
      nextDiv.style.left = '0vw';

      if (curInput + increment === LAST_STEP) {
        document.getElementById('signupButton').style.left = '0vw';
      } else if (curInput === LAST_STEP && increment < 0) {
        document.getElementById('signupButton').style.left = '100vw';
      }

      setCurInput(curInput + increment);
    }
  };

  const SpotifySliderThumbComponent = (props) =>
    optionRef.current[props['aria-labelledby']] ? (
      // eslint-disable-next-line react/jsx-props-no-spreading
      <span {...props}>
        <span>
          {optionRef.current[props['aria-labelledby']][props['data-index']]}
        </span>
      </span>
    ) : null;

  const onSliderChange = (newValue, setter, range) => {
    if (Math.abs(newValue[0] - newValue[1]) >= 20) {
      setter(newValue);
      optionRef.current[range] = newValue;
      setOptions(optionRef.current);
    }
  };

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
      sessionStorage.setItem(
        'discoverDaily_spotifyUser',
        JSON.stringify(spotifyUsr)
      );

      setSpotifyUser(spotifyUsr);

      const usr = (await DiscoverDailyHelper.getUser(spotifyUsr.id, access_token)).user;
      if (usr && usr.userId) {
        sendToMain();
      }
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

  const signupUser = async () => {
    setSubmitting(true);

    document.getElementById('buttonLoadingCircle').style.display = '';

    if (
      !spotifyUser ||
      !spotifyUser.id ||
      !refreshToken ||
      !optionRef.current
    ) {
      window.location = `${window.location.origin}/login`;
      return;
    }

    await DiscoverDailyHelper.signupUser(
      spotifyUser.id,
      refreshToken,
      optionRef.current,
      playlistId
    );
    window.location = `${window.location.origin}/`;
  };

  return (
    <div className="DiscoverDailyMain">
      <Row style={{ width: '100%', height: '100vh', margin: '0' }}>
        <Col className="setupPageSideColumn">
          {curInput > 0 ? (
            <button
              className="setupPageArrowButton"
              disabled={submitting}
              onClick={() => {
                arrowClicked(-1);
              }}
            >
              <svg
                height="25"
                role="img"
                width="25"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <polygon
                  points="1.98 12 17.57 3 17.57 21 1.98 12"
                  fill="currentColor"
                />
              </svg>
            </button>
          ) : null}
        </Col>
        <Col className="setupMainColumn">
          <Row className="setupMainRow">
            <div id="setupHeader">
              <h1>Customize your Playlist</h1>
              <h3 style={{ paddingLeft: '3px', margin: '20px 0' }}>
                Choose what types of songs get put in your playlist!
              </h3>
              <h3 style={{ paddingLeft: '3px', margin: '20px 0' }}>
                You can always change these options later on.
              </h3>
              <p style={{ color: '#b3b3b3', paddingLeft: '3px' }}>
                {RANGE_HINT} Step {curInput + 1} of {LAST_STEP + 1}.
              </p>
            </div>
            <div
              id="setupInput0"
              className="setupAnimationDiv setupAnimationClass"
              style={{
                left: '0vw',
              }}
            >
              <h3 className="spotifySliderHeader">Acoustics</h3>
              <SliderInfo name="acousticness" part="what" />
              <Slider
                className="spotifySlider"
                ThumbComponent={SpotifySliderThumbComponent}
                value={acousticness}
                onChange={(e, v) =>
                  onSliderChange(v, setAcousticness, 'acousticness')
                }
                valueLabelDisplay="auto"
                aria-labelledby="acousticness"
              />
              <SliderInfo name="acousticness" part="ends" />
            </div>
            <div
              id="setupInput1"
              className="setupAnimationDiv setupAnimationClass"
              style={{
                left: '100vw',
              }}
            >
              <h3 className="spotifySliderHeader">Danceability</h3>
              <SliderInfo name="danceability" part="what" />
              <Slider
                className="spotifySlider"
                ThumbComponent={SpotifySliderThumbComponent}
                value={danceability}
                onChange={(e, v) =>
                  onSliderChange(v, setDanceability, 'danceability')
                }
                valueLabelDisplay="auto"
                aria-labelledby="danceability"
              />
              <SliderInfo name="danceability" part="ends" />
            </div>
            <div
              id="setupInput2"
              className="setupAnimationDiv setupAnimationClass"
              style={{
                left: '100vw',
              }}
            >
              <h3 className="spotifySliderHeader">Energy</h3>
              <SliderInfo name="energy" part="what" />
              <Slider
                className="spotifySlider"
                ThumbComponent={SpotifySliderThumbComponent}
                value={energy}
                onChange={(e, v) => onSliderChange(v, setEnergy, 'energy')}
                valueLabelDisplay="auto"
                aria-labelledby="energy"
              />
              <SliderInfo name="energy" part="ends" />
            </div>
            <div
              id="setupInput3"
              className="setupAnimationDiv setupAnimationClass"
              style={{
                left: '100vw',
              }}
            >
              <h3 className="spotifySliderHeader">Instrumentality</h3>
              <SliderInfo name="instrumentalness" part="what" />
              <Slider
                className="spotifySlider"
                ThumbComponent={SpotifySliderThumbComponent}
                value={instrumentalness}
                onChange={(e, v) =>
                  onSliderChange(v, setInstrumentalness, 'instrumentalness')
                }
                valueLabelDisplay="auto"
                aria-labelledby="instrumentalness"
              />
              <SliderInfo name="instrumentalness" part="ends" />
            </div>
            <div
              id="setupInput4"
              className="setupAnimationDiv setupAnimationClass"
              style={{
                left: '100vw',
              }}
            >
              <h3 className="spotifySliderHeader">Popularity</h3>
              <SliderInfo name="popularity" part="what" />
              <Slider
                className="spotifySlider"
                ThumbComponent={SpotifySliderThumbComponent}
                value={popularity}
                onChange={(e, v) =>
                  onSliderChange(v, setPopularity, 'popularity')
                }
                valueLabelDisplay="auto"
                aria-labelledby="popularity"
              />
              <SliderInfo name="popularity" part="ends" />
            </div>
            <div
              id="setupInput5"
              className="setupAnimationDiv setupAnimationClass"
              style={{
                left: '100vw',
              }}
            >
              <h3 className="spotifySliderHeader">Mood</h3>
              <SliderInfo name="valence" part="what" />
              <Slider
                className="spotifySlider"
                ThumbComponent={SpotifySliderThumbComponent}
                value={valence}
                onChange={(e, v) => onSliderChange(v, setValence, 'valence')}
                valueLabelDisplay="auto"
                aria-labelledby="valence"
              />
              <SliderInfo name="valence" part="ends" />
            </div>
            <div
              id="setupInput6"
              className="setupAnimationDiv setupAnimationClass"
              style={{
                left: '100vw',
              }}
            >
              <h3 className="spotifySliderHeader">Your playlist</h3>
              <div style={{ color: '#ddd', fontSize: 15, margin: '4px 0 12px', textAlign: 'left' }}>
                Pick one of your playlists to fill every day, or let the app
                create a new private &quot;Discover Daily&quot; playlist. The
                chosen playlist is completely replaced on every update.
              </div>
              {playlists === null ? (
                <CircularProgress />
              ) : (
                <PlaylistPicker
                  playlists={playlists}
                  value={playlistId}
                  onChange={setPlaylistId}
                  disabled={submitting}
                />
              )}
              {playlistError ? (
                <div style={{ color: '#e0a800', fontSize: 13, marginTop: 6 }}>{playlistError}</div>
              ) : null}
            </div>

            <button
              className="btn btn-primary spotify-button setupAnimationClass"
              onClick={signupUser}
              disabled={submitting}
              id="signupButton"
            >
              Get your daily playlist
            </button>
            <CircularProgress
              className="loadingCircle"
              id="buttonLoadingCircle"
              style={{
                marginLeft: '2%',
                width: '4%',
                top: '415px',
                left: '350px',
                display: 'none',
                position: 'absolute',
                height: '',
              }}
            />
          </Row>
        </Col>
        {curInput < LAST_STEP ? (
          <Col className="setupPageSideColumn">
            <button
              className="setupPageArrowButton"
              disabled={submitting}
              onClick={() => {
                arrowClicked(1);
              }}
            >
              <svg
                height="25"
                role="img"
                width="25"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <polygon
                  points="21.57 12 5.98 3 5.98 21 21.57 12"
                  fill="currentColor"
                />
              </svg>
            </button>
          </Col>
        ) : null}
      </Row>
    </div>
  );
}
