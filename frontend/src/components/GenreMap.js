/* eslint-disable react/prop-types */
import React, { useMemo, useState } from 'react';
import layoutGenres from '../helpers/genreLayout';

const W = 760;
const H = 460;
const GREEN = '#1db954';
const NEW_COLOR = '#f5a623';

export default function GenreMap({ map }) {
  const [hover, setHover] = useState(null);
  const nodes = (map && map.nodes) || [];
  const edges = (map && map.edges) || [];
  const pos = useMemo(() => layoutGenres(nodes, edges, W, H), [nodes, edges]);
  if (nodes.length === 0) return <p style={{ color: '#b3b3b3', fontSize: 13 }}>Not enough genre data yet.</p>;

  const maxTracks = Math.max(1, ...nodes.map((n) => n.tracks));
  const maxW = Math.max(1, ...edges.map((e) => e.weight));
  const index = new Map(nodes.map((n, i) => [n.genre, i]));
  const radius = (n) => 6 + 18 * Math.sqrt(n.tracks / maxTracks);
  const active = hover === null ? null : nodes[hover].genre;
  const linked = (e) => active !== null && (e.a === active || e.b === active);

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', background: '#111', borderRadius: 8 }}>
        {edges.map((e) => (
          <line
            key={`${e.a}|${e.b}`}
            x1={pos[index.get(e.a)].x}
            y1={pos[index.get(e.a)].y}
            x2={pos[index.get(e.b)].x}
            y2={pos[index.get(e.b)].y}
            stroke={linked(e) ? '#fff' : '#555'}
            strokeOpacity={linked(e) ? 0.9 : 0.2 + 0.5 * (e.weight / maxW)}
            strokeWidth={1 + 2 * (e.weight / maxW)}
          />
        ))}
        {nodes.map((n, i) => (
          <g
            key={n.genre}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            <title>
              {`${n.genre}: ${n.tracks} songs, ${n.liked} liked, ${n.artists} artists${n.isNew ? ' (new)' : ''}`}
            </title>
            <circle
              cx={pos[i].x}
              cy={pos[i].y}
              r={radius(n)}
              fill={n.isNew ? NEW_COLOR : GREEN}
              fillOpacity={0.35 + 0.65 * (n.liked / Math.max(1, n.tracks))}
              stroke={n.isNew ? NEW_COLOR : GREEN}
              strokeWidth={n.isNew ? 2 : 1}
            />
            <text
              x={pos[i].x}
              y={pos[i].y + radius(n) + 11}
              fill="#ddd"
              fontSize="10"
              textAnchor="middle"
            >
              {n.genre}
            </text>
          </g>
        ))}
      </svg>
      <p style={{ color: '#b3b3b3', fontSize: 13 }}>
        <span style={{ color: GREEN }}>●</span> known taste &nbsp;
        <span style={{ color: NEW_COLOR }}>●</span> new: shows up in your suggestions, but none of
        its artists is one you liked or learned yet. Size = songs, brighter = more of them liked,
        lines = the same artist has both genres.
      </p>
    </div>
  );
}
