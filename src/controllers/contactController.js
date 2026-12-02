'use strict';
const { getPool } = require('../db/connection');

const STATUSES = ['unread', 'read', 'archived'];

async function submitContact(req, res, next) {
  try {
    const db = getPool();
    const { name, email, phone, subject, message } = req.body;

    // Ignore accidental double-submits: same email + message within 5 minutes.
    const [recent] = await db.execute(
      'SELECT id FROM contact_messages WHERE email = ? AND message = ? AND created_at > DATE_SUB(NOW(), INTERVAL 5 MINUTE)',
      [email, message]
    );
    if (recent.length) return res.status(429).json({ error: 'Duplicate submission detected. Please wait before sending again.' });

    await db.execute(
      'INSERT INTO contact_messages (name, email, phone, subject, message, ip_address) VALUES (?,?,?,?,?,?)',
      [name.trim(), email.trim(), phone ? phone.trim() : null, subject ? subject.trim() : null, message.trim(), req.ip || null]
    );
    res.status(201).json({ message: 'Your message has been received. We will contact you soon.' });
  } catch (err) { next(err); }
}

async function listMessages(req, res, next) {
  try {
    const db = getPool();
    const status = req.query.status;
    const [messages] = STATUSES.includes(status)
      ? await db.execute('SELECT * FROM contact_messages WHERE status = ? ORDER BY created_at DESC, id DESC', [status])
      : await db.execute('SELECT * FROM contact_messages ORDER BY created_at DESC, id DESC');
    const [[{ n }]] = await db.execute("SELECT COUNT(*) AS n FROM contact_messages WHERE status = 'unread'");
    res.json({ messages, unread: Number(n) });
  } catch (err) { next(err); }
}

async function getMessage(req, res, next) {
  try {
    const db = getPool();
    const [rows] = await db.execute('SELECT * FROM contact_messages WHERE id = ?', [Number(req.params.id)]);
    const msg = rows[0];
    if (!msg) return res.status(404).json({ error: 'Message not found' });
    if (msg.status === 'unread') {
      await db.execute('UPDATE contact_messages SET status = ? WHERE id = ?', ['read', msg.id]);
      msg.status = 'read';
    }
    res.json({ message: msg });
  } catch (err) { next(err); }
}

async function updateMessage(req, res, next) {
  try {
    const { status } = req.body;
    if (!STATUSES.includes(status)) return res.status(422).json({ error: 'Invalid status value' });
    const [result] = await getPool().execute('UPDATE contact_messages SET status = ? WHERE id = ?', [status, Number(req.params.id)]);
    if (result.affectedRows === 0) return res.status(404).json({ error: 'Message not found' });
    res.json({ message: 'Status updated' });
  } catch (err) { next(err); }
}

async function deleteMessage(req, res, next) {
  try {
    const [result] = await getPool().execute('DELETE FROM contact_messages WHERE id = ?', [Number(req.params.id)]);
    if (result.affectedRows === 0) return res.status(404).json({ error: 'Message not found' });
    res.json({ message: 'Message deleted' });
  } catch (err) { next(err); }
}

async function getDashboardStats(req, res, next) {
  try {
    const db = getPool();
    const count = async (sql) => Number((await db.execute(sql))[0][0].n);
    const [recentMessages] = await db.execute('SELECT id, name, email, subject, status, created_at FROM contact_messages ORDER BY created_at DESC, id DESC LIMIT 5');
    res.json({
      totalProjects:  await count("SELECT COUNT(*) AS n FROM projects WHERE status = 'active'"),
      totalMedia:     await count('SELECT COUNT(*) AS n FROM project_images'),
      totalMessages:  await count('SELECT COUNT(*) AS n FROM contact_messages'),
      unreadMessages: await count("SELECT COUNT(*) AS n FROM contact_messages WHERE status = 'unread'"),
      recentMessages,
    });
  } catch (err) { next(err); }
}

module.exports = { submitContact, listMessages, getMessage, updateMessage, deleteMessage, getDashboardStats };
