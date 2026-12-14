// backend/cronService.js
const { CronJob } = require('cron');
require('dotenv').config();

const UserController = require('./controllers/userController');
const SpotifyHelper = require('./helpers/spotifyHelper');
const logger = require('./helpers/logger');

const job = new CronJob(
  process.env.CRON_SCHEDULE || '00 00 06 * * *',
  async function () {
    const start = Date.now();
    const users = await UserController.getAllUsers();

    logger.info(
      {
        event: 'cron_run_started',
        userCount: users.length,
      },
      `Cron run started — ${users.length} users`
    );

    await SpotifyHelper.updatePlaylists(users);

    logger.info(
      {
        event: 'cron_run_complete',
        userCount: users.length,
        durationMs: Date.now() - start,
      },
      `Cron run complete — ${users.length} users processed`
    );
  },
  null,
  true,
  process.env.TZ || 'Europe/Berlin'
);
job.start();

logger.info({ event: 'cron_service_started' }, 'Cron service started');
