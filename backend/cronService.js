// backend/cronService.js
const { CronJob } = require('cron');
require('dotenv').config();

const UserController = require('./controllers/userController');
const SpotifyHelper = require('./helpers/spotifyHelper');
const logger = require('./helpers/logger');
const { notify } = require('./helpers/notifier');

const job = new CronJob(
  process.env.CRON_SCHEDULE || '00 00 06 * * *',
  async function () {
    const start = Date.now();
    let users = [];
    try {
      users = await UserController.getAllUsers();
    } catch (e) {
      logger.error({ event: 'cron_run_failed', err: e.message }, 'Cron run failed');
      await notify('Discoverify: Täglicher Lauf fehlgeschlagen', e.message);
      return;
    }

    logger.info(
      {
        event: 'cron_run_started',
        userCount: users.length,
      },
      `Cron run started — ${users.length} users`
    );

    try {
      await SpotifyHelper.updatePlaylists(users);
    } catch (e) {
      logger.error({ event: 'cron_run_failed', err: e.message }, 'Cron run failed');
      await notify('Discoverify: Täglicher Lauf fehlgeschlagen', e.message);
    }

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
