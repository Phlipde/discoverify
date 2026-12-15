const { makeModel } = require('../helpers/db');

// Per-artist facts we look up while filtering, cached so the daily run
// doesn't hit Spotify / Deezer for the same artist every day.
// Fields: artistId, name, genres, genresFetchedAt, releasesLastYear,
// heuristicCheckedAt, deezerAi, deezerCheckedAt, country (ISO-2 from MusicBrainz),
// countryCheckedAt
module.exports = makeModel({
  table: 'artist_cache',
  keyField: 'artistId',
  defaults: () => ({ deezerAi: null }),
  dateFields: ['genresFetchedAt', 'heuristicCheckedAt', 'deezerCheckedAt', 'countryCheckedAt'],
});
