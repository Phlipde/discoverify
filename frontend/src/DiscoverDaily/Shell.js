/* eslint-disable react/prop-types */
import React, { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { SkeletonPage } from '../components/ui';
import { SongCardProvider } from '../components/SongCard';

import './discoverDaily.scss';

const LINKS = [
  { to: '/', label: 'Home', exact: true },
  { to: '/filters', label: 'Filters & Playlist' },
  { to: '/preview', label: 'Preview' },
  { to: '/options', label: 'Sound' },
  { to: '/stats', label: 'Stats' },
  { to: '/moods', label: 'Moods' },
  { to: '/skipped', label: 'Skipped' },
];

// Phone tab bar: the four most used pages, the rest behind "More".
const TABS = ['/', '/preview', '/filters', '/stats'];
const SHORT = { '/filters': 'Filters' };

const ICONS = {
  '/': 'M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  '/preview': 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zm10 3.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  '/filters': 'M3 5h18l-7 8.5V20l-4-2v-4.5z',
  '/stats': 'M4 20V10h3v10zm6.5 0V4h3v16zM17 20v-7h3v7z',
  more: 'M5 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm7 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm7 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z',
};

function Icon({ name }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path d={ICONS[name]} fill="currentColor" />
    </svg>
  );
}

function TabBar({ links }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const tabs = links.filter((l) => TABS.includes(l.to));
  const more = links.filter((l) => !TABS.includes(l.to));
  const moreActive = more.some((l) => pathname.startsWith(l.to));
  useEffect(() => setOpen(false), [pathname]);
  return (
    <>
      {open ? (
        <div className="dd-sheet-backdrop" onClick={() => setOpen(false)} role="presentation">
          <div className="dd-sheet" id="dd-more" role="menu" onClick={(e) => e.stopPropagation()}>
            {more.map((l) => (
              <NavLink key={l.to} to={l.to} className="dd-sheet-link" activeClassName="active" role="menuitem">
                {l.label}
              </NavLink>
            ))}
          </div>
        </div>
      ) : null}
      <nav className="dd-tabbar" aria-label="Main navigation">
        {tabs.map((l) => (
          <NavLink key={l.to} to={l.to} exact={!!l.exact} className="dd-tab-item" activeClassName="active">
            <Icon name={l.to} />
            <span>{SHORT[l.to] || l.label}</span>
          </NavLink>
        ))}
        <button
          type="button"
          className={`dd-tab-item${moreActive || open ? ' active' : ''}`}
          aria-expanded={open}
          aria-controls="dd-more"
          onClick={() => setOpen(!open)}
        >
          <Icon name="more" />
          <span>More</span>
        </button>
      </nav>
    </>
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
  title, lead, width = 960, loading, error, message, children, actions,
}) {
  // Preview is an admin tool: it runs a whole update and costs many Spotify requests.
  const links = isAdminSession()
    ? [...LINKS, { to: '/admin', label: 'Admin' }]
    : LINKS.filter((l) => l.to !== '/preview');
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
