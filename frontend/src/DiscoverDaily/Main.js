/* eslint-disable react/button-has-type */
/* eslint-disable camelcase */
/* eslint-disable react/destructuring-assignment */
import React, { Component } from 'react';
import { Link } from 'react-router-dom';
import SpotifyHelper, { getRedirectUri } from '../helpers/SpotifyHelper';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import { images } from './images';
import CoverStrips from '../components/CoverStrips';
import { SkeletonLine } from '../components/ui';

import './discoverDaily.scss';

class DiscoverDaily extends Component {
  constructor(props) {
    super(props);

    this.state = {
      user: null,
      spotifyUser: null,
      loading: true,
      submitting: false,
      now: null,
    };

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

  // Whatever path signed the user in, load the extras once a user is known.
  componentDidUpdate(prevProps, prevState) {
    if (!prevState.user && this.state.user && this.state.user.userId) {
      this.loadOwnCovers(this.state.user);
      this.loadPlaylist(this.state.user);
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
          if (!spotifyUser.id) {
            this.setState({ authError: spotifyUser.error || 'Spotify did not return your profile', loading: false });
            return;
          }
          sessionStorage.setItem(
            'discoverDaily_spotifyUser',
            JSON.stringify(spotifyUser)
          );
          this.setState({ spotifyUser });

          const getUser = await DiscoverDailyHelper.getUser(spotifyUser.id, accessToken);
          if (getUser.reason) {
            this.setState({ authError: getUser.reason, loading: false });
            return;
          }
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
      if (!spotifyUser.id) {
        this.setState({ authError: spotifyUser.error || 'Spotify did not return your profile', loading: false });
        return;
      }
      sessionStorage.setItem(
        'discoverDaily_spotifyUser',
        JSON.stringify(spotifyUser)
      );
      const getUser = await DiscoverDailyHelper.getUser(spotifyUser.id, access_token);
      if (getUser.reason) {
        this.setState({ authError: getUser.reason, loading: false });
        return;
      }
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


  // Once signed in, the strips show covers from the user's own recent
  // playlists. Runs in the background; the generic covers stay until then.
  async loadOwnCovers(usr) {
    try {
      const res = await DiscoverDailyHelper.getFilters(usr.userId, usr.refreshToken);
      const lists = [res.recentTracks || []].concat((res.extraPlaylists || []).map((e) => e.recentTracks || []));
      const own = Array.from(new Set(lists.flat().map((t) => t && t.image).filter(Boolean)));
      if (own.length >= 12) this.setState({ ownCovers: own });
    } catch (e) {
      // keep the generic covers
    }
  }

  // The status card names the real target playlist, and only once Spotify
  // has confirmed it exists.
  async loadPlaylist(usr) {
    try {
      const res = await DiscoverDailyHelper.getOwnPlaylists(usr.userId, usr.refreshToken);
      const pl = (res.playlists || []).find((p) => p.id === res.playlistId);
      // At most once per browser session: a full update is hundreds of Spotify
      // calls, and a reload loop must not repeat it.
      const auto = !pl && !this.autoCreated && !sessionStorage.getItem('discoverDaily_autoCreated');
      this.setState({ playlist: { id: res.playlistId, found: !!pl, ...(pl || {}) }, creating: auto || this.state.creating });
      // No playlist, or it was deleted: create it right away (once per visit).
      if (auto) {
        this.autoCreated = true;
        sessionStorage.setItem('discoverDaily_autoCreated', '1');
        this.createPlaylistNow();
      }
    } catch (e) {
      this.setState({ playlist: { error: true } });
    }
  }

  async createPlaylistNow() {
    const usr = this.state.user;
    this.setState({ creating: true, createError: '' });
    try {
      await DiscoverDailyHelper.updateNow(usr.userId, usr.refreshToken);
      await this.loadPlaylist(usr);
    } catch (e) {
      this.setState({ createError: e.message });
    }
    this.setState({ creating: false });
  }

  statusCard(ago) {
    const pl = this.state.playlist;
    if (!pl) {
      return (
        <div role="status" aria-label="Loading playlist" className="dd-status">
          <SkeletonLine width="55%" height={18} />
          <SkeletonLine width="90%" />
          <SkeletonLine width="60%" />
        </div>
      );
    }
    if (pl.error) {
      return (
        <div className="dd-status">
          <p className="dd-status-title">Playlist status unavailable</p>
          <p className="dd-muted">Spotify did not answer. Last update {ago}.</p>
        </div>
      );
    }
    if (!pl.found && this.state.creating) {
      return (
        <div role="status" className="dd-status">
          <p className="dd-status-title">
            <span className="dd-pulse" /> Creating your playlist…
          </p>
          <p className="dd-muted">
            {pl.id ? 'The old playlist is gone, so a new one is made and filled.' : 'It is made and filled with today’s songs.'}
            {' '}This takes up to a minute.
          </p>
          <SkeletonLine width="70%" />
        </div>
      );
    }
    if (!pl.found) {
      return (
        <div className="dd-status">
          <p className="dd-status-title">Could not create your playlist</p>
          <p className="dd-muted">Try again, or pick one of your playlists instead.</p>
          <div className="dd-landing-actions" style={{ marginTop: 12 }}>
            <button type="button" className="dd-btn primary sm" disabled={this.state.creating} onClick={() => this.createPlaylistNow()}>
              {this.state.creating ? 'Creating…' : 'Try again'}
            </button>
            <Link className="dd-btn secondary sm" to="/filters">Pick a playlist</Link>
          </div>
          {this.state.createError ? <p className="dd-error-text">{this.state.createError}</p> : null}
        </div>
      );
    }
    const cover = pl.thumb || pl.image;
    return (
      <div className="dd-status dd-status-pl">
        {cover ? <img className="dd-cover lg" src={cover} alt="" width="72" height="72" /> : null}
        <div>
          <p className="dd-status-title">
            <span className="dd-dot" /> Your playlist is active
          </p>
          <p className="dd-muted">
            <a href={`https://open.spotify.com/playlist/${pl.id}`} target="_blank" rel="noopener noreferrer">
              {pl.name}
            </a>
            {pl.trackCount ? ` · ${pl.trackCount} songs` : ''}
            {` · updated ${ago}`}
          </p>
        </div>
      </div>
    );
  }

  render() {

    let content;
    if (this.state.loading) {
      content = (
        <div role="status" aria-label="Loading" className="dd-status">
          <SkeletonLine width="45%" height={16} />
          <SkeletonLine width="90%" />
          <SkeletonLine width="70%" />
        </div>
      );
    } else if (this.state.authError) {
      content = (
        <div className="dd-status" role="alert">
          <p className="dd-status-title">Login could not be verified</p>
          <p className="dd-muted">{this.state.authError}</p>
          <p className="dd-muted">Your account was not checked, so nothing was changed.</p>
          <div className="dd-landing-actions" style={{ marginTop: 12 }}>
            <button type="button" className="dd-btn primary sm" onClick={() => window.location.reload()}>
              Try again
            </button>
          </div>
        </div>
      );
    } else if (this.state.user) {
      const n = this.state.lastUpdated;
      const unit = {
        second: ['second', 'seconds'],
        minute: ['minute', 'minutes'],
        hour: ['hour', 'hours'],
      }[this.state.timeRange || 'second'];
      const ago = n < 5 && this.state.timeRange === 'second'
        ? 'just now'
        : `${n} ${n === 1 ? unit[0] : unit[1]} ago`;
      content = (
        <>
          {this.statusCard(ago)}
          <div className="dd-landing-actions">
            {this.state.isAdmin ? (
              <Link className="dd-btn primary" to="/preview">Preview today&apos;s songs</Link>
            ) : null}
            <Link className={`dd-btn ${this.state.isAdmin ? 'secondary' : 'primary'}`} to="/filters">Settings</Link>
          </div>
          <nav className="dd-linkrow" aria-label="More pages">
            <Link to="/options">Sound</Link><Link to="/moods">Moods</Link>
            <Link to="/stats">Stats</Link>
            <Link to="/skipped">Skipped</Link>
            {this.state.isAdmin ? <Link to="/admin">Admin</Link> : null}
            <button
              type="button"
              className="dd-linkrow-danger"
              onClick={() => {
                // eslint-disable-next-line no-alert
                if (window.confirm('Stop the daily playlist? It will no longer be updated.')) {
                  this.unsubscribeUser();
                }
              }}
              disabled={this.state.submitting}
            >
              {this.state.submitting ? 'One moment…' : 'Unsubscribe'}
            </button>
          </nav>
        </>
      );
    } else {
      content = (
        <>
          <p className="dd-landing-sub">
            A playlist of 30 new songs every day, picked from your listening
            history.
          </p>
          <div className="dd-landing-actions">
            <button
              type="button"
              className="dd-btn primary lg"
              onClick={this.sendToSetup}
              disabled={this.state.submitting}
            >
              Get your daily playlist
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
        <CoverStrips images={this.state.ownCovers || images} perColumn={8} />
      </div>
    );
  }
}

export default DiscoverDaily;
