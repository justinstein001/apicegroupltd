'use strict';
const bcrypt = require('bcryptjs');
const { getPool } = require('../db/connection');
const { config } = require('../config');
const { signToken } = require('../utils/token');

// Compared against when the email is unknown, so response time doesn't reveal valid emails.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    const [rows] = await getPool().execute('SELECT * FROM admins WHERE email = ? LIMIT 1', [email]);
    const admin = rows[0];
    const ok = await bcrypt.compare(password, admin ? admin.password_hash : DUMMY_HASH);
    if (!admin || !ok) return res.status(401).json({ error: 'Invalid email or password' });

    const profile = { id: admin.id, email: admin.email, name: admin.name };
    const token = signToken(profile, config.authSecret, config.tokenTtlSeconds);
    res.json({ message: 'Login successful', token, admin: profile });
  } catch (err) { next(err); }
}

// Tokens are stateless; the browser simply discards its copy.
function logout(req, res) { res.json({ message: 'Logged out' }); }

function me(req, res) {
  const { id, email, name } = req.admin;
  res.json({ admin: { id, email, name } });
}

module.exports = { login, logout, me };
