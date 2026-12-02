'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const multer = require('multer');
const { config } = require('../config');

const TMP_DIR = path.join(os.tmpdir(), 'apice-uploads');
fs.mkdirSync(TMP_DIR, { recursive: true });

const MAX_IMAGE = config.storage.maxImageMb * 1024 * 1024;
const MAX_VIDEO = config.storage.maxVideoMb * 1024 * 1024;

const ALLOWED_MIME = [
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'video/mp4', 'video/quicktime', 'video/webm',
];

// Files are streamed to a temp folder (not held in memory) so large videos are safe.
const multerUpload = multer({
  storage: multer.diskStorage({ destination: TMP_DIR }),
  limits: { fileSize: MAX_VIDEO, files: 20 },
  fileFilter(req, file, cb) {
    if (ALLOWED_MIME.includes(file.mimetype)) return cb(null, true);
    const err = new Error('Unsupported file type. Use JPG, PNG, WEBP, GIF, MP4, MOV or WEBM.');
    err.status = 400;
    cb(err);
  },
});

/** Identify a file by its real content (magic bytes), not by what the browser claims. */
function sniff(filePath) {
  const fd = fs.openSync(filePath, 'r');
  const b = Buffer.alloc(16);
  fs.readSync(fd, b, 0, 16, 0);
  fs.closeSync(fd);
  const ascii = (s, e) => b.toString('latin1', s, e);
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { kind: 'image', ext: '.jpg' };
  if (ascii(0, 8) === '\x89PNG\r\n\x1a\n') return { kind: 'image', ext: '.png' };
  if (ascii(0, 4) === 'GIF8') return { kind: 'image', ext: '.gif' };
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { kind: 'image', ext: '.webp' };
  if (ascii(4, 8) === 'ftyp') return { kind: 'video', ext: ascii(8, 12).startsWith('qt') ? '.mov' : '.mp4' };
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { kind: 'video', ext: '.webm' };
  return null;
}

function cleanup(req) {
  const files = [].concat(req.files || [], req.file || []);
  return Promise.all(files.map(f => fs.promises.rm(f.path, { force: true })));
}

/** Runs after multer: verifies content type and size, and tags each file with kind/ext. */
function verifyFiles({ imagesOnly = false } = {}) {
  return async (req, res, next) => {
    for (const file of req.files || []) {
      const info = sniff(file.path);
      let problem = null;
      if (!info) problem = `"${file.originalname}" is not a valid image or video file.`;
      else if (imagesOnly && info.kind !== 'image') problem = `"${file.originalname}" must be a photo (JPG, PNG, WEBP or GIF).`;
      else if (info.kind === 'image' && file.size > MAX_IMAGE) problem = `"${file.originalname}" is larger than ${config.storage.maxImageMb} MB.`;
      else if (info.kind === 'video' && file.size > MAX_VIDEO) problem = `"${file.originalname}" is larger than ${config.storage.maxVideoMb} MB.`;
      if (problem) {
        await cleanup(req);
        return res.status(422).json({ error: problem });
      }
      file.kind = info.kind;
      file.ext = info.ext;
    }
    next();
  };
}

/** Delete temp files when the response finishes, whatever the outcome. */
function autoCleanup(req, res, next) {
  res.on('close', () => { cleanup(req).catch(() => {}); });
  next();
}

const mediaFiles = (field = 'media', max = 20) => [autoCleanup, multerUpload.array(field, max)];

module.exports = { mediaFiles, verifyFiles };
