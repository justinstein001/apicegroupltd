'use strict';
const { getPool } = require('../db/connection');
const storage = require('../storage');
const { responsive } = require('../utils/media');
const { HERO_MAX, SINGLE_SLOTS, HERO_FALLBACK, HERO_WIDTHS } = require('../utils/siteImages');

const MAX_DIMENSION = 2400;   // stored photos are never larger than this on their longest side

const SQL_ALL     = 'SELECT * FROM site_images ORDER BY slot_key ASC, display_order ASC, id ASC';
const SQL_SLOT    = 'SELECT * FROM site_images WHERE slot_key = ? ORDER BY display_order ASC, id ASC';
const SQL_ONE     = 'SELECT * FROM site_images WHERE id = ? AND slot_key = ?';
const SQL_STATS   = 'SELECT MAX(display_order) AS maxOrd, COUNT(*) AS total FROM site_images WHERE slot_key = ?';
const SQL_INSERT  = 'INSERT INTO site_images (slot_key, image_path, storage_provider, cloudinary_public_id, original_filename, display_order, is_active) VALUES (?,?,?,?,?,?,?)';
const SQL_REPLACE = 'UPDATE site_images SET image_path = ?, storage_provider = ?, cloudinary_public_id = ?, original_filename = ? WHERE id = ?';

const slotInfo = (key) => SINGLE_SLOTS.find(s => s.slot === key);

function shape(rows, { admin }) {
  const hero = rows
    .filter(r => r.slot_key === 'hero' && (admin || r.is_active))
    .map(r => ({ ...responsive(r, HERO_WIDTHS), active: Boolean(r.is_active) }));

  const singles = {};
  for (const s of SINGLE_SLOTS) {
    const row = rows.find(r => r.slot_key === s.slot);
    singles[s.slot] = row ? responsive(row, s.widths) : null;
  }
  const team = Object.fromEntries(Object.entries(singles).filter(([k]) => k.startsWith('team-')));
  return { hero, about: singles.about, team };
}

// Public: only active hero slides
async function publicImages(req, res, next) {
  try {
    const [rows] = await getPool().execute(SQL_ALL);
    res.set('Cache-Control', 'no-cache');   // always revalidate, so admin changes show on the next page load
    res.json(shape(rows, { admin: false }));
  } catch (err) { next(err); }
}

// Admin: everything, plus the information the dashboard needs
async function adminImages(req, res, next) {
  try {
    const [rows] = await getPool().execute(SQL_ALL);
    res.json({
      ...shape(rows, { admin: true }),
      heroMax: HERO_MAX,
      heroFallback: HERO_FALLBACK,
      slots: SINGLE_SLOTS.map(({ slot, title, fallback }) => ({ slot, title, fallback })),
    });
  } catch (err) { next(err); }
}

const saveOne = (file) => storage.save(file, 'site', { maxDimension: MAX_DIMENSION });

// ─── Hero slider ─────────────────────────────────────────────
async function addHero(req, res, next) {
  const files = req.files || [];
  const saved = [];
  let conn;
  try {
    if (!files.length) return res.status(422).json({ error: 'Choose at least one image to upload.' });
    const [[stats]] = await getPool().execute(SQL_STATS, ['hero']);
    if (Number(stats.total) + files.length > HERO_MAX) {
      return res.status(422).json({ error: `The slider can hold at most ${HERO_MAX} images (${Number(stats.total)} in use).` });
    }

    for (const file of files) saved.push({ file, ...(await saveOne(file)) });

    conn = await getPool().getConnection();
    await conn.beginTransaction();
    let order = (stats.maxOrd == null ? -1 : Number(stats.maxOrd)) + 1;
    for (const s of saved) await conn.execute(SQL_INSERT, ['hero', s.url, s.provider, s.publicId, s.file.originalname, order++, 1]);
    await conn.commit();
    res.status(201).json({ message: 'Images added to the slider' });
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    await storage.removeSaved(saved);
    next(err);
  } finally {
    if (conn) conn.release();
  }
}

async function findHero(req, res) {
  const [rows] = await getPool().execute(SQL_ONE, [Number(req.params.id), 'hero']);
  if (!rows[0]) { res.status(404).json({ error: 'Slider image not found' }); return null; }
  return rows[0];
}

