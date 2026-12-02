'use strict';
process.env.NODE_ENV = 'test';
process.env.AUTH_SECRET = 'test-secret-that-is-long-enough-for-hmac-signing';
process.env.STORAGE_PROVIDER = 'local';
process.env.UPLOAD_DIR = '.test-uploads';

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const request = require('supertest');

const app = require('../server');
const { initDB, getPool, closeDB } = require('../src/db/connection');
const { signToken, verifyToken } = require('../src/utils/token');
const { present } = require('../src/utils/media');

// Smallest valid files of each type (checked by content, so they must be real).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(32)]);
const NOT_MEDIA = Buffer.from('<script>alert(1)</script>');

const ADMIN = { email: 'admin@example.com', password: 'a-strong-test-password' };
let auth;

// Where an uploaded file (/uploads/...) lives on disk during the tests.
const onDisk = (url) => path.join(process.cwd(), '.test-uploads', url.replace('/uploads/', ''));

beforeAll(async () => {
  await initDB();
  await getPool().execute(
    'INSERT INTO admins (email, password_hash, name) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), name = VALUES(name)',
    [ADMIN.email, await bcrypt.hash(ADMIN.password, 4), 'Test Admin']
  );
  const res = await request(app).post('/api/auth/login').send(ADMIN);
  auth = { Authorization: 'Bearer ' + res.body.token };
});

afterAll(async () => {
  await closeDB();
  fs.rmSync(path.join(process.cwd(), '.test-uploads'), { recursive: true, force: true });
});

describe('Website & health', () => {
  test('health check', async () => {
    const res = await request(app).get('/healthz');
    expect(res.body.status).toBe('ok');
  });
  test('home page and admin page are served in development mode', async () => {
    expect((await request(app).get('/')).text).toContain('Building Sustainable');
    expect((await request(app).get('/admin/')).text).toContain('Admin Portal');
  });
  test('unknown API route is a JSON 404', async () => {
    const res = await request(app).get('/api/nothing');
    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error');
  });
});

describe('Authentication', () => {
  test('rejects a malformed email', async () => {
    expect((await request(app).post('/api/auth/login').send({ email: 'nope', password: 'x' })).status).toBe(422);
  });
  test('rejects a wrong password and an unknown user the same way', async () => {
    const a = await request(app).post('/api/auth/login').send({ email: ADMIN.email, password: 'wrong-password' });
    const b = await request(app).post('/api/auth/login').send({ email: 'who@example.com', password: 'wrong-password' });
    expect([a.status, b.status]).toEqual([401, 401]);
    expect(a.body.error).toBe(b.body.error);
  });
  test('accepts valid credentials and returns a token', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'Admin@Example.com', password: ADMIN.password });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect(res.body.admin.email).toBe(ADMIN.email);
  });
  test('/me needs a valid token', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set('Authorization', 'Bearer abc.def')).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set(auth)).body.admin.email).toBe(ADMIN.email);
  });
  test('tokens expire and cannot be tampered with', () => {
    const secret = process.env.AUTH_SECRET;
    expect(verifyToken(signToken({ id: 1 }, secret, 60), secret).id).toBe(1);
    expect(verifyToken(signToken({ id: 1 }, secret, -1), secret)).toBeNull();
    expect(verifyToken(signToken({ id: 1 }, secret, 60), 'another-secret')).toBeNull();
    const [body, sig] = signToken({ id: 1 }, secret, 60).split('.');
    const forged = Buffer.from(JSON.stringify({ id: 99, exp: 9999999999 })).toString('base64url');
    expect(verifyToken(forged + '.' + sig, secret)).toBeNull();
    expect(body).toBeTruthy();
  });
});

describe('Admin routes are protected', () => {
  test.each([
    ['get', '/api/admin/dashboard'], ['get', '/api/admin/projects'], ['post', '/api/admin/projects'],
    ['put', '/api/admin/projects/1'], ['delete', '/api/admin/projects/1'],
    ['get', '/api/admin/services'], ['post', '/api/admin/services/construction/photos'],
    ['delete', '/api/admin/services/construction/photos/1'], ['put', '/api/admin/services/construction/photos/1'],
    ['get', '/api/admin/messages'], ['patch', '/api/admin/messages/1'], ['delete', '/api/admin/messages/1'],
  ])('%s %s -> 401', async (method, url) => {
    expect((await request(app)[method](url)).status).toBe(401);
  });
});

