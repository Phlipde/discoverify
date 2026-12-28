const { makeModel } = require('../helpers/db');

// Per-artist facts we look up while filtering, cached so the daily run
// doesn't hit Spotify / Deezer for the same artist every day.
// Fields: artistId, name, genres (MusicBrainz tags), genresFetchedAt,
// genresMatched (false = MusicBrainz does not know the artist), genreSource,
// releasesLastYear, heuristicCheckedAt, country (ISO-2 from MusicBrainz),
// countryCheckedAt. deezerAi/deezerCheckedAt are left over from the removed
// Deezer AI check and unused.
module.exports = makeModel({
  table: 'artist_cache',
  keyField: 'artistId',
  dateFields: ['genresFetchedAt', 'heuristicCheckedAt', 'deezerCheckedAt', 'countryCheckedAt'],
});
