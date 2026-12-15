// Dry run: what would today's playlist contain, why each song is in it, and
// what a settings change would change. Nothing is written to Spotify or to
// the history.
const SpotifyHelper = require('./spotifyHelper');
const { loadTracks, tracksForArtists } = require('./recommendations');
const { trackSummary } = require('./playlistFilter');
const { profilesOf, MAIN_PROFILE } = require('./profiles');
const { DROP_BELOW } = require('./taste');

const SOURCE_TEXT = {
  reccobeats: 'Found by ReccoBeats from your seeds and sound settings',
  lastfm: 'Found by Last.fm as similar to one of your seeds (ReccoBeats had too few)',
  radar: 'Release radar: new release by an artist you like',
};
const BUCKET_TEXT = {
  new: 'New: never suggested to you before',
  yesterday: 'Backfill: already in the current playlist (not enough new songs)',
  older: 'Backfill: suggested on an earlier day (not enough new songs)',
  liked: 'Backfill: already in your library',
};

/** Human-readable reasons for one track. */
function reasons(info, discovery) {
  const out = [];
  if (info.source) out.push(SOURCE_TEXT[info.source]);
  if (info.bucket) out.push(BUCKET_TEXT[info.bucket]);
  const s = info.artistScore || 0;
  if (s > 0) out.push(`Learning: you liked or played this artist before (score +${s}), so it ranks higher`);
  else if (s < 0) out.push(`Learning: you passed over this artist before (score ${s}); at ${DROP_BELOW} it would be left out`);
  else out.push('Learning: no data on this artist yet');
  const d = typeof discovery === 'number' ? discovery : 50;
  if (info.knownArtist) {
    out.push(d <= 33 ? 'Artist you know: put first (discovery 0 to 33)' : 'Artist you already know');
  } else {
    out.push(d >= 67 ? 'New artist for you: kept (discovery 67 to 100)' : 'New artist for you');
  }
  out.push('Passed all your filters (blocklists, audiobook, length, AI)');
  return out;
}

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

function findTarget(user, profileId) {
  const profile = profilesOf(user, 'Discover Daily').find(
    (p) => p.key === (profileId || MAIN_PROFILE)
  );
  if (!profile) throw new Error('Unknown playlist profile');
  return profile;
}

function applyOverrides(target, given) {
  const overrides = given || {};
  if (overrides.playlistOptions) {
    target.playlistOptions = { ...(target.playlistOptions || {}), ...overrides.playlistOptions };
  }
  if (typeof overrides.discovery === 'number') target.discovery = overrides.discovery;
  if (overrides.seedSource) target.seedSource = overrides.seedSource;
}

async function runOnce(user, userId, profileId, accessToken, seeds, overrides, inPlaylist) {
  const copy = clone(user);
  const profile = findTarget(copy, profileId);
  applyOverrides(profile.target, overrides);
  const explain = new Map();
  const uris = await SpotifyHelper.getTracks(
    copy,
    userId,
    inPlaylist,
    clone(seeds),
    accessToken,
    profile,
    new Set(),
    true,
    { explain, noShuffle: true }
  );
  const byUri = new Map(
    (profile.target.recentTracks || []).map((t) => [`spotify:track:${t.id}`, t])
  );
  const tracks = uris.map((uri) => {
    const t = byUri.get(uri) || { id: uri.split(':').pop() };
    const info = explain.get(t.id) || {};
    return { ...t, ...info, reasons: reasons(info, profile.target.discovery) };
  });
  return {
    tracks,
    blocked: explain.blocked || [],
    candidateCount: explain.candidateCount || 0,
    seedIds: explain.seedIds || [],
  };
}

// Artist seeds become one random track each; resolve that once so both runs
// of a comparison start from exactly the same songs.
async function fixedSeeds(user, options, accessToken, seedTarget) {
  const seeds = await SpotifyHelper.seedsFor(clone(user), options, accessToken, seedTarget);
  const artistTracks = await tracksForArtists(seeds.artists || [], accessToken);
  return { tracks: [...seeds.tracks, ...artistTracks].slice(0, 5), artists: [] };
}

/**
 * @param {object} overrides  optional {playlistOptions, discovery, seedSource}
 *   to compare against the current settings
 */
async function preview(user, userId, profileId, accessToken, overrides = null, onProgress = () => {}) {
  const profile = findTarget(user, profileId);
  const options = profile.target.playlistOptions || user.playlistOptions;
  onProgress('Playlist wird geladen');
  const playlist = await SpotifyHelper.getPlaylist(userId, profile.target.playlistId, accessToken);
  const inPlaylist = playlist ? SpotifyHelper.getPlaylistTrackIds(playlist) : new Set();

  // the same seeds for both runs, so only the settings differ
  const seedTarget = { ...profile.target, ...(overrides && overrides.seedSource ? { seedSource: overrides.seedSource } : {}) };
  onProgress('Seeds werden ermittelt');
  const seeds = await fixedSeeds(user, options, accessToken, seedTarget);

  onProgress(overrides ? 'Aktuelle Einstellungen werden berechnet (1/2)' : 'Empfehlungen werden gesucht und gefiltert');
  const current = await runOnce(user, userId, profileId, accessToken, seeds, null, inPlaylist);
  const seedTracks = (await loadTracks(current.seedIds, accessToken)).map(trackSummary);
  const result = { profile: profile.name, seeds: seedTracks, current };

  if (overrides) {
    let changedSeeds = seeds;
    if (overrides.seedSource) {
      changedSeeds = await fixedSeeds(user, options, accessToken, seedTarget);
    }
    onProgress('Geänderte Einstellungen werden berechnet (2/2)');
    const changed = await runOnce(user, userId, profileId, accessToken, changedSeeds, overrides, inPlaylist);
    const before = new Set(current.tracks.map((t) => t.id));
    const after = new Set(changed.tracks.map((t) => t.id));
    result.changed = changed;
    result.diff = {
      added: changed.tracks.filter((t) => !before.has(t.id)),
      removed: current.tracks.filter((t) => !after.has(t.id)),
      kept: changed.tracks.filter((t) => before.has(t.id)).length,
    };
  }
  onProgress('Fertig');
  return result;
}

module.exports = { preview, reasons };
