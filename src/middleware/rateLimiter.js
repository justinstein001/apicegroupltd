'use strict';
const rateLimit = require('express-rate-limit');

const make = (windowMs, max, error) => rateLimit({
  windowMs, max, standardHeaders: true, legacyHeaders: false,
  ...(error && { message: { error } }),
});

const contactLimiter = make(15 * 60 * 1000, 5, 'Too many contact submissions. Please try again in 15 minutes.');
const authLimiter    = make(15 * 60 * 1000, 10, 'Too many login attempts. Please try again later.');
const apiLimiter     = make(60 * 1000, 240);

module.exports = { contactLimiter, authLimiter, apiLimiter };
