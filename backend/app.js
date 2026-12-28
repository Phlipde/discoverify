const express = require('express');
const http = require('http');
const bodyParser = require('body-parser');
const path = require('path');

require('dotenv').config();

const logger = require('./helpers/logger');
const { DB_PATH } = require('./helpers/db');
const discoverDailyRouter = require('./routes/discoverDailyRoutes');

const app = express();
const server = http.createServer(app);
const port = Number(process.env.PORT) || 8081;

function onListening() {
  const addr = server.address();
  const bind = typeof addr === 'string' ? `pipe ${addr}` : `port ${addr.port}`;
  logger.info(
    { event: 'server_started', port: addr.port || port },
    `Listening on ${bind}`
  );
}

server.listen(port);
server.on('listening', onListening);

// an import with suggestion history can be a few MB; the other routes keep the default limit
app.use('/api/discover-daily/import', bodyParser.json({ limit: '20mb' }));
// one year of extended streaming history is several MB of JSON
app.use('/api/discover-daily/spotifyExport/import', bodyParser.json({ limit: '80mb' }));
app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json());
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

app.use('/api/discover-daily', discoverDailyRouter);

// Runtime settings for the web UI, so one prebuilt image works for everyone.
function publicOrigin() {
  try {
    return process.env.PUBLIC_URL ? new URL(process.env.PUBLIC_URL).origin : '';
  } catch (e) {
    return '';
  }
}

app.get('/config.js', (req, res) => {
  const config = {
    clientId: process.env.SPOTIFY_API_CLIENT_ID || '',
    // e.g. https://discoverify.example.com; Spotify login only works there
    publicUrl: publicOrigin(),
  };
  res.type('application/javascript');
  res.set('Cache-Control', 'no-store');
  // Opened via the LAN IP? Send the browser to the public HTTPS address,
  // because Spotify rejects http://<ip> as redirect URI.
  res.send(
    `window.DISCOVERIFY_CONFIG = ${JSON.stringify(config)};\n` +
      'if (window.DISCOVERIFY_CONFIG.publicUrl && window.location.origin !== window.DISCOVERIFY_CONFIG.publicUrl) {\n' +
      '  window.location.replace(window.DISCOVERIFY_CONFIG.publicUrl + window.location.pathname + window.location.search);\n' +
      '}\n'
  );
});

const frontend = path.resolve(
  `${__dirname}../../frontend/deployedBuild/index.html`
);
app.use(express.static(path.resolve(`${__dirname}/../frontend/deployedBuild`)));

app.get('*', (req, res) => {
  res.sendFile(frontend);
});

logger.info({ event: 'db_ready', path: DB_PATH }, 'Using SQLite database');

// One process is enough for a single user: run the daily job here unless
// it is started separately (yarn startCron) with ENABLE_CRON=false.
if (process.env.ENABLE_CRON !== 'false') {
  // eslint-disable-next-line global-require
  require('./cronService');
}
