'use strict';
const { config } = require('../config');
const { verifyToken } = require('../utils/token');

function adminFromRequest(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  return verifyToken(token, config.authSecret);
}

function requireAdmin(req, res, next) {
  const admin = adminFromRequest(req);
  if (!admin) return res.status(401).json({ error: 'Authentication required' });
  req.admin = admin;
  next();
}

module.exports = { requireAdmin, adminFromRequest };
