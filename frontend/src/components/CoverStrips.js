import React, { useMemo, useState } from 'react';

// Vertical strips of album covers that drift slowly from top to bottom.
// Each strip is rendered twice in a row so the loop is seamless. Covers
// fade in over a shimmer placeholder once they have loaded. Artwork is never
// cropped or overlaid (Spotify branding rules); only the strip moves.

// Spotify serves the same cover in 640px (b273), 300px (1e02) and 64px (4851).
// The 300px size is plenty for these tiles and loads much faster.
export function smallCover(url) {
  return typeof url === 'string' ? url.replace('ab67616d0000b273', 'ab67616d00001e02') : url;
}

function shuffle(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function Tile({ src }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className={`dd-strip-tile${loaded ? ' loaded' : ''}`}>
      <img src={src} alt="" decoding="async" onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} />
    </div>
  );
}

// images: list of cover URLs. columns: how many strips at most (CSS hides
// the last ones on narrow screens). perColumn: covers in one strip.
export default function CoverStrips({ images, columns = 4, perColumn = 7, className = '' }) {
  const strips = useMemo(() => {
    const pool = shuffle(Array.from(new Set((images || []).filter(Boolean)))).map(smallCover);
    if (!pool.length) return [];
    const out = [];
    for (let c = 0; c < columns; c += 1) {
      const col = [];
      for (let i = 0; i < perColumn; i += 1) col.push(pool[(c * perColumn + i) % pool.length]);
      out.push(col);
    }
    return out;
  }, [images, columns, perColumn]);

  if (!strips.length) return null;
  return (
    <div className={`dd-strips cols-${columns} ${className}`} aria-hidden="true">
      {strips.map((col, c) => (
        <div key={c} className={`dd-strip dd-strip-${c}`}>
          <div className="dd-strip-track">
            {col.concat(col).map((src, i) => (
              // eslint-disable-next-line react/no-array-index-key
              <Tile key={i} src={src} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
