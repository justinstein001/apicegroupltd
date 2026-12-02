'use strict';
const { getPool } = require('../db/connection');
const storage = require('../storage');
const { present } = require('../utils/media');
const { SERVICES, SERVICE_KEYS, MAX_PHOTOS_PER_SERVICE, MIN_PHOTOS_PER_SERVICE } = require('../utils/services');

const MAX_DIMENSION = 2400;   // stored photos are never larger than this on their longest side

const SQL_ALL = 'SELECT * FROM service_images ORDER BY service_key ASC, display_order ASC, id ASC';
const SQL_STATS = 'SELECT MAX(display_order) AS maxOrd, MIN(display_order) AS minOrd, COUNT(*) AS total FROM service_images WHERE service_key = ?';
const SQL_INSERT = 'INSERT INTO service_images (service_key, image_path, storage_provider, cloudinary_public_id, original_filename, display_order) VALUES (?,?,?,?,?,?)';

async function photosByService() {
  const [rows] = await getPool().execute(SQL_ALL);
  const out = Object.fromEntries(SERVICE_KEYS.map(k => [k, []]));
  for (const r of rows) if (out[r.service_key]) out[r.service_key].push(present(r));
  return out;
}

// Public: { services: { construction: [photo, ...], ... } }
async function publicServices(req, res, next) {
  try {
    const all = await photosByService();
    const services = Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v.slice(0, MAX_PHOTOS_PER_SERVICE)]));
    res.set('Cache-Control', 'no-cache');   // always revalidate, so admin changes show on the next visit
    res.json({ services });
  } catch (err) { next(err); }
}

// Admin: all services with titles and photos
async function adminServices(req, res, next) {
  try {
    const photos = await photosByService();
    res.json({
      maxPhotos: MAX_PHOTOS_PER_SERVICE,
      minPhotos: MIN_PHOTOS_PER_SERVICE,
      services: SERVICES.map(s => ({ key: s.key, title: s.title, media: photos[s.key] })),
    });
  } catch (err) { next(err); }
}

const validKey = (req, res) => {
  if (SERVICE_KEYS.includes(req.params.key)) return true;
  res.status(404).json({ error: 'Unknown service' });
  return false;
};

async function uploadServicePhotos(req, res, next) {
  if (!validKey(req, res)) return;
  const files = req.files || [];
  const saved = [];
  try {
    if (files.length === 0) return res.status(422).json({ error: 'Choose at least one photo to upload.' });
    const db = getPool();
    const key = req.params.key;
    const [[stats]] = await db.execute(SQL_STATS, [key]);
    if (Number(stats.total) + files.length > MAX_PHOTOS_PER_SERVICE) {
      return res.status(422).json({ error: `A service can have at most ${MAX_PHOTOS_PER_SERVICE} images (${Number(stats.total)} already uploaded).` });
    }

    for (const file of files) saved.push({ file, ...(await storage.save(file, 'services', { maxDimension: MAX_DIMENSION })) });
    let order = (stats.maxOrd == null ? -1 : Number(stats.maxOrd)) + 1;
    for (const s of saved) {
      await db.execute(SQL_INSERT, [key, s.url, s.provider, s.publicId, s.file.originalname, order++]);
    }
    res.status(201).json({ message: 'Photos uploaded' });
  } catch (err) {
    await storage.removeSaved(saved);
    next(err);
  }
}

async function findPhoto(req, res) {
  if (!validKey(req, res)) return null;
  const [rows] = await getPool().execute('SELECT * FROM service_images WHERE id = ? AND service_key = ?', [Number(req.params.id), req.params.key]);
  if (!rows[0]) { res.status(404).json({ error: 'Photo not found' }); return null; }
  return rows[0];
}

// Replace one image in place: same record and position, old file removed afterwards.
async function replaceServicePhoto(req, res, next) {
  const saved = [];
  try {
    const photo = await findPhoto(req, res);
    if (!photo) return;
    const file = (req.files || [])[0];
    if (!file) return res.status(422).json({ error: 'Choose an image to upload.' });

    const s = await storage.save(file, 'services', { maxDimension: MAX_DIMENSION });
    saved.push(s);
    await getPool().execute('UPDATE service_images SET image_path = ?, storage_provider = ?, cloudinary_public_id = ?, original_filename = ? WHERE id = ?',
      [s.url, s.provider, s.publicId, file.originalname, photo.id]);
    await storage.remove(photo);
    res.json({ message: 'Image replaced' });
  } catch (err) {
    await storage.removeSaved(saved);
    next(err);
  }
}

async function deleteServicePhoto(req, res, next) {
  try {
    const photo = await findPhoto(req, res);
    if (!photo) return;
    const [[stats]] = await getPool().execute(SQL_STATS, [req.params.key]);
    if (Number(stats.total) <= MIN_PHOTOS_PER_SERVICE) {
      return res.status(422).json({ error: 'Each service needs at least one image. Upload a replacement instead of deleting the last one.' });
    }
    await getPool().execute('DELETE FROM service_images WHERE id = ?', [photo.id]);
    await storage.remove(photo);
    res.json({ message: 'Photo deleted' });
  } catch (err) { next(err); }
}

// The first photo is the one shown on the service card.
async function makePrimary(req, res, next) {
  try {
    const photo = await findPhoto(req, res);
    if (!photo) return;
    const [[stats]] = await getPool().execute(SQL_STATS, [req.params.key]);
    await getPool().execute('UPDATE service_images SET display_order = ? WHERE id = ?', [(stats.minOrd == null ? 0 : Number(stats.minOrd)) - 1, photo.id]);
    res.json({ message: 'Main photo updated' });
  } catch (err) { next(err); }
}

module.exports = { publicServices, adminServices, uploadServicePhotos, replaceServicePhoto, deleteServicePhoto, makePrimary };
