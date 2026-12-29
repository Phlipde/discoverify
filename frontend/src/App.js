import React, { useEffect } from 'react';
import {
  Route, Redirect, Switch, BrowserRouter,
} from 'react-router-dom';
import ReactGa from 'react-ga';
import DiscoverDaily from './DiscoverDaily/Main';
import DiscoverDailyRedirect from './DiscoverDaily/Redirect';
import DiscoverDailyLogin from './DiscoverDaily/Login';
import DiscoverDailySetup from './DiscoverDaily/Setup';
import DiscoverDailyStats from './DiscoverDaily/Stats';
import DiscoverDailyAdmin from './DiscoverDaily/Admin';
import DiscoverDailyPreview from './DiscoverDaily/Preview';
import Songs from './DiscoverDaily/Songs';
import SettingsPlaylists from './DiscoverDaily/settings/SettingsPlaylists';
import SettingsSources from './DiscoverDaily/settings/SettingsSources';
import SettingsFilters from './DiscoverDaily/settings/SettingsFilters';
import SettingsLearning from './DiscoverDaily/settings/SettingsLearning';
import SettingsAccount from './DiscoverDaily/settings/SettingsAccount';
import './index.css';

// The old Filters page had its sections behind #tabs; bookmarks still land somewhere sensible.
const OLD_FILTER_TABS = {
  playlist: '/settings/playlists',
  filters: '/settings/filters',
  features: '/settings/sources',
  songs: '/songs/latest',
  mail: '/settings/account',
};
function LegacyFilters({ location }) {
  return <Redirect to={OLD_FILTER_TABS[(location.hash || '').slice(1)] || '/settings/playlists'} />;
}

function App() {
  document.title = 'Discoverify';

  useEffect(() => {
    if (
      process.env.NODE_ENV === 'production' &&
      process.env.REACT_APP_GOOGLE_ANALYTICS_ID
    ) {
      ReactGa.initialize(process.env.REACT_APP_GOOGLE_ANALYTICS_ID);
      ReactGa.pageview(window.location.pathname + window.location.search);
    }
  }, []);

  return (
    <BrowserRouter>
      <Switch>
        <Route exact path="/setup" component={DiscoverDailySetup} />
        <Route exact path="/settings" render={() => <Redirect to="/settings/playlists" />} />
        <Route exact path="/settings/playlists" component={SettingsPlaylists} />
        <Route exact path="/settings/sources" component={SettingsSources} />
        <Route exact path="/settings/filters" component={SettingsFilters} />
        <Route exact path="/settings/learning" component={SettingsLearning} />
        <Route exact path="/settings/account" component={SettingsAccount} />
        <Route exact path="/songs" render={() => <Redirect to="/songs/latest" />} />
        <Route exact path="/songs/:tab" component={Songs} />
        <Route exact path="/stats" component={DiscoverDailyStats} />
        <Route exact path="/admin" component={DiscoverDailyAdmin} />
        <Route exact path="/preview" component={DiscoverDailyPreview} />
        <Route exact path="/filters" component={LegacyFilters} />
        <Route exact path="/options" render={() => <Redirect to="/settings/sources" />} />
        <Route exact path="/moods" render={() => <Redirect to="/settings/playlists" />} />
        <Route exact path="/skipped" render={() => <Redirect to="/songs/skipped" />} />
        <Route exact path="/data" render={() => <Redirect to="/settings/account" />} />
        <Route exact path="/redirect" component={DiscoverDailyRedirect} />
        <Route exact path="/login" component={DiscoverDailyLogin} />
        <Route exact path="/" component={DiscoverDaily} />
      </Switch>
    </BrowserRouter>
  );
}

export default App;
