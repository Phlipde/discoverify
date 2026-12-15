/* eslint-disable react/button-has-type */
/* eslint-disable react/prop-types */
import React, { useEffect, useRef, useState } from 'react';

const NEW = '';

const styles = {
  wrap: { position: 'relative', width: '100%', textAlign: 'left' },
  button: {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    background: 'var(--dd-surface-2)',
    border: '1px solid var(--dd-border-strong)',
    borderRadius: 8,
    padding: 8,
    fontFamily: 'inherit',
    color: '#fff',
    cursor: 'pointer',
    textAlign: 'left',
    fontSize: 15,
    lineHeight: 1.3,
  },
  menu: {
    position: 'absolute',
    zIndex: 20,
    top: 'calc(100% + 4px)',
    left: 0,
    right: 0,
    maxHeight: 420,
    overflowY: 'auto',
    background: 'var(--dd-surface-2)',
    border: '1px solid var(--dd-border-strong)',
    borderRadius: 8,
    boxShadow: '0 12px 32px rgba(0,0,0,.6)',
  },
  item: {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    padding: '8px 10px',
    background: 'none',
    border: 'none',
    color: '#fff',
    textAlign: 'left',
    cursor: 'pointer',
    fontSize: 15,
    lineHeight: 1.3,
    fontFamily: 'inherit',
  },
  cover: {
    width: 56,
    height: 56,
    flex: '0 0 56px',
    borderRadius: 4,
    objectFit: 'contain',
    background: 'var(--dd-surface-3)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: 24,
    color: '#b3b3b3',
  },
  name: { fontWeight: 600, fontSize: 15, lineHeight: 1.3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  meta: { color: 'var(--dd-muted)', fontSize: 12 },
  desc: {
    color: 'var(--dd-muted)',
    fontSize: 12,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  badge: {
    display: 'inline-block',
    fontSize: 11,
    borderRadius: 10,
    padding: '0 6px',
    marginLeft: 6,
    background: 'var(--dd-surface-3)',
    color: '#ddd',
  },
};

function Cover({ playlist }) {
  if (playlist && (playlist.thumb || playlist.image)) {
    return <img alt="" src={playlist.thumb || playlist.image} style={styles.cover} />;
  }
  return <div style={styles.cover}>{playlist ? '♪' : '+'}</div>;
}

function Meta({ p }) {
  const parts = [];
  if (typeof p.trackCount === 'number') {
    parts.push(`${p.trackCount} ${p.trackCount === 1 ? 'song' : 'songs'}`);
  }
  parts.push(p.collaborative ? 'collaborative' : p.public ? 'public' : 'private');
  if (p.owner) parts.push(`by ${p.owner}`);
  return <div style={styles.meta}>{parts.join(' · ')}</div>;
}

function Row({ p, newLabel, usedBy }) {
  return (
    <>
      <Cover playlist={p} />
      <div style={{ minWidth: 0, flex: 1 }}>
        {p ? (
          <>
            <div style={styles.name}>
              {p.name}
              {usedBy ? <span style={styles.badge}>{usedBy}</span> : null}
            </div>
            <Meta p={p} />
            {p.description ? <div style={styles.desc}>{p.description}</div> : null}
          </>
        ) : (
          <>
            <div style={styles.name}>{newLabel}</div>
            <div style={styles.meta}>The app creates a new private playlist on the next update</div>
          </>
        )}
      </div>
    </>
  );
}

/**
 * Dropdown of the user's own playlists with cover, song count, owner,
 * visibility and description.
 * @param {object[]} playlists   from /playlists
 * @param {string|null} value    selected playlist id, null = create new
 * @param {object} usedBy        playlistId -> label for playlists taken elsewhere
 */
export default function PlaylistPicker({
  playlists,
  value,
  onChange,
  disabled,
  usedBy = {},
  newLabel = 'Create a new "Discover Daily" playlist',
  allowNew = true,
  emptyLabel = 'Choose a playlist',
  appends = false,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const selected = (playlists || []).find((p) => p.id === value) || null;
  const q = query.trim().toLowerCase();
  const shown = (playlists || []).filter(
    (p) => !q || p.name.toLowerCase().includes(q) || (p.description || '').toLowerCase().includes(q)
  );

  const pick = (id) => {
    setOpen(false);
    setQuery('');
    if (id !== (value || NEW)) onChange(id || null);
  };

  return (
    <div style={styles.wrap} ref={ref}>
      <button
        type="button"
        style={{ ...styles.button, opacity: disabled ? 0.6 : 1 }}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {selected || allowNew ? (
          <Row p={selected} newLabel={newLabel} />
        ) : (
          <div style={styles.name}>{emptyLabel}</div>
        )}
        <span style={{ marginLeft: 'auto', color: '#b3b3b3', fontSize: 12 }}>{open ? '▲' : '▼'}</span>
      </button>
      {open ? (
        <div style={styles.menu} role="listbox">
          {(playlists || []).length > 6 ? (
            <input
              // eslint-disable-next-line jsx-a11y/no-autofocus
              autoFocus
              value={query}
              placeholder="Search your playlists"
              onChange={(e) => setQuery(e.target.value)}
              style={{
                width: 'calc(100% - 16px)',
                margin: 8,
                padding: 6,
                background: 'var(--dd-bg)',
                color: '#fff',
                border: '1px solid var(--dd-border-strong)',
                borderRadius: 8,
                minHeight: 40,
              }}
            />
          ) : null}
          {allowNew ? (
          <button
            type="button"
            role="option"
            aria-selected={!value}
            style={{ ...styles.item, background: !value ? 'var(--dd-surface-3)' : 'none' }}
            onClick={() => pick(NEW)}
          >
            <Row p={null} newLabel={newLabel} />
          </button>
          ) : null}
          {shown.map((p) => {
            const taken = usedBy[p.id];
            return (
              <button
                type="button"
                role="option"
                key={p.id}
                aria-selected={p.id === value}
                disabled={!!taken}
                title={taken ? `Already used: ${taken}` : p.name}
                style={{
                  ...styles.item,
                  background: p.id === value ? 'var(--dd-surface-3)' : 'none',
                  opacity: taken ? 0.45 : 1,
                  cursor: taken ? 'not-allowed' : 'pointer',
                }}
                onClick={() => pick(p.id)}
              >
                <Row p={p} usedBy={taken} />
              </button>
            );
          })}
          {shown.length === 0 && q ? (
            <div style={{ ...styles.meta, padding: 10 }}>No playlist matches “{query}”.</div>
          ) : null}
        </div>
      ) : null}
      {allowNew && value && selected && selected.trackCount > 0 ? (
        <div style={{ color: appends ? 'var(--dd-muted)' : 'var(--dd-warn)', fontSize: 13, marginTop: 8 }}>
          {appends
            ? `New songs are added to “${selected.name}”; its ${selected.trackCount} songs stay.`
            : `Heads up: the ${selected.trackCount} songs in “${selected.name}” are replaced on every update.`}
        </div>
      ) : null}
    </div>
  );
}
