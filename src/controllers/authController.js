
'use strict';

const bcrypt = require('bcryptjs');
const { getPool } = require('../db/connection');
const { config } = require('../config');
const { signToken } = require('../utils/token');

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

async function login(req, res, next) {
  try {
    const { email, password } = req.body;

    const [rows] = await getPool().execute(
      'SELECT * FROM admins WHERE email = ? LIMIT 1',
      [email]
    );

    const admin = rows[0];
    const ok = await bcrypt.compare(
      typeof password === 'string' ? password : '',
      admin ? admin.password_hash : DUMMY_HASH
    );

    if (!admin || !ok) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const profile = {
      id: admin.id,
      email: admin.email,
      name: admin.name
    };

    const token = signToken(profile, config.authSecret, config.tokenTtlSeconds);

    res.json({ message: 'Login successful', token, admin: profile });
  } catch (err) {
    next(err);
  }
}

async function changePassword(req, res, next) {
  try {
    const { currentPassword, newPassword } = req.body || {};

    if (typeof currentPassword !== 'string' || !currentPassword) {
      return res.status(400).json({ error: 'Enter your current password.' });
    }

    if (typeof newPassword !== 'string' || newPassword.length < 12) {
      return res.status(400).json({
        error: 'New password must contain at least 12 characters.'
      });
    }

    if (Buffer.byteLength(newPassword, 'utf8') > 72) {
      return res.status(400).json({
        error: 'New password must not exceed 72 UTF-8 bytes.'
      });
    }

    if (currentPassword === newPassword) {
      return res.status(400).json({
        error: 'Choose a password different from your current password.'
      });
    }

    const [rows] = await getPool().execute(
      'SELECT id, password_hash FROM admins WHERE id = ? LIMIT 1',
      [req.admin.id]
    );

    const admin = rows[0];

    if (!admin) {
      return res.status(404).json({ error: 'Administrator account not found.' });
    }

    const valid = await bcrypt.compare(currentPassword, admin.password_hash);

    if (!valid) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);

    await getPool().execute(
      'UPDATE admins SET password_hash = ? WHERE id = ?',
      [passwordHash, req.admin.id]
    );

    res.json({ message: 'Password changed successfully.' });
  } catch (err) {
    next(err);
  }
}

function logout(req, res) {
  res.json({ message: 'Logged out' });
}

function me(req, res) {
  const { id, email, name } = req.admin;
  res.json({ admin: { id, email, name } });
}

module.exports = {
  login,
  changePassword,
  logout,
  me
};
