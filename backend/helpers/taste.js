/* eslint-disable no-restricted-syntax */
// Learns from what you did with yesterday's playlist. Spotify's API doesn't
// report skips, so "skipped" here means: in the playlist, but not in your
// recently-played history and not liked, on a day you did listen to it.
const { limitedFetch: fetch } = require('./spotifyLimiter');
const logger = require('./logger');

const MIN_SCORE = -5;
const MAX_SCORE = 10;
const DROP_BELOW = -3;
const KEEP = 20;

function emptyTaste() {
  return { artistScores: {}, likedSeeds: [], skipped: [], lastLearnedAt: null };
}

function clamp(v) {
  return Math.max(MIN_SCORE, Math.min(MAX_SCORE, v));
}

function pushUnique(list, id) {
  const next = list.filter((x) => x !== id);
  next.push(id);
  return next.slice(-KEEP);
}

async function recentlyPlayed(accessToken, afterMs) {
  const url = `https://api.spotify.com/v1/me/player/recently-played?limit=50${
    afterMs ? `&after=${afterMs}` : ''
  }`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) return null;
  const body = await res.json();
  return new Set(((body && body.items) || []).map((i) => i.track && i.track.id).filter(Boolean));
}

/**
 * Pure scoring step, testable without Spotify.
 * @param {object} taste   current taste (mutated copy is returned)
 * @param {object[]} tracks summaries {id, artists:[{id}]} that were in the playlist
 * @param {Set<string>} played  ids played since the last run
 * @param {boolean[]} liked     parallel to tracks
 */
function score(taste, tracks, played, liked) {
  const t = { ...emptyTaste(), ...taste, artistScores: { ...((taste && taste.artistScores) || {}) } };
  const playedCount = tracks.filter((x) => played.has(x.id)).length;
  const engaged = playedCount >= 3;
  const stats = { played: playedCount, liked: 0, skipped: 0 };
  const outcomes = new Map(); // track id -> kept, for the daily mix statistics

  tracks.forEach((track, i) => {
    let delta = 0;
    if (liked[i]) {
      delta = 2;
      outcomes.set(track.id, true);
      stats.liked += 1;
      t.likedSeeds = pushUnique(t.likedSeeds, track.id);
    } else if (played.has(track.id)) {
      delta = 1;
      outcomes.set(track.id, true);
    } else if (engaged) {
      delta = -0.5;
      outcomes.set(track.id, false);
      stats.skipped += 1;
      t.skipped = pushUnique(t.skipped, track.id);
    }
    if (delta) {
      for (const a of track.artists || []) {
        t.artistScores[a.id] = clamp((t.artistScores[a.id] || 0) + delta);
      }
    }
  });
  return { taste: t, stats, outcomes };
}

async function learn(user, tracks, accessToken, getLiked, onOutcomes) {
  if (!tracks.length) return null;
  const since = user.taste && user.taste.lastLearnedAt
    ? new Date(user.taste.lastLearnedAt).getTime()
    : Date.now() - 24 * 3600 * 1000;
  const played = await recentlyPlayed(accessToken, since);
  if (!played) return null;
  const liked = await getLiked(tracks.map((t) => t.id), accessToken);
  const { taste, stats, outcomes } = score(user.taste, tracks, played, liked);
  if (onOutcomes) onOutcomes(outcomes);
  taste.lastLearnedAt = new Date().toISOString();
  user.taste = taste;
  logger.info({ event: 'taste_learned', ...stats }, 'Learned from yesterday\'s playlist');
  return stats;
}

function artistScore(taste, track) {
  const scores = (taste && taste.artistScores) || {};
  const vals = (track.artists || []).map((a) => scores[a.id] || 0);
  return vals.length ? Math.max(...vals) : 0;
}

/** Drop artists you keep skipping, put artists you like first. */
function rank(tracks, taste) {
  const dropped = [];
  const kept = [];
  tracks.forEach((t, i) => {
    const s = artistScore(taste, t);
    if (s <= DROP_BELOW) dropped.push({ track: t, reason: 'artist you often skip' });
    else kept.push({ t, s, i });
  });
  kept.sort((a, b) => b.s - a.s || a.i - b.i);
  return { kept: kept.map((x) => x.t), dropped };
}

function pickRandom(list, n) {
  const copy = [...(list || [])];
  const out = [];
  while (copy.length && out.length < n) {
    out.push(copy.splice(Math.floor(Math.random() * copy.length), 1)[0]);
  }
  return out;
}

const RATING_WEIGHT = 3;

/**
 * Thumbs up/down from the app: a stronger signal than plays. Changing or
 * removing a rating undoes the old one first.
 * @param {number} next  1, -1 or 0 (removed)
 * @param {number} prev  the rating before
 */
function applyRating(taste, track, next, prev = 0) {
  const t = { ...emptyTaste(), ...taste, artistScores: { ...((taste && taste.artistScores) || {}) } };
  const delta = (next - prev) * RATING_WEIGHT;
  if (delta) {
    for (const a of track.artists || []) {
      t.artistScores[a.id] = clamp((t.artistScores[a.id] || 0) + delta);
    }
  }
  t.likedSeeds = (t.likedSeeds || []).filter((x) => x !== track.id);
  t.skipped = (t.skipped || []).filter((x) => x !== track.id);
  if (next === 1) t.likedSeeds = pushUnique(t.likedSeeds, track.id);
  if (next === -1) t.skipped = pushUnique(t.skipped, track.id);
  return t;
}

/** Artists you like most, by learned score. */
function favouriteArtists(taste, n = 10) {
  return Object.entries((taste && taste.artistScores) || {})
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([id]) => id);
}

module.exports = {
  emptyTaste,
  score,
  learn,
  rank,
  artistScore,
  pickRandom,
  applyRating,
  favouriteArtists,
  DROP_BELOW,
  MIN_SCORE,
  MAX_SCORE,
};
