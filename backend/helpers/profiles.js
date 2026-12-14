// A user has one main Discover Daily playlist plus optional extra ones
// ("Daily Chill", "Daily Energy", ...). Each profile has its own target
// playlist, playlist options and last result; filters, history and taste are
// shared.
const MAIN_PROFILE = 'main';
const MAX_EXTRA = 5;

const PRESETS = {
  chill: {
    energy: [0, 45],
    danceability: [10, 70],
    valence: [20, 80],
    acousticness: [30, 100],
    instrumentalness: [0, 100],
  },
  energy: {
    energy: [65, 100],
    danceability: [50, 100],
    valence: [40, 100],
    acousticness: [0, 40],
    instrumentalness: [0, 60],
  },
  focus: {
    energy: [10, 60],
    danceability: [0, 60],
    valence: [10, 70],
    acousticness: [0, 100],
    instrumentalness: [50, 100],
  },
};

function profilesOf(user, defaultName) {
  const main = {
    key: MAIN_PROFILE,
    name: defaultName,
    target: user,
  };
  const extras = (user.extraPlaylists || []).map((e) => ({
    key: e.id,
    name: e.name,
    target: e,
  }));
  return [main, ...extras];
}

module.exports = { MAIN_PROFILE, MAX_EXTRA, PRESETS, profilesOf };
