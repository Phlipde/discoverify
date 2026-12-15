// Small deterministic force layout for the genre map. No randomness: start
// positions come from a spiral by rank, so the same data always looks the same.

export default function layoutGenres(nodes, edges, width, height, iterations = 250) {
  const n = nodes.length;
  const idx = new Map(nodes.map((node, i) => [node.genre, i]));
  const pos = nodes.map((_, i) => {
    const angle = i * 2.399963; // golden angle
    const r = 12 * Math.sqrt(i + 1) * 3;
    return { x: width / 2 + r * Math.cos(angle), y: height / 2 + r * Math.sin(angle) };
  });
  const links = edges
    .map((e) => ({ a: idx.get(e.a), b: idx.get(e.b), w: e.weight }))
    .filter((l) => l.a !== undefined && l.b !== undefined);
  const maxW = Math.max(1, ...links.map((l) => l.w));

  for (let it = 0; it < iterations; it += 1) {
    const cool = 1 - it / iterations;
    const force = pos.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        let dx = pos[i].x - pos[j].x;
        let dy = pos[i].y - pos[j].y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 0.01) {
          dx = 0.1 * (i - j);
          dy = 0.1;
          d2 = dx * dx + dy * dy;
        }
        const d = Math.sqrt(d2);
        const push = 2500 / d2;
        force[i].x += (dx / d) * push;
        force[i].y += (dy / d) * push;
        force[j].x -= (dx / d) * push;
        force[j].y -= (dy / d) * push;
      }
    }
    links.forEach((l) => {
      const dx = pos[l.b].x - pos[l.a].x;
      const dy = pos[l.b].y - pos[l.a].y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const pull = ((d - 70) * 0.02 * (0.5 + l.w / maxW));
      force[l.a].x += (dx / d) * pull;
      force[l.a].y += (dy / d) * pull;
      force[l.b].x -= (dx / d) * pull;
      force[l.b].y -= (dy / d) * pull;
    });
    for (let i = 0; i < n; i += 1) {
      force[i].x += (width / 2 - pos[i].x) * 0.01;
      force[i].y += (height / 2 - pos[i].y) * 0.01;
      const step = Math.min(8, Math.hypot(force[i].x, force[i].y)) * cool;
      const len = Math.hypot(force[i].x, force[i].y) || 1;
      pos[i].x += (force[i].x / len) * step;
      pos[i].y += (force[i].y / len) * step;
      pos[i].x = Math.max(30, Math.min(width - 30, pos[i].x));
      pos[i].y = Math.max(20, Math.min(height - 20, pos[i].y));
    }
  }
  return pos;
}
