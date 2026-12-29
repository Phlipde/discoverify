// backend/cronService.js
const { CronJob } = require('cron');
require('dotenv').config();

const UserController = require('./controllers/userController');
const SpotifyHelper = require('./helpers/spotifyHelper');
const logger = require('./helpers/logger');
const { notify } = require('./helpers/notifier');
const alerts = require('./helpers/alerts');
const weeklyMail = require('./helpers/weeklyMail');
const settings = require('./helpers/settings');
const limiter = require('./helpers/spotifyLimiter');
const { runBackground, withFeature } = limiter;

async function run() {
    const start = Date.now();
    alerts.markRunStarted(start);
    let outcome = 'ok';
    let users = [];
    try {
      users = await UserController.getAllUsers();
    } catch (e) {
      logger.error({ event: 'cron_run_failed', err: e.message }, 'Cron run failed');
      await alerts.raise('run-failed', 'Discoverify: Täglicher Lauf fehlgeschlagen', e.message, { cooldownMs: 20 * 3600 * 1000 });
      alerts.markRunFinished('failed');
      return;
    }

    logger.info(
      {
        event: 'cron_run_started',
        userCount: users.length,
      },
      `Cron run started — ${users.length} users`
    );

    const ban = limiter.status();
    if (ban.limited) {
      // The mail below does not need Spotify, so only the update is skipped.
      outcome = 'skipped';
      await alerts.raise(
        'run-ratelimit',
        'Discoverify: Tageslauf übersprungen',
        `Spotify hat die App pausiert (noch ca. ${limiter.humanWait(ban.retryAfterSec)}). Die Playlist wurde heute nicht erneuert.`,
        { cooldownMs: 20 * 3600 * 1000 }
      );
      logger.warn(
        { event: 'cron_skipped_rate_limited', retryAfterSec: ban.retryAfterSec },
        `Playlist update skipped: Spotify has paused this app for another ${limiter.humanWait(ban.retryAfterSec)}`
      );
    } else {
      try {
        // Paced slowly: nobody waits for the daily run, and a burst of requests
        // is what gets the whole app rate-limited by Spotify.
        const res = await withFeature('dailyRun', () => runBackground(() => SpotifyHelper.updatePlaylists(users)));
        if (res && res.notOk) outcome = 'partial'; // those users were alerted individually
        else alerts.clear('run-ratelimit');
        alerts.clear('run-failed');
      } catch (e) {
        outcome = 'failed';
        logger.error({ event: 'cron_run_failed', err: e.message }, 'Cron run failed');
        await alerts.raise('run-failed', 'Discoverify: Täglicher Lauf fehlgeschlagen', e.message, { cooldownMs: 20 * 3600 * 1000 });
      }
    }

    try {
      const sent = await weeklyMail.runDue(users);
      if (sent) logger.info({ event: 'weekly_mail_sent', sent }, `Weekly mail sent to ${sent} users`);
    } catch (e) {
      logger.error({ event: 'weekly_mail_failed', err: e.message }, 'Weekly mail failed');
      await notify('Discoverify: Wochenmail fehlgeschlagen', e.message);
    }

    alerts.markRunFinished(outcome);
    if (outcome === 'ok') await alerts.heartbeat();

    logger.info(
      {
        event: 'cron_run_complete',
        userCount: users.length,
        durationMs: Date.now() - start,
      },
      `Cron run complete — ${users.length} users processed`
    );
}

let job = null;
function schedule() {
  if (job) job.stop();
  try {
    job = new CronJob(
      settings.get('CRON_SCHEDULE') || '00 00 06 * * *',
      run,
      null,
      true,
      settings.get('TZ') || 'Europe/Berlin'
    );
  } catch (e) {
    logger.error({ event: 'cron_schedule_invalid', err: e.message }, 'Invalid cron schedule, using default');
    job = new CronJob('00 00 06 * * *', run, null, true, 'Europe/Berlin');
  }
}
schedule();
// saving a new schedule on /admin takes effect without a restart
settings.events.on('change', (keys) => {
  if (keys.includes('CRON_SCHEDULE') || keys.includes('TZ')) schedule();
});

// Watchdog: a run that never started cannot report itself, so check hourly
// (and shortly after start) whether the last one is overdue.
function scheduleGap() {
  try {
    const next = job.nextDates(2);
    return next[1].valueOf() - next[0].valueOf();
  } catch (e) {
    return alerts.DAY;
  }
}
async function watchdog() {
  try {
    await alerts.checkOverdue(scheduleGap());
  } catch (e) {
    logger.warn({ event: 'watchdog_failed', err: e.message }, 'Overdue check failed');
  }
}
new CronJob('0 20 * * * *', watchdog, null, true, 'UTC');

// Hourly: read each user's last 50 played songs into the listening history.
// One request per user, paced like the daily run, and skipped during a Spotify ban.
const historySync = require('./helpers/historySync');
async function syncHistory() {
  try {
    await historySync.runAll(await UserController.getAllUsers());
  } catch (e) {
    logger.warn({ event: 'history_sync_failed', err: e.message }, 'Hourly history sync failed');
  }
}
new CronJob('0 40 * * * *', syncHistory, null, true, 'UTC');
setTimeout(watchdog, 2 * 60 * 1000).unref();

logger.info({ event: 'cron_service_started' }, 'Cron service started');