// Replace one slide in place: same position, same record, old file removed.
async function replaceHero(req, res, next) {
  const saved = [];
  try {
    const row = await findHero(req, res);
    if (!row) return;
    const file = (req.files || [])[0];
    if (!file) return res.status(422).json({ error: 'Choose an image to upload.' });

    const s = await saveOne(file);
    saved.push(s);
    await getPool().execute(SQL_REPLACE, [s.url, s.provider, s.publicId, file.originalname, row.id]);
    await storage.remove(row);
    res.json({ message: 'Slider image replaced' });
  } catch (err) {
    await storage.removeSaved(saved);
    next(err);
  }
}

// Show/hide a slide, or move it earlier/later in the slider.
async function updateHero(req, res, next) {
  let conn;
  try {
    const row = await findHero(req, res);
    if (!row) return;
    const { active, move } = req.body || {};
    const db = getPool();

    if (typeof active === 'boolean') {
      await db.execute('UPDATE site_images SET is_active = ? WHERE id = ?', [active ? 1 : 0, row.id]);
    }
    if (move === 'up' || move === 'down') {
      const [rows] = await db.execute(SQL_SLOT, ['hero']);
      const from = rows.findIndex(r => r.id === row.id);
      const to = move === 'up' ? from - 1 : from + 1;
      if (to >= 0 && to < rows.length) {
        [rows[from], rows[to]] = [rows[to], rows[from]];
        conn = await db.getConnection();
        await conn.beginTransaction();
        for (let i = 0; i < rows.length; i++) await conn.execute('UPDATE site_images SET display_order = ? WHERE id = ?', [i, rows[i].id]);
        await conn.commit();
      }
    }
    if (typeof active !== 'boolean' && move !== 'up' && move !== 'down') {
      return res.status(422).json({ error: 'Nothing to update.' });
    }
    res.json({ message: 'Slider updated' });
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    next(err);
  } finally {
    if (conn) conn.release();
  }
}

async function deleteHero(req, res, next) {
  try {
    const row = await findHero(req, res);
    if (!row) return;
    await getPool().execute('DELETE FROM site_images WHERE id = ?', [row.id]);
    await storage.remove(row);
    res.json({ message: 'Slider image deleted' });
  } catch (err) { next(err); }
}

// ─── About image & team photos (one image per slot) ──────────
function validSlot(req, res) {
  if (slotInfo(req.params.slot)) return true;
  res.status(404).json({ error: 'Unknown image slot' });
  return false;
}

// Upload or replace: there is only ever one record per slot, so no duplicates build up.
async function putSlot(req, res, next) {
  const saved = [];
  try {
    if (!validSlot(req, res)) return;
    const file = (req.files || [])[0];
    if (!file) return res.status(422).json({ error: 'Choose an image to upload.' });
    const db = getPool();
    const [existing] = await db.execute(SQL_SLOT, [req.params.slot]);

    const s = await saveOne(file);
    saved.push(s);
    if (existing[0]) {
      await db.execute(SQL_REPLACE, [s.url, s.provider, s.publicId, file.originalname, existing[0].id]);
      for (const extra of existing.slice(1)) await db.execute('DELETE FROM site_images WHERE id = ?', [extra.id]);
      await Promise.all(existing.map(storage.remove));
    } else {
      await db.execute(SQL_INSERT, [req.params.slot, s.url, s.provider, s.publicId, file.originalname, 0, 1]);
    }
    res.json({ message: 'Image saved' });
  } catch (err) {
    await storage.removeSaved(saved);
    next(err);
  }
}

// Removing it makes the website show its built-in picture again.
async function deleteSlot(req, res, next) {
  try {
    if (!validSlot(req, res)) return;
    const db = getPool();
    const [rows] = await db.execute(SQL_SLOT, [req.params.slot]);
    if (!rows.length) return res.status(404).json({ error: 'No uploaded image to delete' });
    for (const r of rows) await db.execute('DELETE FROM site_images WHERE id = ?', [r.id]);
    await Promise.all(rows.map(storage.remove));
    res.json({ message: 'Image deleted' });
  } catch (err) { next(err); }
}

module.exports = { publicImages, adminImages, addHero, replaceHero, updateHero, deleteHero, putSlot, deleteSlot };
