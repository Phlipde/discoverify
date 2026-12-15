const { makeModel } = require('../helpers/db');

// Language guess per track, cached so lyrics are only looked up once.
// Fields: trackId, lang (ISO 639-1, 'instrumental' or null = unknown),
// source ('genre' | 'lyrics' | 'country'), checkedAt
module.exports = makeModel({
  table: 'track_language',
  keyField: 'trackId',
  defaults: () => ({ lang: null, source: null }),
  dateFields: ['checkedAt'],
});
