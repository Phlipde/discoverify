/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import CircularProgress from '@material-ui/core/CircularProgress';

import './discoverDaily.scss';

const LINKS = [
  { to: '/', label: 'Home', exact: true },
  { to: '/filters', label: 'Filters & Playlist' },
  { to: '/preview', label: 'Preview' },
  { to: '/options', label: 'Sound' },
  { to: '/stats', label: 'Stats' },
  { to: '/skipped', label: 'Skipped' },
];

export function isAdminSession() {
  return sessionStorage.getItem('discoverDaily_isAdmin') === 'true';
}

// Success messages float at the bottom for a few seconds so they are seen
// wherever the user is on a long page.
function Toast({ message }) {
  const [shown, setShown] = useState(message);
  useEffect(() => {
    setShown(message);
    if (!message) return undefined;
    const t = setTimeout(() => setShown(''), 4500);
    return () => clearTimeout(t);
  }, [message]);
  if (!shown) return null;
  return (
    <div className="dd-notice ok dd-toast" role="status">
      {shown}
    </div>
  );
}

// Common frame for all inner pages: top navigation, page title, content.
export default function Shell({
  title, lead, width = 960, loading, error, message, children, actions,
}) {
  const links = isAdminSession() ? [...LINKS, { to: '/admin', label: 'Admin' }] : LINKS;
  return (
    <div className="dd-shell">
      <nav className="dd-nav" aria-label="Main navigation">
        <div className="dd-nav-inner">
          <NavLink to="/" exact className="dd-nav-brand">
            Discover<span>ify</span>
          </NavLink>
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} exact={!!l.exact} className="dd-nav-link" activeClassName="active">
              {l.label}
            </NavLink>
          ))}
        </div>
      </nav>
      <main className="dd-container" style={{ maxWidth: width }}>
        <header className="dd-pagehead" style={actions ? { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' } : null}>
          <div>
            <h1 className="dd-title">{title}</h1>
            {lead ? <p className="dd-lead">{lead}</p> : null}
          </div>
          {actions || null}
        </header>
        {error ? <div className="dd-notice err" role="alert">{error}</div> : null}
        {loading ? (
          <div className="dd-center" role="status" aria-label="Loading">
            <CircularProgress className="loadingCircle" />
          </div>
        ) : children}
        <footer className="dd-footer">
          Song data and artwork from Spotify. Song titles open in Spotify.
        </footer>
      </main>
      <Toast message={message} />
    </div>
  );
}
