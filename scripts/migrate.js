#!/usr/bin/env node
'use strict';
// Creates/updates the database tables (this also happens automatically on every start).
const { initDB, closeDB } = require('../src/db/connection');

initDB()
  .then(closeDB)
  .then(() => console.log('Database is up to date.'))
  .catch(err => { console.error('Migration failed:', err.message); process.exit(1); });
