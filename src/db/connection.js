'use strict';
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const { config } = require('../config');
const seedProjects = require('./seedData');

let pool = null;
let usingMemory = false;

async function initDB() {
  const d = config.db;

  // Tests never touch a real database; local development falls back to memory when no DB is configured.
  if (config.isTest || !d.host) {
    if (config.isProduction) throw new Error('DB_HOST is not set — refusing to start without a database in production.');
    const { createMemoryPool } = require('./memoryPool');
    pool = createMemoryPool();
    usingMemory = true;
    if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {   // convenience for local development
      await pool.execute(
        'INSERT INTO admins (email, password_hash, name) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), name = VALUES(name)',
        [process.env.ADMIN_EMAIL.toLowerCase(), await bcrypt.hash(process.env.ADMIN_PASSWORD, 10), 'Administrator']
      );
    }
    if (!config.isTest) console.warn('[db] DB_HOST not set — using a temporary in-memory database (data is lost on restart).');
    return pool;
  }

  pool = mysql.createPool({
    host: d.host,
    port: d.port,
    database: d.name,
    user: d.user,
    password: d.password,
    ssl: d.ssl ? { rejectUnauthorized: d.sslRejectUnauthorized, ...(d.sslCa && { ca: d.sslCa }) } : undefined,
    waitForConnections: true,
    connectionLimit: 10,
    connectTimeout: 20000,
    enableKeepAlive: true,
    charset: 'utf8mb4',
  });

  const conn = await pool.getConnection();   // fail fast if credentials/SSL are wrong
  conn.release();
  console.log('[db] Connected to MySQL at ' + d.host);

  await runMigrations();
  await seedDefaultProjects();
  return pool;
}

async function runMigrations() {
  const run = (sql) => pool.execute(sql);

  await run(`CREATE TABLE IF NOT EXISTS admins (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    email         VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    name          VARCHAR(255),
    created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at    DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) CHARACTER SET utf8mb4`);

  await run(`CREATE TABLE IF NOT EXISTS projects (
    id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name           VARCHAR(255) NOT NULL,
    description    TEXT,
    cover_image_id INT UNSIGNED,
    category       VARCHAR(100) DEFAULT 'general',
    status         ENUM('active','archived') DEFAULT 'active',
    created_at     DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at     DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_status (status),
    INDEX idx_created (created_at)
  ) CHARACTER SET utf8mb4`);

  // Holds photos AND videos for a project (the type is derived from the file URL).
  await run(`CREATE TABLE IF NOT EXISTS project_images (
    id                   INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    project_id           INT UNSIGNED NOT NULL,
    image_path           VARCHAR(1024) NOT NULL,
    storage_provider     VARCHAR(50) NOT NULL DEFAULT 'local',
    cloudinary_public_id VARCHAR(512),
    original_filename    VARCHAR(512),
    display_order        INT UNSIGNED DEFAULT 0,
    created_at           DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    INDEX idx_project (project_id)
  ) CHARACTER SET utf8mb4`);

  await run(`CREATE TABLE IF NOT EXISTS service_images (
    id                   INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    service_key          VARCHAR(50) NOT NULL,
    image_path           VARCHAR(1024) NOT NULL,
    storage_provider     VARCHAR(50) NOT NULL DEFAULT 'local',
    cloudinary_public_id VARCHAR(512),
    original_filename    VARCHAR(512),
    display_order        INT NOT NULL DEFAULT 0,
    created_at           DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_service (service_key)
  ) CHARACTER SET utf8mb4`);

  // Hero slider images (many), About image and team photos (one per slot_key).
  await run(`CREATE TABLE IF NOT EXISTS site_images (
    id                   INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    slot_key             VARCHAR(50) NOT NULL,
    image_path           VARCHAR(1024) NOT NULL,
    storage_provider     VARCHAR(50) NOT NULL DEFAULT 'local',
    cloudinary_public_id VARCHAR(512),
    original_filename    VARCHAR(512),
    display_order        INT NOT NULL DEFAULT 0,
    is_active            TINYINT(1) NOT NULL DEFAULT 1,
    created_at           DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_slot (slot_key)
  ) CHARACTER SET utf8mb4`);

  await run(`CREATE TABLE IF NOT EXISTS contact_messages (
    id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name       VARCHAR(255) NOT NULL,
    email      VARCHAR(255) NOT NULL,
    phone      VARCHAR(50),
    subject    VARCHAR(255),
    message    TEXT NOT NULL,
    status     ENUM('unread','read','archived') DEFAULT 'unread',
    ip_address VARCHAR(50),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_status (status),
    INDEX idx_created (created_at)
  ) CHARACTER SET utf8mb4`);

  await run(`CREATE TABLE IF NOT EXISTS settings (
    name  VARCHAR(100) PRIMARY KEY,
    value VARCHAR(255)
  ) CHARACTER SET utf8mb4`);

  console.log('[db] Schema verified');
}

/**
 * First run only: load the six projects that used to be hard-coded in the website,
 * so the admin can manage them. Skipped if projects already exist or were seeded before.
 */
async function seedDefaultProjects() {
  const [flag] = await pool.execute("SELECT value FROM settings WHERE name = 'projects_seeded'");
  if (flag.length) return;

  const [existing] = await pool.execute('SELECT id FROM projects LIMIT 1');
  if (!existing.length) {
    for (const p of seedProjects) {
      const [proj] = await pool.execute('INSERT INTO projects (name, description, category) VALUES (?,?,?)', [p.name, p.description, p.category]);
      const [img] = await pool.execute(
        'INSERT INTO project_images (project_id, image_path, storage_provider, cloudinary_public_id, original_filename, display_order) VALUES (?,?,?,?,?,?)',
        [proj.insertId, p.image, 'local', null, p.image.split('/').pop(), 0]
      );
      await pool.execute('UPDATE projects SET cover_image_id = ? WHERE id = ?', [img.insertId, proj.insertId]);
    }
    console.log('[db] Loaded the original six projects');
  }
  await pool.execute("INSERT INTO settings (name, value) VALUES ('projects_seeded', '1')");
}

function getPool() {
  if (!pool) throw new Error('Database not initialised');
  return pool;
}

async function closeDB() {
  if (pool) await pool.end();
  pool = null;
}

module.exports = { initDB, getPool, closeDB, isMemory: () => usingMemory };
