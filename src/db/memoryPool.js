'use strict';
// A small in-memory stand-in for MySQL, used for automated tests and for local
// development when no database is configured. It understands exactly the SQL
// statements the application issues (anything else throws, so drift is caught by tests).
const seedProjects = require('./seedData');

function createMemoryPool() {
  const db = {
    admins: [], projects: [], project_images: [], service_images: [], site_images: [], contact_messages: [],
    next: { admins: 1, projects: 1, project_images: 1, service_images: 1, site_images: 1, contact_messages: 1 },
  };
  const now = () => new Date();
  const insert = (table, row) => { const id = db.next[table]++; db[table].push({ id, ...row }); return [{ insertId: id, affectedRows: 1 }]; };
  const byId = (table, id) => db[table].find(r => r.id === Number(id));
  const removeWhere = (table, pred) => {
    const before = db[table].length;
    db[table] = db[table].filter(r => !pred(r));
    return [{ affectedRows: before - db[table].length }];
  };
  const clone = (rows) => rows.map(r => ({ ...r }));
  const byDateDesc = (a, b) => (b.created_at - a.created_at) || (b.id - a.id);
  const byOrder = (a, b) => (a.display_order - b.display_order) || (a.id - b.id);

  // Seed the original six projects.
  for (const p of seedProjects) {
    const [{ insertId: pid }] = insert('projects', { name: p.name, description: p.description, category: p.category, cover_image_id: null, status: 'active', created_at: now(), updated_at: now() });
    const [{ insertId: iid }] = insert('project_images', { project_id: pid, image_path: p.image, storage_provider: 'local', cloudinary_public_id: null, original_filename: p.image.split('/').pop(), display_order: 0, created_at: now() });
    byId('projects', pid).cover_image_id = iid;
  }

  const handlers = {
    // admins
    'select * from admins where email = ? limit 1': ([email]) => [clone(db.admins.filter(a => a.email === email))],
    'insert into admins (email, password_hash, name) values (?, ?, ?) on duplicate key update password_hash = values(password_hash), name = values(name)':
      ([email, password_hash, name]) => {
        const existing = db.admins.find(a => a.email === email);
        if (existing) { Object.assign(existing, { password_hash, name }); return [{ insertId: existing.id, affectedRows: 2 }]; }
        return insert('admins', { email, password_hash, name, created_at: now() });
      },

    // projects
    "select * from projects where status = 'active' order by created_at desc, id desc": () => [clone(db.projects.filter(p => p.status === 'active').sort(byDateDesc))],
    'select * from projects order by created_at desc, id desc': () => [clone([...db.projects].sort(byDateDesc))],
    'select * from projects where id = ?': ([id]) => [clone(db.projects.filter(p => p.id === Number(id)))],
    'insert into projects (name, description, category) values (?,?,?)': ([name, description, category]) =>
      insert('projects', { name, description, category: category || 'general', cover_image_id: null, status: 'active', created_at: now(), updated_at: now() }),
    'update projects set name = ?, description = ?, category = ? where id = ?': ([name, description, category, id]) => {
      const p = byId('projects', id); if (p) Object.assign(p, { name, description, category, updated_at: now() });
      return [{ affectedRows: p ? 1 : 0 }];
    },
    'update projects set cover_image_id = ? where id = ?': ([cover, id]) => {
      const p = byId('projects', id); if (p) p.cover_image_id = cover;
      return [{ affectedRows: p ? 1 : 0 }];
    },
    'delete from projects where id = ?': ([id]) => {
      db.project_images = db.project_images.filter(i => i.project_id !== Number(id));
      return removeWhere('projects', p => p.id === Number(id));
    },

    // project media
    'select * from project_images order by project_id asc, display_order asc, id asc': () =>
      [clone([...db.project_images].sort((a, b) => (a.project_id - b.project_id) || byOrder(a, b)))],
    'select * from project_images where project_id = ? order by display_order asc, id asc': ([pid]) =>
      [clone(db.project_images.filter(i => i.project_id === Number(pid)).sort(byOrder))],
    'select max(display_order) as maxord from project_images where project_id = ?': ([pid]) => {
      const orders = db.project_images.filter(i => i.project_id === Number(pid)).map(i => i.display_order);
      return [[{ maxOrd: orders.length ? Math.max(...orders) : null }]];
    },
    'insert into project_images (project_id, image_path, storage_provider, cloudinary_public_id, original_filename, display_order) values (?,?,?,?,?,?)':
      ([project_id, image_path, storage_provider, cloudinary_public_id, original_filename, display_order]) =>
        insert('project_images', { project_id: Number(project_id), image_path, storage_provider, cloudinary_public_id, original_filename, display_order: Number(display_order), created_at: now() }),
    'delete from project_images where id = ?': ([id]) => removeWhere('project_images', i => i.id === Number(id)),

    // service photos
    'select * from service_images order by service_key asc, display_order asc, id asc': () =>
      [clone([...db.service_images].sort((a, b) => a.service_key.localeCompare(b.service_key) || byOrder(a, b)))],
    'select * from service_images where id = ? and service_key = ?': ([id, key]) =>
      [clone(db.service_images.filter(i => i.id === Number(id) && i.service_key === key))],
    'select max(display_order) as maxord, min(display_order) as minord, count(*) as total from service_images where service_key = ?': ([key]) => {
      const rows = db.service_images.filter(i => i.service_key === key).map(i => i.display_order);
      return [[{ maxOrd: rows.length ? Math.max(...rows) : null, minOrd: rows.length ? Math.min(...rows) : null, total: rows.length }]];
    },
    'insert into service_images (service_key, image_path, storage_provider, cloudinary_public_id, original_filename, display_order) values (?,?,?,?,?,?)':
      ([service_key, image_path, storage_provider, cloudinary_public_id, original_filename, display_order]) =>
        insert('service_images', { service_key, image_path, storage_provider, cloudinary_public_id, original_filename, display_order: Number(display_order), created_at: now() }),
    'update service_images set image_path = ?, storage_provider = ?, cloudinary_public_id = ?, original_filename = ? where id = ?':
      ([image_path, storage_provider, cloudinary_public_id, original_filename, id]) => {
        const r = byId('service_images', id); if (r) Object.assign(r, { image_path, storage_provider, cloudinary_public_id, original_filename });
        return [{ affectedRows: r ? 1 : 0 }];
      },
    'update service_images set display_order = ? where id = ?': ([order, id]) => {
      const r = byId('service_images', id); if (r) r.display_order = Number(order);
      return [{ affectedRows: r ? 1 : 0 }];
    },
    'delete from service_images where id = ?': ([id]) => removeWhere('service_images', i => i.id === Number(id)),

    // site images (hero slider, about, team)
    'select * from site_images order by slot_key asc, display_order asc, id asc': () =>
      [clone([...db.site_images].sort((a, b) => a.slot_key.localeCompare(b.slot_key) || byOrder(a, b)))],
    'select * from site_images where slot_key = ? order by display_order asc, id asc': ([key]) =>
      [clone(db.site_images.filter(i => i.slot_key === key).sort(byOrder))],
    'select * from site_images where id = ? and slot_key = ?': ([id, key]) =>
      [clone(db.site_images.filter(i => i.id === Number(id) && i.slot_key === key))],
    'select max(display_order) as maxord, count(*) as total from site_images where slot_key = ?': ([key]) => {
      const rows = db.site_images.filter(i => i.slot_key === key).map(i => i.display_order);
      return [[{ maxOrd: rows.length ? Math.max(...rows) : null, total: rows.length }]];
    },
    'insert into site_images (slot_key, image_path, storage_provider, cloudinary_public_id, original_filename, display_order, is_active) values (?,?,?,?,?,?,?)':
      ([slot_key, image_path, storage_provider, cloudinary_public_id, original_filename, display_order, is_active]) =>
        insert('site_images', { slot_key, image_path, storage_provider, cloudinary_public_id, original_filename, display_order: Number(display_order), is_active: Number(is_active), created_at: now() }),
    'update site_images set image_path = ?, storage_provider = ?, cloudinary_public_id = ?, original_filename = ? where id = ?':
      ([image_path, storage_provider, cloudinary_public_id, original_filename, id]) => {
        const r = byId('site_images', id); if (r) Object.assign(r, { image_path, storage_provider, cloudinary_public_id, original_filename });
        return [{ affectedRows: r ? 1 : 0 }];
      },
    'update site_images set is_active = ? where id = ?': ([active, id]) => {
      const r = byId('site_images', id); if (r) r.is_active = Number(active);
      return [{ affectedRows: r ? 1 : 0 }];
    },
    'update site_images set display_order = ? where id = ?': ([order, id]) => {
      const r = byId('site_images', id); if (r) r.display_order = Number(order);
      return [{ affectedRows: r ? 1 : 0 }];
    },
    'delete from site_images where id = ?': ([id]) => removeWhere('site_images', i => i.id === Number(id)),

    // contact messages
    'select id from contact_messages where email = ? and message = ? and created_at > date_sub(now(), interval 5 minute)': ([email, message]) =>
      [clone(db.contact_messages.filter(m => m.email === email && m.message === message && now() - m.created_at < 5 * 60 * 1000))],
    'insert into contact_messages (name, email, phone, subject, message, ip_address) values (?,?,?,?,?,?)':
      ([name, email, phone, subject, message, ip_address]) =>
        insert('contact_messages', { name, email, phone, subject, message, ip_address, status: 'unread', created_at: now() }),
    'select * from contact_messages order by created_at desc, id desc': () => [clone([...db.contact_messages].sort(byDateDesc))],
    'select * from contact_messages where status = ? order by created_at desc, id desc': ([s]) =>
      [clone(db.contact_messages.filter(m => m.status === s).sort(byDateDesc))],
    'select * from contact_messages where id = ?': ([id]) => [clone(db.contact_messages.filter(m => m.id === Number(id)))],
    'update contact_messages set status = ? where id = ?': ([status, id]) => {
      const m = byId('contact_messages', id); if (m) m.status = status;
      return [{ affectedRows: m ? 1 : 0 }];
    },
    'delete from contact_messages where id = ?': ([id]) => removeWhere('contact_messages', m => m.id === Number(id)),
    'select id, name, email, subject, status, created_at from contact_messages order by created_at desc, id desc limit 5': () =>
      [clone([...db.contact_messages].sort(byDateDesc).slice(0, 5))],

    // dashboard counts
    "select count(*) as n from projects where status = 'active'": () => [[{ n: db.projects.filter(p => p.status === 'active').length }]],
    'select count(*) as n from project_images': () => [[{ n: db.project_images.length }]],
    'select count(*) as n from contact_messages': () => [[{ n: db.contact_messages.length }]],
    "select count(*) as n from contact_messages where status = 'unread'": () => [[{ n: db.contact_messages.filter(m => m.status === 'unread').length }]],
  };

  const normalise = (sql) => sql.replace(/\s+/g, ' ').trim().toLowerCase();

  async function execute(sql, params = []) {
    const handler = handlers[normalise(sql)];
    if (!handler) throw new Error('memoryPool: unsupported SQL: ' + normalise(sql));
    return handler(params);
  }

  return {
    execute,
    async getConnection() {
      return { execute, async beginTransaction() {}, async commit() {}, async rollback() {}, release() {} };
    },
    async end() {},
  };
}

module.exports = { createMemoryPool };
