// Numbers for the stats page: which suggestions you liked, which genres
// land, and what the learning step has picked up.
const history = require('./historyStore');
const ArtistCache = require('../models/artistCacheSchema');
const SpotifyHelper = require('./spotifyHelper');
const { DROP_BELOW } = require('./taste');
const { buildGenreMap } = require('./genreMap');

const DAY = 24 * 3600 * 1000;
const CHECK_LIMIT = 400;

function rate(liked, suggested) {
  return suggested ? Math.round((liked / suggested) * 100) : 0;
}

function weekStart(ms) {
  const d = new Date(ms);
  const day = (d.getDay() + 6) % 7; // Monday = 0
  d.setHours(0, 0, 0, 0);
  return d.getTime() - day * DAY;
}

/** Pure part, testable without Spotify. */
function summarize({ rows, liked, genresByArtist, profiles, taste, total, now = Date.now() }) {
  const likedSet = new Set(rows.filter((r, i) => liked[i]).map((r) => r.id));
  const artistNames = new Map();
  rows.forEach((r) => (r.artists || []).forEach((a) => artistNames.set(a.id, a.name)));

  // weeks, newest last
  const weeks = [];
  const thisWeek = weekStart(now);
  for (let i = 7; i >= 0; i -= 1) {
    weeks.push({ start: thisWeek - i * 7 * DAY, suggested: 0, liked: 0 });
  }
  const byWeek = new Map(weeks.map((w) => [w.start, w]));

  const byProfile = new Map();
  const byArtist = new Map();
  const byGenre = new Map();

  rows.forEach((r) => {
    const isLiked = likedSet.has(r.id);
    const w = byWeek.get(weekStart(r.suggestedAt));
    if (w) {
      w.suggested += 1;
      if (isLiked) w.liked += 1;
    }
    const p = byProfile.get(r.profile) || { suggested: 0, liked: 0 };
    p.suggested += 1;
    if (isLiked) p.liked += 1;
    byProfile.set(r.profile, p);

    const genres = new Set();
    (r.artists || []).forEach((a) => {
      const s = byArtist.get(a.id) || { id: a.id, name: a.name, suggested: 0, liked: 0 };
      s.suggested += 1;
      if (isLiked) s.liked += 1;
      byArtist.set(a.id, s);
      (genresByArtist.get(a.id) || []).forEach((g) => genres.add(g));
    });
    genres.forEach((g) => {
      const s = byGenre.get(g) || { genre: g, suggested: 0, liked: 0 };
      s.suggested += 1;
      if (isLiked) s.liked += 1;
      byGenre.set(g, s);
    });
  });

  const withRate = (x) => ({ ...x, rate: rate(x.liked, x.suggested) });
  const genres = [...byGenre.values()].filter((g) => g.suggested >= 3).map(withRate);
  const scores = (taste && taste.artistScores) || {};
  const scored = Object.entries(scores).map(([id, score]) => ({
    id,
    name: artistNames.get(id) || null,
    score,
  }));

  return {
    total,
    checked: rows.length,
    liked: likedSet.size,
    likeRate: rate(likedSet.size, rows.length),
    last30: rows.filter((r) => r.suggestedAt >= now - 30 * DAY).length,
    withoutDetails: rows.filter((r) => !r.artists).length,
    weeks: weeks.map(withRate),
    profiles: [...byProfile.entries()].map(([key, v]) =>
      withRate({ key, name: profiles[key] || key, ...v })
    ),
    topArtists: [...byArtist.values()]
      .filter((a) => a.liked > 0)
      .sort((a, b) => b.liked - a.liked || b.suggested - a.suggested)
      .slice(0, 10)
      .map(withRate),
    bestGenres: [...genres].sort((a, b) => b.rate - a.rate || b.suggested - a.suggested).slice(0, 10),
    worstGenres: [...genres]
      .filter((g) => g.suggested >= 5)
      .sort((a, b) => a.rate - b.rate || b.suggested - a.suggested)
      .slice(0, 5),
    learning: {
      lastLearnedAt: (taste && taste.lastLearnedAt) || null,
      favourites: scored.filter((a) => a.score > 0).sort((a, b) => b.score - a.score).slice(0, 10),
      avoided: scored.filter((a) => a.score <= DROP_BELOW).sort((a, b) => a.score - b.score).slice(0, 10),
    },
  };
}

async function buildStats(user, accessToken) {
  const allRows = history.recent(user.userId, 5000);
  const rows = allRows.slice(0, CHECK_LIMIT);
  const liked = rows.length
    ? await SpotifyHelper.getLiked(rows.map((r) => r.id), accessToken)
    : [];
  const artistIds = [
    ...new Set(allRows.flatMap((r) => (r.artists || []).map((a) => a.id))),
  ];
  const docs = artistIds.length
    ? await ArtistCache.find({ artistId: { $in: artistIds } })
    : [];
  const genresByArtist = new Map(docs.map((d) => [d.artistId, d.genres || []]));
  const profiles = { main: 'Discover Daily' };
  (user.extraPlaylists || []).forEach((e) => {
    profiles[e.id] = e.name;
  });
  const stats = summarize({
    rows,
    liked,
    genresByArtist,
    profiles,
    taste: user.taste,
    total: history.count(user.userId),
  });
  stats.genreMap = buildGenreMap({ rows: allRows, genresByArtist });
  return stats;
}

module.exports = { buildStats, summarize };
