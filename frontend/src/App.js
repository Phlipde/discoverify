import React, { useEffect } from 'react';
import { Route, BrowserRouter } from 'react-router-dom';
import ReactGa from 'react-ga';
import DiscoverDaily from './DiscoverDaily/Main';
import DiscoverDailyRedirect from './DiscoverDaily/Redirect';
import DiscoverDailyLogin from './DiscoverDaily/Login';
import DiscoverDailyPlaylistOptions from './DiscoverDaily/PlaylistOptions';
import DiscoverDailySetup from './DiscoverDaily/Setup';
import DiscoverDailyFilters from './DiscoverDaily/Filters';
import DiscoverDailyStats from './DiscoverDaily/Stats';
import DiscoverDailyAdmin from './DiscoverDaily/Admin';
import DiscoverDailyPreview from './DiscoverDaily/Preview';
import DiscoverDailySkipped from './DiscoverDaily/Skipped';
import DiscoverDailyData from './DiscoverDaily/Data';
import DiscoverDailyMoods from './DiscoverDaily/Moods';
import './index.css';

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
      <Route exact path="/setup" component={DiscoverDailySetup} />
      <Route exact path="/options" component={DiscoverDailyPlaylistOptions} />
      <Route exact path="/filters" component={DiscoverDailyFilters} />
      <Route exact path="/stats" component={DiscoverDailyStats} />
      <Route exact path="/admin" component={DiscoverDailyAdmin} />
      <Route exact path="/preview" component={DiscoverDailyPreview} />
      <Route exact path="/moods" component={DiscoverDailyMoods} />
      <Route exact path="/skipped" component={DiscoverDailySkipped} />
      <Route exact path="/data" component={DiscoverDailyData} />
      <Route exact path="/redirect" component={DiscoverDailyRedirect} />
      <Route exact path="/login" component={DiscoverDailyLogin} />
      <Route exact path="/" component={DiscoverDaily} />
    </BrowserRouter>
  );
}

export default App;
