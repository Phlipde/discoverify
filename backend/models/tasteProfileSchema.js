const { makeModel } = require('../helpers/db');

// The artists that make up a user's taste (from top, saved and recent songs),
// refreshed once a day. Fields: userKey, artists [{id, name, w}], builtAt,
// summary (last computed countries/tags for the Filters page).
module.exports = makeModel({
  table: 'taste_profile',
  keyField: 'userKey',
  defaults: () => ({ artists: [], summary: null }),
  dateFields: ['builtAt'],
});
