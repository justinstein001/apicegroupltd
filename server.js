'use strict';
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const path = require('path');

const { config, assertProductionReady } = require('./src/config');
const { initDB, closeDB } = require('./src/db/connection');
const { apiLimiter } = require('./src/middleware/rateLimiter');
const { errorHandler } = require('./src/middleware/errorHandler');

const app = express();

// Render (and most hosts) terminate HTTPS in front of the app: trust it for client IPs / rate limiting.
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(helmet({
  contentSecurityPolicy: false,                       // this server returns JSON; the static site sets its own CSP
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  crossOriginEmbedderPolicy: false,
}));

// The website lives on a different origin (Render static site), so allow it explicitly.
app.use(cors({
  origin(origin, cb) {
    if (!origin || config.corsOrigins.length === 0 || config.corsOrigins.includes(origin)) return cb(null, true);
    cb(null, false);
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Authorization', 'Content-Type'],
  maxAge: 86400,
}));

app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

// Health check for the hosting platform
app.get('/healthz', (req, res) => res.json({ status: 'ok' }));

// API
app.use('/api', apiLimiter);
app.use('/api/auth', require('./src/routes/auth'));
app.use('/api', require('./src/routes/projects'));
app.use('/api', require('./src/routes/services'));
app.use('/api', require('./src/routes/siteImages'));
app.use('/api', require('./src/routes/contact'));
app.use('/api', (req, res) => res.status(404).json({ error: 'API endpoint not found' }));

// Local development: also serve the website and local uploads from this one server.
if (config.serveStatic) {
  app.use(express.static(path.join(__dirname, 'public')));
  app.use('/uploads', express.static(path.join(__dirname, config.storage.uploadDir), { maxAge: '7d' }));
} else {
  app.get('/', (req, res) => res.json({ service: 'APICE GROUP LTD API', status: 'ok' }));
}

app.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use(errorHandler);

async function start() {
  assertProductionReady();
  await initDB();
  const server = app.listen(config.port, () => {
    console.log(`APICE GROUP LTD API listening on port ${config.port} (storage: ${config.storage.provider})`);
  });
  const shutdown = () => server.close(async () => { await closeDB(); process.exit(0); });
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (require.main === module) {
  start().catch(err => { console.error(err.message); process.exit(1); });
}

module.exports = app;
