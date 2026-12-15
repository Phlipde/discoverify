// "Genre map" for the stats page: which broad genre families your daily
// playlists have covered over time, what is new this month, and which
// families you have barely touched (blind spots).
const DAY = 24 * 3600 * 1000;

// Broad families, first match wins. Spotify genre tags are very fine grained
// ("german underground rap"), so they are folded into these.
const FAMILIES = [
  ['Metal', /metal|hardcore|grind|deathcore/],
  ['Punk', /punk|emo\b|ska\b/],
  ['Hip hop', /hip hop|rap\b|trap|drill|grime|boom bap/],
  ['R&B / Soul', /r&b|soul|funk|motown|disco|neo soul/],
  ['Electronic', /house|techno|edm|electro|trance|dubstep|drum and bass|dnb|synthwave|idm|breakbeat|garage|hardstyle|electronic|rave/],
  ['Ambient / Chill', /ambient|chill|lo-fi|lofi|downtempo|new age|drone|sleep/],
  ['Jazz', /jazz|swing|bebop|big band|bossa/],
  ['Classical', /classical|baroque|opera|orchestra|piano|soundtrack|score|romantic era|chamber/],
  ['Folk / Country', /folk|country|bluegrass|americana|singer-songwriter|celtic|volksm/],
  ['Reggae / Caribbean', /reggae|dancehall|dub\b|ska|soca|calypso/],
  ['Latin', /latin|reggaeton|salsa|cumbia|bachata|flamenco|samba|mpb|sertanejo|tango|corrido/],
  ['World', /afro|k-pop|j-pop|j-rock|bollywood|arab|turkish|indian|fado|world|balkan|klezmer|raï|rai\b/],
  ['Blues', /blues/],
  ['Schlager / Chanson', /schlager|chanson|austropop|ndw|neue deutsche welle|liedermacher|kleinkunst/],
  ['Indie / Alternative', /indie|alternative|shoegaze|dream pop|lo-fi indie|post-punk|new wave|grunge|britpop/],
  ['Rock', /rock|hard rock|prog|psychedelic|garage rock|stoner/],
  ['Pop', /pop|dance pop|synth-pop|electropop|boy band|girl group/],
];
const FAMILY_NAMES = FAMILIES.map(([n]) => n);

function familyOf(genre) {
  const g = String(genre || '').toLowerCase();
  for (const [name, re] of FAMILIES) if (re.test(g)) return name;
  return 'Other';
}

function monthKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * @param {{rows: {suggestedAt:number, artists?:{id:string}[]}[], genresByArtist: Map<string,string[]>, now?: number}} input
 */
function buildGenreMap({ rows, genresByArtist, now = Date.now() }) {
  // last six calendar months, oldest first
  const months = [];
  const d = new Date(now);
  d.setDate(1);
  for (let i = 5; i >= 0; i -= 1) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
    months.push(monthKey(m.getTime()));
  }
  const cells = new Map(); // family -> Map(month -> count)
  const totals = new Map();
  const firstSeen = new Map(); // genre -> earliest suggestedAt
  let withGenres = 0;

  for (const r of rows) {
    const genres = new Set();
    (r.artists || []).forEach((a) => (genresByArtist.get(a.id) || []).forEach((g) => genres.add(g)));
    if (!genres.size) continue;
    withGenres += 1;
    const families = new Set();
    genres.forEach((g) => {
      families.add(familyOf(g));
      const prev = firstSeen.get(g);
      if (prev === undefined || r.suggestedAt < prev) firstSeen.set(g, r.suggestedAt);
    });
    const mk = monthKey(r.suggestedAt);
    families.forEach((f) => {
      totals.set(f, (totals.get(f) || 0) + 1);
      if (!cells.has(f)) cells.set(f, new Map());
      cells.get(f).set(mk, (cells.get(f).get(mk) || 0) + 1);
    });
  }

  const grid = [...totals.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([family, total]) => ({
      family,
      total,
      byMonth: months.map((m) => (cells.get(family) || new Map()).get(m) || 0),
    }));

  // "new this month": genres whose very first suggestion happened in the
  // last 30 days, but only when there is older history to compare with.
  const oldest = rows.length ? Math.min(...rows.map((r) => r.suggestedAt)) : now;
  const hasBaseline = now - oldest > 35 * DAY;
  const newGenres = hasBaseline
    ? [...firstSeen.entries()]
        .filter(([, t]) => t >= now - 30 * DAY)
        .map(([genre, t]) => ({ genre, family: familyOf(genre), firstSeen: t }))
        .sort((a, b) => b.firstSeen - a.firstSeen)
        .slice(0, 12)
    : [];

  const max = grid.length ? grid[0].total : 0;
  const blindSpots = withGenres >= 20
    ? FAMILY_NAMES.map((family) => ({ family, total: totals.get(family) || 0 }))
        .filter((f) => f.total <= Math.max(1, max * 0.03))
        .sort((a, b) => a.total - b.total)
    : [];

  return {
    months,
    grid,
    newGenres,
    blindSpots,
    coverage: { withGenres, total: rows.length },
    distinctGenres: firstSeen.size,
  };
}

module.exports = { buildGenreMap, familyOf, FAMILY_NAMES };
