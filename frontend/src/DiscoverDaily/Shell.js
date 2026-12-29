/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { SkeletonPage } from '../components/ui';
import { SongCardProvider } from '../components/SongCard';

import './discoverDaily.scss';

const LINKS = [
  { to: '/', label: 'Home', exact: true },
  { to: '/settings', label: 'Settings' },
  { to: '/songs', label: 'Songs' },
  { to: '/stats', label: 'Stats' },
];

// Sections inside a page, shown as pills under the title.
export const SECTIONS = {
  settings: [
    { to: '/settings/playlists', label: 'Playlists' },
    { to: '/settings/sources', label: 'Sources' },
    { to: '/settings/filters', label: 'Filters' },
    { to: '/settings/learning', label: 'Learning & AI' },
    { to: '/settings/account', label: 'Account' },
  ],
  songs: [
    { to: '/songs/latest', label: 'Latest' },
    { to: '/songs/skipped', label: 'Skipped' },
  ],
};

const ICONS = {
  '/': 'M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  '/settings': 'M4 6h9m4 0h3M4 12h3m4 0h9M4 18h11m4 0h1M15 4v4m-8 2v4m10 2v4',
  '/songs': 'M9 18V6l10-2v12m-10 2a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zm10-2a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
  '/stats': 'M4 20V10h3v10zm6.5 0V4h3v16zM17 20v-7h3v7z',
  '/admin': 'M12 3 4 6v5c0 5 3.4 8.4 8 10 4.6-1.6 8-5 8-10V6z',
};
const STROKE = ['/settings', '/songs'];

function Icon({ name }) {
  return STROKE.includes(name) ? (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path d={ICONS[name]} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path d={ICONS[name]} fill="currentColor" />
    </svg>
  );
}

// Phone tab bar: the same four pages as the top navigation (plus Admin).
function TabBar({ links }) {
  return (
    <nav className="dd-tabbar" aria-label="Main navigation">
      {links.map((l) => (
        <NavLink key={l.to} to={l.to} exact={!!l.exact} className="dd-tab-item" activeClassName="active">
          <Icon name={l.to} />
          <span>{l.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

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
  title, lead, width = 960, loading, error, message, children, actions, section,
}) {
  // Preview is an admin tool (a whole update, many Spotify requests): it is not in the
  // navigation, only linked from the Admin page.
  const links = isAdminSession() ? [...LINKS, { to: '/admin', label: 'Admin' }] : LINKS;
  return (
    <SongCardProvider>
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
        {section ? (
          <div className="dd-tabs" role="navigation" aria-label={`${title} sections`}>
            {SECTIONS[section].map((l) => (
              <NavLink key={l.to} to={l.to} className="dd-tab" activeClassName="active">{l.label}</NavLink>
            ))}
          </div>
        ) : null}
        {error ? <div className="dd-notice err" role="alert">{error}</div> : null}
        {loading ? (
          <SkeletonPage />
        ) : children}
        <footer className="dd-footer">
          Song data and artwork from Spotify. Song titles open in Spotify.
        </footer>
      </main>
      <TabBar links={links} />
      <Toast message={message} />
    </div>
    </SongCardProvider>
  );
}
