require('dotenv').config();

const UserController = require('../controllers/userController');
const SpotifyHelper = require('../helpers/spotifyHelper');

async function forceUpdateAllUsers() {
  const users = await UserController.getAllUsers();
  await SpotifyHelper.updatePlaylists(users);

  console.log(`Force update complete`);
}

forceUpdateAllUsers()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    require('../helpers/db').close();
  });
