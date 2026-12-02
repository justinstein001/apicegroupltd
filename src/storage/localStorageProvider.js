'use strict';
// Local disk storage — for development only. Render's disk is wiped on every deploy,
// so production must use Cloudinary.
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { config } = require('../config');

const UPLOAD_ROOT = path.join(process.cwd(), config.storage.uploadDir);

async function save(file, folder = 'general') {
  const dir = path.join(UPLOAD_ROOT, folder);
  await fs.promises.mkdir(dir, { recursive: true });
  const name = uuidv4() + file.ext;           // extension comes from the verified file type
  await fs.promises.copyFile(file.path, path.join(dir, name));
  return { url: '/uploads/' + folder + '/' + name, publicId: null, provider: 'local' };
}

async function remove({ url }) {
  if (!url || !url.startsWith('/uploads/')) return;
  const abs = path.join(UPLOAD_ROOT, url.slice('/uploads/'.length));
  if (abs.startsWith(UPLOAD_ROOT + path.sep)) await fs.promises.rm(abs, { force: true });   // never leave the upload folder
}

module.exports = { save, remove, UPLOAD_ROOT };
