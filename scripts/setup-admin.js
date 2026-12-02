#!/usr/bin/env node
'use strict';
// Create the admin account, or reset its password:
//   ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-long-password' npm run setup-admin
const bcrypt = require('bcryptjs');
const { initDB, getPool, closeDB } = require('../src/db/connection');

async function main() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const name = process.env.ADMIN_NAME || 'Administrator';

  if (!email || password.length < 10) {
    console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 10 characters) in .env or on the command line.');
    process.exit(1);
  }

  await initDB();
  await getPool().execute(
    'INSERT INTO admins (email, password_hash, name) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), name = VALUES(name)',
    [email, await bcrypt.hash(password, 12), name]
  );
  console.log('Admin account ready for ' + email);
  await closeDB();
}

main().catch(err => { console.error('Failed to set up admin:', err.message); process.exit(1); });