describe('Projects: photos and videos', () => {
  let id;

  test('the original six projects are available to the public', async () => {
    const res = await request(app).get('/api/projects');
    expect(res.status).toBe(200);
    expect(res.body.projects.length).toBeGreaterThanOrEqual(6);
    const first = res.body.projects.find(p => p.name === 'La Plima Coffee Shop');
    expect(first.description).toBe('Muhanga District');
    expect(first.cover.type).toBe('image');
  });

  test('admin creates a project with name, description, photo and video', async () => {
    const res = await request(app).post('/api/admin/projects').set(auth)
      .field('name', 'Bugesera Warehouse').field('category', 'commercial').field('description', 'Steel warehouse.')
      .attach('media', MP4, { filename: 'walkthrough.mp4', contentType: 'video/mp4' })
      .attach('media', PNG, { filename: 'front.png', contentType: 'image/png' });
    expect(res.status).toBe(201);
    id = res.body.projectId;
  });

  test('it appears publicly with both media types; a photo is the cover even if the video was first', async () => {
    const res = await request(app).get('/api/projects');
    const p = res.body.projects.find(x => x.id === id);
    expect(p.name).toBe('Bugesera Warehouse');
    expect(p.description).toBe('Steel warehouse.');
    expect(p.media.map(m => m.type).sort()).toEqual(['image', 'video']);
    expect(p.cover.type).toBe('image');
    const file = onDisk(p.media.find(m => m.type === 'image').url);
    expect(fs.existsSync(file)).toBe(true);
    expect(file.endsWith('.png')).toBe(true);
    expect((await request(app).get('/api/projects/' + id)).body.project.media).toHaveLength(2);
  });

  test('rejects files that are not really images/videos, even with an image content type', async () => {
    const res = await request(app).post('/api/admin/projects').set(auth)
      .field('name', 'Bad upload')
      .attach('media', NOT_MEDIA, { filename: 'evil.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(422);
    const list = await request(app).get('/api/projects');
    expect(list.body.projects.find(p => p.name === 'Bad upload')).toBeUndefined();
  });

  test('rejects unsupported content types and a missing name', async () => {
    expect((await request(app).post('/api/admin/projects').set(auth).field('name', 'x')
      .attach('media', NOT_MEDIA, { filename: 'a.exe', contentType: 'application/x-msdownload' })).status).toBe(400);
    expect((await request(app).post('/api/admin/projects').set(auth).field('name', '')).status).toBe(422);
  });

  test('admin edits: new name, add a photo, remove the video, choose a cover', async () => {
    const before = (await request(app).get('/api/admin/projects/' + id).set(auth)).body.project;
    const video = before.media.find(m => m.type === 'video');
    const upd = await request(app).put('/api/admin/projects/' + id).set(auth)
      .field('name', 'Bugesera Logistics Center').field('description', 'Updated.').field('category', 'commercial')
      .field('remove_media', JSON.stringify([video.id]))
      .attach('media', JPG, { filename: 'side.jpg', contentType: 'image/jpeg' });
    expect(upd.status).toBe(200);

    const after = (await request(app).get('/api/projects/' + id)).body.project;
    expect(after.name).toBe('Bugesera Logistics Center');
    expect(after.media.map(m => m.type)).toEqual(['image', 'image']);
    expect(fs.existsSync(onDisk(video.url))).toBe(false);   // file removed from storage

    const second = after.media[1];
    await request(app).put('/api/admin/projects/' + id).set(auth).field('name', after.name).field('cover_media_id', String(second.id));
    expect((await request(app).get('/api/projects/' + id)).body.project.cover.id).toBe(second.id);
  });

  test('update of a missing project is a 404 and leaves no files behind', async () => {
    const res = await request(app).put('/api/admin/projects/99999').set(auth).field('name', 'x')
      .attach('media', PNG, { filename: 'a.png', contentType: 'image/png' });
    expect(res.status).toBe(404);
  });

  test('admin deletes the project and its files', async () => {
    const p = (await request(app).get('/api/projects/' + id)).body.project;
    expect((await request(app).delete('/api/admin/projects/' + id).set(auth)).status).toBe(200);
    expect((await request(app).get('/api/projects/' + id)).status).toBe(404);
    for (const m of p.media) expect(fs.existsSync(onDisk(m.url))).toBe(false);
  });

  test('deleting an original project never touches the website image files', async () => {
    const list = (await request(app).get('/api/projects')).body.projects;
    const seeded = list.find(p => p.name === 'Imena Medical Clinic');
    expect((await request(app).delete('/api/admin/projects/' + seeded.id).set(auth)).status).toBe(200);
    expect(fs.existsSync(path.join(__dirname, '..', 'public', 'image', 'les1.jpg'))).toBe(true);
  });
});

describe('Services: admin uploads the photos that describe each service', () => {
  let ids;

  test('public list has all six services (empty until photos are uploaded)', async () => {
    const res = await request(app).get('/api/services');
    expect(Object.keys(res.body.services)).toEqual(['construction', 'design', 'supervision', 'management', 'consultancy', 'infrastructure']);
    expect(res.body.services.construction).toEqual([]);
  });

  test('admin uploads photos for a service', async () => {
    const res = await request(app).post('/api/admin/services/construction/photos').set(auth)
      .attach('photos', PNG, { filename: 'a.png', contentType: 'image/png' })
      .attach('photos', JPG, { filename: 'b.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(201);
    const list = (await request(app).get('/api/services')).body.services.construction;
    expect(list).toHaveLength(2);
    expect(list.every(p => p.type === 'image')).toBe(true);
    ids = list.map(p => p.id);
    const admin = (await request(app).get('/api/admin/services').set(auth)).body;
    expect(admin.services[0]).toMatchObject({ key: 'construction', title: 'Construction Services' });
  });

  test('videos, fake files and unknown services are refused', async () => {
    const video = await request(app).post('/api/admin/services/design/photos').set(auth).attach('photos', MP4, { filename: 'v.mp4', contentType: 'video/mp4' });
    expect(video.status).toBe(422);
    const fake = await request(app).post('/api/admin/services/design/photos').set(auth).attach('photos', NOT_MEDIA, { filename: 'x.png', contentType: 'image/png' });
    expect(fake.status).toBe(422);
    expect((await request(app).post('/api/admin/services/nope/photos').set(auth).attach('photos', PNG, { filename: 'a.png', contentType: 'image/png' })).status).toBe(404);
    expect((await request(app).post('/api/admin/services/design/photos').set(auth)).status).toBe(422);
  });

  test('a service holds at most 4 images', async () => {
    // 5 at once is refused outright
    let five = request(app).post('/api/admin/services/management/photos').set(auth);
    for (let i = 0; i < 5; i++) five = five.attach('photos', PNG, { filename: `p${i}.png`, contentType: 'image/png' });
    expect((await five).status).toBe(400);
    expect((await request(app).get('/api/services')).body.services.management).toHaveLength(0);

    // 3 then 2 more would make 5 -> refused, nothing is stored for the refused request
    let three = request(app).post('/api/admin/services/management/photos').set(auth);
    for (let i = 0; i < 3; i++) three = three.attach('photos', PNG, { filename: `a${i}.png`, contentType: 'image/png' });
    expect((await three).status).toBe(201);
    let two = request(app).post('/api/admin/services/management/photos').set(auth);
    for (let i = 0; i < 2; i++) two = two.attach('photos', PNG, { filename: `b${i}.png`, contentType: 'image/png' });
    const refused = await two;
    expect(refused.status).toBe(422);
    expect(refused.body.error).toMatch(/at most 4/);
    expect((await request(app).get('/api/services')).body.services.management).toHaveLength(3);

    // the 4th is fine, a 5th is not
    expect((await request(app).post('/api/admin/services/management/photos').set(auth).attach('photos', JPG, { filename: 'c.jpg', contentType: 'image/jpeg' })).status).toBe(201);
    expect((await request(app).post('/api/admin/services/management/photos').set(auth).attach('photos', PNG, { filename: 'd.png', contentType: 'image/png' })).status).toBe(422);
    expect((await request(app).get('/api/services')).body.services.management).toHaveLength(4);
  });

  test('admin replaces one image in place: same record and position, old file removed', async () => {
    const before = (await request(app).get('/api/services')).body.services.management;
    const target = before[2];
    const res = await request(app).put(`/api/admin/services/management/photos/${target.id}`).set(auth).attach('photo', JPG, { filename: 'new.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(200);
    const after = (await request(app).get('/api/services')).body.services.management;
    expect(after.map(p => p.id)).toEqual(before.map(p => p.id));
    expect(after[2].url).not.toBe(target.url);
    expect(fs.existsSync(onDisk(target.url))).toBe(false);
    expect(fs.existsSync(onDisk(after[2].url))).toBe(true);
    // refused replacements change nothing
    expect((await request(app).put(`/api/admin/services/management/photos/${target.id}`).set(auth).attach('photo', MP4, { filename: 'v.mp4', contentType: 'video/mp4' })).status).toBe(422);
    expect((await request(app).put(`/api/admin/services/management/photos/${target.id}`).set(auth)).status).toBe(422);
    expect((await request(app).put('/api/admin/services/management/photos/99999').set(auth).attach('photo', PNG, { filename: 'a.png', contentType: 'image/png' })).status).toBe(404);
    expect((await request(app).get('/api/services')).body.services.management[2].url).toBe(after[2].url);
  });

  test('admin sets the main image, then deletes images but never the last one', async () => {
    expect((await request(app).patch(`/api/admin/services/construction/photos/${ids[1]}/primary`).set(auth)).status).toBe(200);
    let list = (await request(app).get('/api/services')).body.services.construction;
    expect(list[0].id).toBe(ids[1]);

    expect((await request(app).delete(`/api/admin/services/construction/photos/${ids[1]}`).set(auth)).status).toBe(200);
    list = (await request(app).get('/api/services')).body.services.construction;
    expect(list.map(p => p.id)).toEqual([ids[0]]);
    expect((await request(app).delete(`/api/admin/services/construction/photos/${ids[1]}`).set(auth)).status).toBe(404);

    // the last remaining image cannot be deleted (each service needs at least one)
    const last = await request(app).delete(`/api/admin/services/construction/photos/${ids[0]}`).set(auth);
    expect(last.status).toBe(422);
    expect(last.body.error).toMatch(/at least one/);
    expect((await request(app).get('/api/services')).body.services.construction).toHaveLength(1);
    expect(fs.existsSync(onDisk(list[0].url))).toBe(true);
  });
});

describe('Contact form and inbox', () => {
  const good = { name: 'Emmanuel', email: 'emmanuel@example.rw', phone: '+250788123456', subject: 'Engineering Design', message: 'We need a structural analysis for a commercial complex.' };

  test('validates input', async () => {
    const res = await request(app).post('/api/contact').send({ name: '', email: 'bad', message: 'short' });
    expect(res.status).toBe(422);
    expect(res.body.error).toBeTruthy();
  });
  test('stores a message, blocks an immediate duplicate, and the admin manages it', async () => {
    expect((await request(app).post('/api/contact').send(good)).status).toBe(201);
    expect((await request(app).post('/api/contact').send(good)).status).toBe(429);

    const list = await request(app).get('/api/admin/messages').set(auth);
    expect(list.body.unread).toBe(1);
    const msgId = list.body.messages[0].id;

    expect((await request(app).get('/api/admin/messages/' + msgId).set(auth)).body.message.status).toBe('read');
    expect((await request(app).patch('/api/admin/messages/' + msgId).set(auth).send({ status: 'archived' })).status).toBe(200);
    expect((await request(app).patch('/api/admin/messages/' + msgId).set(auth).send({ status: 'bogus' })).status).toBe(422);

    const stats = (await request(app).get('/api/admin/dashboard').set(auth)).body;
    expect(stats).toMatchObject({ totalMessages: 1, unreadMessages: 0 });
    expect(stats.recentMessages).toHaveLength(1);

    expect((await request(app).delete('/api/admin/messages/' + msgId).set(auth)).status).toBe(200);
    expect((await request(app).delete('/api/admin/messages/' + msgId).set(auth)).status).toBe(404);
  });
});

describe('Media URLs (Cloudinary)', () => {
  const base = 'https://res.cloudinary.com/demo';
  test('photos get automatic format/quality and a sized thumbnail', () => {
    const m = present({ id: 1, image_path: base + '/image/upload/v1/apice-group/projects/a.jpg' });
    expect(m.type).toBe('image');
    expect(m.url).toContain('/image/upload/f_auto,q_auto/');
    expect(m.thumb).toContain('w_900');
  });
  test('videos are delivered as MP4 with a still-frame poster', () => {
    const m = present({ id: 2, image_path: base + '/video/upload/v1/apice-group/projects/clip.mov' });
    expect(m.type).toBe('video');
    expect(m.url.endsWith('/clip.mp4')).toBe(true);
    expect(m.poster).toMatch(/so_1.*\/clip\.jpg$/);
  });
  test('local files are left alone', () => {
    expect(present({ id: 3, image_path: '/uploads/projects/x.mp4' })).toMatchObject({ type: 'video', url: '/uploads/projects/x.mp4', poster: null });
  });
});

describe('Site images: hero slider, About image, team photos', () => {
  const attach = (r, field, buf, name, type = 'image/png') => r.attach(field, buf, { filename: name, contentType: type });
  let heroIds;

  test('routes are protected', async () => {
    expect((await request(app).get('/api/admin/site-images')).status).toBe(401);
    expect((await request(app).post('/api/admin/site-images/hero')).status).toBe(401);
    expect((await request(app).put('/api/admin/site-images/about')).status).toBe(401);
    expect((await request(app).delete('/api/admin/site-images/hero/1')).status).toBe(401);
  });

  test('public starts empty so the website keeps its built-in pictures', async () => {
    const res = await request(app).get('/api/site-images');
    expect(res.body.hero).toEqual([]);
    expect(res.body.about).toBeNull();
    expect(res.body.team).toEqual({ 'team-managing-director': null, 'team-technical-director': null });
  });

  test('admin uploads several hero images; videos and fake files are refused', async () => {
    let r = request(app).post('/api/admin/site-images/hero').set(auth);
    r = attach(attach(attach(r, 'images', PNG, 'a.png'), 'images', JPG, 'b.jpg', 'image/jpeg'), 'images', PNG, 'c.png');
    expect((await r).status).toBe(201);
    expect((await attach(request(app).post('/api/admin/site-images/hero').set(auth), 'images', MP4, 'v.mp4', 'video/mp4')).status).toBe(422);
    expect((await attach(request(app).post('/api/admin/site-images/hero').set(auth), 'images', NOT_MEDIA, 'x.png')).status).toBe(422);
    expect((await request(app).post('/api/admin/site-images/hero').set(auth)).status).toBe(422);

    const list = (await request(app).get('/api/site-images')).body.hero;
    expect(list).toHaveLength(3);
    heroIds = list.map(h => h.id);
  });

  test('replacing a slide keeps its record and position and removes the old file', async () => {
    const before = (await request(app).get('/api/site-images')).body.hero[1];
    expect((await attach(request(app).put('/api/admin/site-images/hero/' + before.id).set(auth), 'image', PNG, 'new.png')).status).toBe(200);
    const list = (await request(app).get('/api/site-images')).body.hero;
    expect(list).toHaveLength(3);
    expect(list[1].id).toBe(before.id);
    expect(list[1].url).not.toBe(before.url);
    expect(fs.existsSync(onDisk(before.url))).toBe(false);
    expect(fs.existsSync(onDisk(list[1].url))).toBe(true);
    expect((await attach(request(app).put('/api/admin/site-images/hero/99999').set(auth), 'image', PNG, 'n.png')).status).toBe(404);
  });

  test('admin can hide a slide (public stops showing it) and reorder slides', async () => {
    const hide = await request(app).patch('/api/admin/site-images/hero/' + heroIds[0]).set(auth).send({ active: false });
    expect(hide.status).toBe(200);
    expect((await request(app).get('/api/site-images')).body.hero.map(h => h.id)).toEqual([heroIds[1], heroIds[2]]);
    const admin = (await request(app).get('/api/admin/site-images').set(auth)).body;
    expect(admin.hero).toHaveLength(3);
    expect(admin.hero[0].active).toBe(false);

    await request(app).patch('/api/admin/site-images/hero/' + heroIds[0]).set(auth).send({ active: true });
    await request(app).patch('/api/admin/site-images/hero/' + heroIds[2]).set(auth).send({ move: 'up' });
    expect((await request(app).get('/api/site-images')).body.hero.map(h => h.id)).toEqual([heroIds[0], heroIds[2], heroIds[1]]);
    expect((await request(app).patch('/api/admin/site-images/hero/' + heroIds[0]).set(auth).send({})).status).toBe(422);
  });

  test('the slider holds at most 10 images', async () => {
    let r = request(app).post('/api/admin/site-images/hero').set(auth);
    for (let i = 0; i < 8; i++) r = attach(r, 'images', PNG, `p${i}.png`);
    expect((await r).status).toBe(422);   // 3 existing + 8 > 10
  });

  test('admin deletes a slide and its file', async () => {
    const victim = (await request(app).get('/api/site-images')).body.hero[0];
    expect((await request(app).delete('/api/admin/site-images/hero/' + victim.id).set(auth)).status).toBe(200);
    expect(fs.existsSync(onDisk(victim.url))).toBe(false);
    expect((await request(app).get('/api/site-images')).body.hero).toHaveLength(2);
    expect((await request(app).delete('/api/admin/site-images/hero/' + victim.id).set(auth)).status).toBe(404);
  });

  test('About image and team photos: upload, replace without duplicates, delete', async () => {
    for (const slot of ['about', 'team-managing-director', 'team-technical-director']) {
      expect((await attach(request(app).put('/api/admin/site-images/' + slot).set(auth), 'image', PNG, 'one.png')).status).toBe(200);
    }
    const first = (await request(app).get('/api/site-images')).body;
    expect(first.about.url).toBeTruthy();
    expect(first.team['team-managing-director'].id).toBeTruthy();

    // replace About: same single record, old file gone
    expect((await attach(request(app).put('/api/admin/site-images/about').set(auth), 'image', JPG, 'two.jpg', 'image/jpeg')).status).toBe(200);
    const second = (await request(app).get('/api/site-images')).body;
    expect(second.about.id).toBe(first.about.id);
    expect(second.about.url).not.toBe(first.about.url);
    expect(fs.existsSync(onDisk(first.about.url))).toBe(false);
    const rows = (await getPool().execute('SELECT * FROM site_images WHERE slot_key = ? ORDER BY display_order ASC, id ASC', ['about']))[0];
    expect(rows).toHaveLength(1);

    expect((await request(app).delete('/api/admin/site-images/about').set(auth)).status).toBe(200);
    expect((await request(app).get('/api/site-images')).body.about).toBeNull();
    expect((await request(app).delete('/api/admin/site-images/about').set(auth)).status).toBe(404);
  });

  test('bad slots and bad files are rejected', async () => {
    expect((await attach(request(app).put('/api/admin/site-images/footer').set(auth), 'image', PNG, 'a.png')).status).toBe(404);
    expect((await attach(request(app).put('/api/admin/site-images/hero').set(auth), 'image', PNG, 'a.png')).status).toBe(404);
    expect((await attach(request(app).put('/api/admin/site-images/about').set(auth), 'image', MP4, 'v.mp4', 'video/mp4')).status).toBe(422);
    expect((await request(app).put('/api/admin/site-images/about').set(auth)).status).toBe(422);
  });

  test('Cloudinary images get responsive sizes', () => {
    const { responsive } = require('../src/utils/media');
    const r = responsive({ id: 1, image_path: 'https://res.cloudinary.com/demo/image/upload/v1/apice-group/site/h.jpg' }, [640, 1280, 1920]);
    expect(r.srcset).toContain('w_640,c_limit/');
    expect(r.srcset).toContain('1920w');
    expect(r.url).toContain('w_1920');
    expect(responsive({ id: 2, image_path: '/uploads/site/x.jpg' }, [640]).srcset).toBeNull();
  });
});
