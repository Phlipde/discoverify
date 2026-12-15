/* eslint-disable react/button-has-type */
/* eslint-disable camelcase */
/* eslint-disable react/destructuring-assignment */
import React, { Component } from 'react';
import { Link } from 'react-router-dom';
import CircularProgress from '@material-ui/core/CircularProgress';
import SpotifyHelper, { getRedirectUri } from '../helpers/SpotifyHelper';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import { images } from './images';

import './discoverDaily.scss';

class DiscoverDaily extends Component {
  constructor(props) {
    super(props);

    this.state = {
      user: null,
      spotifyUser: null,
      loading: true,
      imageIndexes: new Set(),
      submitting: false,
      now: null,
    };

    while (this.state.imageIndexes.size < 16) {
      const randomNum = Math.floor(Math.random() * images.length);
      if (!this.state.imageIndexes.has(randomNum)) {
        this.state.imageIndexes.add(randomNum);
      }
    }

    this.unsubscribeUser = this.unsubscribeUser.bind(this);
    this.sendToLogin = this.sendToLogin.bind(this);
  }

  // eslint-disable-next-line camelcase
  async UNSAFE_componentWillMount() {
    await this.getUserState();
    sessionStorage.setItem(
      'discoverDaily_user',
      this.state.user ? JSON.stringify(this.state.user) : null
    );
    sessionStorage.setItem(
      'discoverDaily_spotifyUser',
      this.state.user ? JSON.stringify(this.state.spotifyUser) : null
    );

    if (this.state.user) {
      this.updateTime();
    }
  }

