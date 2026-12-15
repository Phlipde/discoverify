/* eslint-disable react/prop-types */
import React from 'react';
import { NavLink } from 'react-router-dom';
import CircularProgress from '@material-ui/core/CircularProgress';

import './discoverDaily.scss';

const LINKS = [
  { to: '/', label: 'Start', exact: true },
  { to: '/filters', label: 'Filter & Playlist' },
  { to: '/options', label: 'Regler' },
  { to: '/preview', label: 'Vorschau' },
  { to: '/stats', label: 'Statistik' },
  { to: '/skipped', label: 'Übersprungen' },
];

export function isAdminSession() {
  return sessionStorage.getItem('discoverDaily_isAdmin') === 'true';
}

// Common frame for all inner pages: top navigation + centred content column.
export default function Shell({
  title, lead, width = 900, loading, error, message, children,
}) {
  const links = isAdminSession() ? [...LINKS, { to: '/admin', label: 'Admin' }] : LINKS;
  return (
    <div className="dd-shell">
      <nav className="dd-nav" aria-label="Hauptnavigation">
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
        <h1 className="dd-title">{title}</h1>
        {lead ? <p className="dd-lead">{lead}</p> : <div style={{ height: 16 }} />}
        {message ? <div className="dd-notice ok" role="status">{message}</div> : null}
        {error ? <div className="dd-notice err" role="alert">{error}</div> : null}
        {loading ? (
          <div className="dd-center"><CircularProgress className="loadingCircle" /></div>
        ) : children}
      </main>
    </div>
  );
}
