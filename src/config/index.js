'use strict';
require('dotenv').config();
const crypto = require('crypto');

const env = process.env;
const isProduction = env.NODE_ENV === 'production';
const isTest = env.NODE_ENV === 'test';

function list(value) {
  return String(value || '').split(',').map(s => s.trim()).filter(Boolean);
}

const config = {
  isProduction,
  isTest,
  port: parseInt(env.PORT || '3000', 10),

  // Signing key for admin tokens. SESSION_SECRET is accepted for older .env files.
  authSecret: env.AUTH_SECRET || env.SESSION_SECRET || (isProduction ? '' : crypto.randomBytes(32).toString('hex')),
  tokenTtlSeconds: 8 * 60 * 60,

  // Allowed browser origins (the static frontend). Comma separated.
  corsOrigins: list(env.CORS_ORIGINS),

  // Serve /public from this server too (handy for local development).
  serveStatic: env.SERVE_STATIC ? env.SERVE_STATIC !== 'false' : !isProduction,

  db: {
    host: env.DB_HOST,
    port: parseInt(env.DB_PORT || '3306', 10),
    name: env.DB_NAME || 'defaultdb',
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    ssl: env.DB_SSL !== 'false',
    sslCa: (env.DB_SSL_CA || '').replace(/\\n/g, '\n'),
    sslRejectUnauthorized: env.DB_SSL_REJECT_UNAUTHORIZED !== 'false',
  },

  storage: {
    provider: (env.STORAGE_PROVIDER || (isProduction ? 'cloudinary' : 'local')).toLowerCase(),
    uploadDir: env.UPLOAD_DIR || 'uploads',
    maxImageMb: parseInt(env.MAX_IMAGE_MB || '10', 10),
    maxVideoMb: parseInt(env.MAX_VIDEO_MB || '100', 10),
    cloudinary: {
      cloudName: env.CLOUDINARY_CLOUD_NAME,
      apiKey: env.CLOUDINARY_API_KEY,
      apiSecret: env.CLOUDINARY_API_SECRET,
      folder: env.CLOUDINARY_FOLDER || 'apice-group',
    },
  },
};

/** Fail fast on a misconfigured production deployment. */
function assertProductionReady() {
  if (!isProduction) return;
  const problems = [];
  if (config.authSecret.length < 32) problems.push('AUTH_SECRET must be set to a random string of at least 32 characters');
  if (!config.db.host || !config.db.user) problems.push('DB_HOST, DB_USER and DB_PASSWORD must be set (Aiven MySQL)');
  if (config.storage.provider === 'cloudinary') {
    const c = config.storage.cloudinary;
    if (!c.cloudName || !c.apiKey || !c.apiSecret) problems.push('CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET must be set');
  } else {
    problems.push('STORAGE_PROVIDER must be "cloudinary" in production (Render disks are wiped on every deploy)');
  }
  if (config.corsOrigins.length === 0) problems.push('CORS_ORIGINS must list the URL(s) of the static frontend');
  if (problems.length) {
    throw new Error('Invalid production configuration:\n - ' + problems.join('\n - '));
  }
}

module.exports = { config, assertProductionReady };