  async getUserState() {
    const user = sessionStorage.getItem('discoverDaily_user');
    const spotifyUserFromStorage = sessionStorage.getItem(
      'discoverDaily_spotifyUser'
    );

    if (
      user &&
      user !== 'null' &&
      user !== 'undefined' &&
      spotifyUserFromStorage &&
      spotifyUserFromStorage !== 'null' &&
      spotifyUserFromStorage !== 'undefined'
    ) {
      const { now } = await DiscoverDailyHelper.getNow();
      this.setState({
        user: JSON.parse(user),
        spotifyUser: JSON.parse(spotifyUserFromStorage),
        isAdmin: sessionStorage.getItem('discoverDaily_isAdmin') === 'true',
        now,
        loading: false,
      });
      return;
    }

    const code = sessionStorage.getItem('discoverDaily_code');
    const refreshToken = localStorage.getItem('discoverDaily_refreshToken');

    if (refreshToken && refreshToken !== 'null') {
      try {
        const accessToken = await DiscoverDailyHelper.getAccessToken(
          refreshToken
        );

        if (accessToken) {
          const spotifyUser = await SpotifyHelper.getUserInfo(accessToken);
          sessionStorage.setItem(
            'discoverDaily_spotifyUser',
            JSON.stringify(spotifyUser)
          );
          this.setState({ spotifyUser });

          const getUser = await DiscoverDailyHelper.getUser(spotifyUser.id, accessToken);
          const usr = getUser.user;
          const { now } = getUser;
          sessionStorage.setItem('discoverDaily_isAdmin', String(!!getUser.isAdmin));
          if (usr) this.setState({ user: usr, now, isAdmin: !!getUser.isAdmin });
          

          this.setState({ loading: false });

          sessionStorage.setItem('discoverDaily_user', JSON.stringify(usr));
          return;
        }
      } catch (e) {
        // If refresh token expired or user was deleted from backend:
        if (e.deletedUser || e) {
          localStorage.removeItem('discoverDaily_refreshToken');
          sessionStorage.clear();
          this.sendToLogin(); // Redirects to /login -> auto-triggers Spotify OAuth
          return;
        }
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

      if (!access_token) this.sendToLogin();

      const spotifyUser = await SpotifyHelper.getUserInfo(access_token);
      sessionStorage.setItem(
        'discoverDaily_spotifyUser',
        JSON.stringify(spotifyUser)
      );
      const getUser = await DiscoverDailyHelper.getUser(spotifyUser.id, access_token);
      const usr = getUser.user;
      const { now } = getUser;
      sessionStorage.setItem('discoverDaily_isAdmin', String(!!getUser.isAdmin));
      this.setState({
        user: usr,
        now,
        isAdmin: !!getUser.isAdmin,
        spotifyUser,
        loading: false,
      });

      if (usr) {
        await DiscoverDailyHelper.signupUser(spotifyUser.id, refresh_token);
      }

      sessionStorage.setItem('discoverDaily_user', JSON.stringify(usr));
      return;
    }

    this.sendToLogin();
  }

  // eslint-disable-next-line class-methods-use-this
  sendToLogin() {
    window.location = `${window.location.origin}/login`;
  }

  // eslint-disable-next-line class-methods-use-this
  sendToSetup() {
    window.location = `${window.location.origin}/setup`;
  }

  updateTime() {
    let timeRange = 'second';

    const now = new Date(this.state.now);
    const lastUpdated = new Date(this.state.user.lastUpdated);

    let timeDif = (now.getTime() - lastUpdated.getTime()) / 1000;

    if (timeDif >= 60) {
      timeDif /= 60;
      timeRange = 'minute';
    }

    if (timeDif >= 60) {
      timeDif /= 60;
      timeRange = 'hour';
    }

    this.setState({ lastUpdated: Math.round(timeDif), timeRange });
  }

  async unsubscribeUser() {
    this.setState({ submitting: true });
    try {
      const { success } = await DiscoverDailyHelper.unsubscribeUser(
        this.state.user.userId,
        this.state.user.refreshToken
      );
      if (success) {
        this.setState({ user: null });
        sessionStorage.setItem('discoverDaily_user', null);
        sessionStorage.setItem('discoverDaily_spotifyUser', null);
      }
    } catch (e) {
      console.log(e);
      if (e.deletedUser) {
        window.location = `${window.location.origin}/login`;
        sessionStorage.clear();
      }
    }

    this.setState({ submitting: false });
  }

  coverWall(indexes) {
    return (
      <div className="discoverDailyRightColumn" aria-hidden="true">
        {[0, 4, 8, 12].map((x, index) => (
          <div key={x} className={`imageRow imageRow${index}`}>
            {[0, 1, 2, 3].map((c) => (
              <div key={c} className={`imageCol imageCol${c}`}>
                <img src={images[indexes[x + c]]} alt="" />
              </div>
            ))}
          </div>
        ))}
      </div>
    );
  }

  render() {
    const imageIndexes = [...this.state.imageIndexes];

    let content;
    if (this.state.loading) {
      content = (
        <div role="status" aria-label="Lädt">
          <CircularProgress className="loadingCircle" />
        </div>
      );
    } else if (this.state.user) {
      const n = this.state.lastUpdated;
      const unit = {
        second: ['Sekunde', 'Sekunden'],
        minute: ['Minute', 'Minuten'],
        hour: ['Stunde', 'Stunden'],
      }[this.state.timeRange || 'second'];
      const ago = n < 5 && this.state.timeRange === 'second'
        ? 'gerade eben'
        : `vor ${n} ${n === 1 ? unit[0] : unit[1]}`;
      content = (
        <>
          <div className="dd-status">
            <p className="dd-status-title">
              <span className="dd-dot" /> Deine Playlist ist aktiv
            </p>
            <p className="dd-muted">
              Zuletzt aktualisiert {ago}. Neue Songs gibt es alle 24 Stunden,
              die Playlist heißt in Spotify „Discover Daily“.
            </p>
          </div>
          <div className="dd-landing-actions">
            <Link className="spotify-button" to="/filters">Filter &amp; Playlist</Link>
            <Link className="dd-btn-ghost" to="/options">Regler</Link>
            <Link className="dd-btn-ghost" to="/preview">Vorschau</Link>
            <Link className="dd-btn-ghost" to="/stats">Statistik</Link>
            <Link className="dd-btn-ghost" to="/skipped">Übersprungen</Link>
            {this.state.isAdmin ? <Link className="dd-btn-ghost" to="/admin">Admin</Link> : null}
          </div>
          <div className="dd-landing-actions" style={{ marginTop: 24 }}>
            <button
              type="button"
              className="spotify-button spotify-red"
              onClick={() => {
                // eslint-disable-next-line no-alert
                if (window.confirm('Wirklich abmelden? Die Playlist wird dann nicht mehr aktualisiert.')) {
                  this.unsubscribeUser();
                }
              }}
              disabled={this.state.submitting}
            >
              {this.state.submitting ? 'Einen Moment…' : 'Abmelden'}
            </button>
          </div>
        </>
      );
    } else {
      content = (
        <>
          <p className="dd-landing-sub">
            Eine Playlist mit 30 neuen Songs, jeden Tag, aus deinem Hörverlauf
            zusammengestellt.
          </p>
          <div className="dd-landing-actions">
            <button
              type="button"
              className="spotify-button big"
              onClick={this.sendToSetup}
              disabled={this.state.submitting}
            >
              Tägliche Playlist einrichten
            </button>
          </div>
        </>
      );
    }

    return (
      <div className="dd-landing">
        <div className="dd-landing-text">
          <h1>
            Discover Weekly…
            <span>but daily.</span>
          </h1>
          {content}
        </div>
        {this.coverWall(imageIndexes)}
      </div>
    );
  }
}

export default DiscoverDaily;
