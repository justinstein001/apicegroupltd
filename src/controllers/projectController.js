'use strict';
const { getPool } = require('../db/connection');
const storage = require('../storage');
const { present, pickCover } = require('../utils/media');

const SQL_ACTIVE = "SELECT * FROM projects WHERE status = 'active' ORDER BY created_at DESC, id DESC";
const SQL_ALL    = 'SELECT * FROM projects ORDER BY created_at DESC, id DESC';
const SQL_MEDIA  = 'SELECT * FROM project_images ORDER BY project_id ASC, display_order ASC, id ASC';
const SQL_INSERT_MEDIA = 'INSERT INTO project_images (project_id, image_path, storage_provider, cloudinary_public_id, original_filename, display_order) VALUES (?,?,?,?,?,?)';

/** Shape a project + its media rows for the browser. */
function shape(project, rows) {
  const media = rows.map(present);
  const cover = pickCover(media, project.cover_image_id);
  return {
    id: project.id,
    name: project.name,
    description: project.description || '',
    category: project.category || 'general',
    status: project.status,
    created_at: project.created_at,
    cover_image_id: cover ? cover.id : null,
    cover,
    media,
    media_count: media.length,
  };
}

async function loadProjects(activeOnly) {
  const db = getPool();
  const [projects] = await db.execute(activeOnly ? SQL_ACTIVE : SQL_ALL);
  const [media] = await db.execute(SQL_MEDIA);
  const grouped = new Map();
  for (const m of media) {
    if (!grouped.has(m.project_id)) grouped.set(m.project_id, []);
    grouped.get(m.project_id).push(m);
  }
  return projects.map(p => shape(p, grouped.get(p.id) || []));
}

async function loadProject(id, activeOnly) {
  const db = getPool();
  const [rows] = await db.execute('SELECT * FROM projects WHERE id = ?', [id]);
  const project = rows[0];
  if (!project || (activeOnly && project.status !== 'active')) return null;
  const [media] = await db.execute('SELECT * FROM project_images WHERE project_id = ? ORDER BY display_order ASC, id ASC', [id]);
  return shape(project, media);
}

const listProjects      = (req, res, next) => loadProjects(true).then(projects => res.json({ projects })).catch(next);
const adminListProjects = (req, res, next) => loadProjects(false).then(projects => res.json({ projects })).catch(next);

const getProject = (req, res, next) =>
  loadProject(Number(req.params.id), true)
    .then(project => project ? res.json({ project }) : res.status(404).json({ error: 'Project not found' }))
    .catch(next);

const adminGetProject = (req, res, next) =>
  loadProject(Number(req.params.id), false)
    .then(project => project ? res.json({ project }) : res.status(404).json({ error: 'Project not found' }))
    .catch(next);

// ─── Create ──────────────────────────────────────────────────
async function createProject(req, res, next) {
  const files = req.files || [];
  const saved = [];
  let conn;
  try {
    // 1. Upload media first, so no database transaction is held open during slow uploads.
    for (const file of files) saved.push({ file, ...(await storage.save(file, 'projects')) });

    // 2. Write the project and its media atomically.
    conn = await getPool().getConnection();
    await conn.beginTransaction();
    const { name, description, category } = req.body;
    const [proj] = await conn.execute('INSERT INTO projects (name, description, category) VALUES (?,?,?)',
      [name.trim(), description ? description.trim() : null, category || 'general']);
    const projectId = proj.insertId;

    const inserted = [];
    for (let i = 0; i < saved.length; i++) {
      const s = saved[i];
      const [row] = await conn.execute(SQL_INSERT_MEDIA, [projectId, s.url, s.provider, s.publicId, s.file.originalname, i]);
      inserted.push({ id: row.insertId, type: s.file.kind });
    }
    const cover = pickCover(inserted, null);
    if (cover) await conn.execute('UPDATE projects SET cover_image_id = ? WHERE id = ?', [cover.id, projectId]);

    await conn.commit();
    res.status(201).json({ message: 'Project created', projectId });
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    await storage.removeSaved(saved);
    next(err);
  } finally {
    if (conn) conn.release();
  }
}

// ─── Update ──────────────────────────────────────────────────
async function updateProject(req, res, next) {
  const id = Number(req.params.id);
  const files = req.files || [];
  const saved = [];
  let conn;
  try {
    const db = getPool();
    const [found] = await db.execute('SELECT * FROM projects WHERE id = ?', [id]);
    const existing = found[0];
    if (!existing) return res.status(404).json({ error: 'Project not found' });
    const [currentMedia] = await db.execute('SELECT * FROM project_images WHERE project_id = ? ORDER BY display_order ASC, id ASC', [id]);

    let removeIds = [];
    try { removeIds = JSON.parse(req.body.remove_media || '[]').map(Number); } catch (e) { removeIds = []; }
    const toRemove = currentMedia.filter(m => removeIds.includes(m.id));
    const kept = currentMedia.filter(m => !removeIds.includes(m.id));

    for (const file of files) saved.push({ file, ...(await storage.save(file, 'projects')) });

    conn = await db.getConnection();
    await conn.beginTransaction();
    const { name, description, category, cover_media_id } = req.body;
    await conn.execute('UPDATE projects SET name = ?, description = ?, category = ? WHERE id = ?', [
      name.trim(),
      description != null ? description.trim() : existing.description,
      category || existing.category,
      id,
    ]);

    for (const m of toRemove) await conn.execute('DELETE FROM project_images WHERE id = ?', [m.id]);

    const [[{ maxOrd }]] = await conn.execute('SELECT MAX(display_order) AS maxOrd FROM project_images WHERE project_id = ?', [id]);
    let order = (maxOrd == null ? -1 : Number(maxOrd)) + 1;
    const added = [];
    for (const s of saved) {
      const [row] = await conn.execute(SQL_INSERT_MEDIA, [id, s.url, s.provider, s.publicId, s.file.originalname, order++]);
      added.push({ id: row.insertId, type: s.file.kind });
    }

    const remaining = [...kept.map(present), ...added];
    const wanted = cover_media_id ? Number(cover_media_id) : existing.cover_image_id;
    const cover = pickCover(remaining, wanted);
    await conn.execute('UPDATE projects SET cover_image_id = ? WHERE id = ?', [cover ? cover.id : null, id]);

    await conn.commit();
    await Promise.all(toRemove.map(storage.remove));   // only after the database change succeeded
    res.json({ message: 'Project updated' });
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    await storage.removeSaved(saved);
    next(err);
  } finally {
    if (conn) conn.release();
  }
}

// ─── Delete ──────────────────────────────────────────────────
async function deleteProject(req, res, next) {
  try {
    const db = getPool();
    const id = Number(req.params.id);
    const [found] = await db.execute('SELECT * FROM projects WHERE id = ?', [id]);
    if (!found[0]) return res.status(404).json({ error: 'Project not found' });
    const [media] = await db.execute('SELECT * FROM project_images WHERE project_id = ? ORDER BY display_order ASC, id ASC', [id]);

    await db.execute('DELETE FROM projects WHERE id = ?', [id]);   // media rows cascade
    await Promise.all(media.map(storage.remove));
    res.json({ message: 'Project deleted' });
  } catch (err) { next(err); }
}

module.exports = { listProjects, getProject, adminListProjects, adminGetProject, createProject, updateProject, deleteProject };
