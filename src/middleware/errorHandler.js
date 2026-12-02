'use strict';
const multer = require('multer');
const { config } = require('../config');

function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  let status = err.status || err.statusCode || 500;
  let message = err.message || 'Internal server error';

  if (err instanceof multer.MulterError) {
    status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    message = err.code === 'LIMIT_FILE_SIZE'
      ? `A file is larger than the ${config.storage.maxVideoMb} MB upload limit.`
      : err.code === 'LIMIT_UNEXPECTED_FILE' ? 'Too many files, or an unexpected file field.' : err.message;
  }

  if (status >= 500) {
    console.error('[Error]', err);
    if (config.isProduction) message = 'Something went wrong on our side. Please try again.';
  }
  res.status(status).json({ error: message });
}

module.exports = { errorHandler };
