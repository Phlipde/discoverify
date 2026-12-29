/* eslint-disable react/prop-types */
/* eslint-disable react/button-has-type */
// Building blocks of the Discoverify design system (styles in
// DiscoverDaily/ui.scss). Pages compose these instead of inline styles.
import React, { useContext, useState } from 'react';
import Slider from '@material-ui/core/Slider';
import SLIDER_INFO from '../helpers/sliderInfo';
import SongCardContext from './songCardContext';

export const fmtDate = (v) =>
  v
    ? new Date(v).toLocaleString('en-GB', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    })
    : 'never';

export const fmtDay = (v) =>
  new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'numeric' });

export const artistNames = (t) => (t.artists || []).map((a) => a.name).join(', ');

export function Card({ title, actions, children, footer, tight, id }) {
  return (
    <section className={`dd-card${tight ? ' tight' : ''}`} id={id}>
      {title || actions ? (
        <div className="dd-card-head">
          {title ? <h2 className="dd-card-title">{title}</h2> : <span />}
          {actions || null}
        </div>
      ) : null}
      {children}
      {footer ? <div className="dd-card-foot">{footer}</div> : null}
    </section>
  );
}

// One on/off control for the whole app: a labelled switch.
export function Switch({ checked, onChange, disabled, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!!checked}
      aria-label={label}
      disabled={disabled}
      className="dd-switch"
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

// The one pattern for a setting: title, one sentence, optional switch on the
// right, the controls collapsed under "Options" (switch cards: only when on).
// Cards without a switch show their controls right away (open).
export function Feature({
  title, desc, on, onToggle, disabled, status, actions, children, open, footer, id,
}) {
  const hasSwitch = typeof onToggle === 'function';
  const active = !hasSwitch || !!on;
  const [isOpen, setIsOpen] = useState(!!open);
  return (
    <section className="dd-card dd-feature" id={id}>
      <div className="dd-feature-head">
        <div className="dd-feature-text">
          <h2 className="dd-card-title">{title}</h2>
          {desc ? <p className="dd-feature-desc">{desc}</p> : null}
          {status && active ? <p className="dd-feature-status">{status}</p> : null}
        </div>
        {hasSwitch ? <Switch checked={on} disabled={disabled} label={title} onChange={onToggle} /> : actions || null}
      </div>
      {children && active ? (
        hasSwitch || open === false ? (
          <details className="dd-details" open={isOpen} onToggle={(e) => setIsOpen(e.currentTarget.open)}>
            <summary>Options</summary>
            {children}
          </details>
        ) : (
          <div className="dd-feature-body">{children}</div>
        )
      ) : null}
      {footer && active ? <div className="dd-card-foot">{footer}</div> : null}
    </section>
  );
}

export function Help({ children }) {
  return <p className="dd-help">{children}</p>;
}

export function Button({
  variant = 'secondary', size, block, className = '', children, ...rest
}) {
  const cls = ['dd-btn', variant, size, block ? 'block' : '', className].filter(Boolean).join(' ');
  return (
    <button type="button" className={cls} {...rest}>
      {children}
    </button>
  );
}

export function LinkButton({ variant = 'secondary', size, href, children, ...rest }) {
  return (
    <a className={['dd-btn', variant, size].filter(Boolean).join(' ')} href={href} {...rest}>
      {children}
    </a>
  );
}

export function Check({
  checked, onChange, title, desc, disabled, type = 'checkbox', name,
}) {
  return (
    <label className={`dd-check${disabled ? ' disabled' : ''}`}>
      <input
        type={type}
        name={name}
        checked={!!checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="dd-check-title">{title}</span>
      {desc ? <span className="dd-check-desc">{desc}</span> : null}
    </label>
  );
}

export function Field({ label, hint, children }) {
  return (
    // eslint-disable-next-line jsx-a11y/label-has-associated-control
    <label className="dd-field">
      <span className="dd-field-label">{label}</span>
      {children}
      {hint ? <span className="dd-field-hint">{hint}</span> : null}
    </label>
  );
}

export function Chip({ children, onRemove, removeLabel = 'Remove', disabled }) {
  return (
    <span className="dd-chip">
      {children}
      {onRemove ? (
        <button disabled={disabled} aria-label={`${removeLabel}: ${children}`} onClick={onRemove}>
          ×
        </button>
      ) : null}
    </span>
  );
}

export function Tag({ color, children, title }) {
  return (
    <span className={`dd-tag${color ? ` ${color}` : ''}`} title={title}>
      {children}
    </span>
  );
}

export function Notice({ kind = 'ok', children }) {
  return (
    <div className={`dd-notice ${kind}`} role={kind === 'err' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

export function Empty({ children }) {
  return <div className="dd-empty">{children}</div>;
}

export function Tabs({ tabs, value, onChange, label }) {
  return (
    <div className="dd-tabs" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          className="dd-tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
        >
          {t.label}
          {t.count ? <span className="dd-tab-count">{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

// Album artwork per Spotify's rules: square, never cropped, 4px or 8px corners.
export function Cover({ src, size = 48, large, alt = '' }) {
  const style = { width: size, height: size };
  if (!src) {
    return (
      <span className={`dd-cover dd-cover-blank${large ? ' lg' : ''}`} style={style} aria-hidden="true">
        ♪
      </span>
    );
  }
  return <img className={`dd-cover${large ? ' lg' : ''}`} src={src} alt={alt} style={style} loading="lazy" />;
}

export const spotifyTrackUrl = (id) => `https://open.spotify.com/track/${id}`;

// One song: cover, title (links to Spotify), artists, tags, actions, and an
// optional "why" list that opens on demand.
export function TrackItem({
  t, tags, actions, sub, why, mark, cover = true, onCoverClick,
}) {
  const [open, setOpen] = useState(false);
  // opt-in: a prop, or the song card switched on in Shell's SongCardProvider
  const card = useContext(SongCardContext);
  const showCard = t.id ? onCoverClick || (card && (() => card.open(t))) : null;
  return (
    <li className={`dd-track${mark ? ` ${mark}` : ''}${cover ? '' : ' nocover'}`}>
      {cover && showCard ? (
        <button type="button" className="dd-cover-btn" onClick={showCard} aria-label={`Details for ${t.name || 'song'}`} title="Song details">
          <Cover src={t.image} />
        </button>
      ) : null}
      {cover && !showCard ? <Cover src={t.image} /> : null}
      <div className="dd-track-main">
        <div className="dd-track-title">
          {t.id ? (
            <a href={spotifyTrackUrl(t.id)} target="_blank" rel="noopener noreferrer" title="Open in Spotify">
              {t.name || t.id}
            </a>
          ) : (
            t.name
          )}
        </div>
        <div className="dd-track-sub">{sub !== undefined ? sub : artistNames(t)}</div>
        {tags && tags.length ? <div className="dd-track-tags">{tags}</div> : null}
      </div>
      <div className="dd-track-actions">
        {actions}
        {!cover && showCard ? (
          <button type="button" className="dd-icon-btn" aria-label={`Details for ${t.name || 'song'}`} title="Song details" onClick={showCard}>ⓘ</button>
        ) : null}
        {why && why.length ? (
          <button
            className="dd-icon-btn"
            aria-expanded={open}
            aria-label="Why this song?"
            title="Why this song?"
            onClick={() => setOpen(!open)}
          >
            {open ? '▴' : '▾'}
          </button>
        ) : null}
      </div>
      {open ? (
        <ul className="dd-track-why">
          {why.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

const showValue = (v) => (Array.isArray(v) ? `${v[0]}–${v[1]}` : `${v}`);

// Range or single-value slider with title, current value, what it measures
// and what its ends mean.
export function RangeField({
  name, value, onChange, onCommit, before, minGap = 0, disabled, compact,
}) {
  const info = SLIDER_INFO[name] || { title: name };
  const changed = before !== undefined && JSON.stringify(before) !== JSON.stringify(value);
  const handle = (e, v) => {
    if (Array.isArray(v) && minGap && Math.abs(v[1] - v[0]) < minGap) return;
    onChange(v);
  };
  return (
    <div className={`dd-range${changed ? ' changed' : ''}`}>
      <div className="dd-range-head">
        <span className="dd-range-title" id={`range-${name}`} title={compact ? info.what : undefined}>{info.title}</span>
        <span className="dd-range-value">
          {changed ? `${showValue(before)} → ` : ''}
          {showValue(value)}
        </span>
      </div>
      {!compact && info.what ? <p className="dd-range-what">{info.what}</p> : null}
      <Slider
        value={value}
        min={0}
        max={100}
        disabled={disabled}
        valueLabelDisplay="auto"
        aria-labelledby={`range-${name}`}
        onChange={handle}
        onChangeCommitted={onCommit ? (e, v) => onCommit(v) : undefined}
      />
      {info.low ? (
        <div className="dd-range-ends">
          <span>{info.low}</span>
          <span>{info.high}</span>
        </div>
      ) : null}
    </div>
  );
}

// Placeholders shown while data loads, shaped like what will appear.
export function SkeletonLine({ width = '100%', height = 12 }) {
  return <span className="dd-skel" style={{ width, height }} />;
}

export function SkeletonTracks({ rows = 6, cover = true }) {
  return (
    <ul className="dd-tracks" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className={`dd-track${cover ? '' : ' nocover'}`}>
          {cover ? <span className="dd-skel dd-skel-cover" /> : null}
          <div className="dd-track-main">
            <SkeletonLine width={`${45 + ((i * 17) % 35)}%`} height={14} />
            <SkeletonLine width={`${25 + ((i * 11) % 25)}%`} />
          </div>
          <span />
        </li>
      ))}
    </ul>
  );
}

export function SkeletonPage() {
  return (
    <div role="status" aria-label="Loading">
      {[0, 1].map((c) => (
        <section key={c} className="dd-card" aria-hidden="true">
          <SkeletonLine width="30%" height={20} />
          <div style={{ height: 16 }} />
          <SkeletonLine width="85%" />
          <SkeletonLine width="70%" />
          <div style={{ height: 12 }} />
          <SkeletonTracks rows={c ? 3 : 4} cover={c === 0} />
        </section>
      ))}
    </div>
  );
}
