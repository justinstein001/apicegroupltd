'use strict';
const fs = require('fs');
const cloudinary = require('cloudinary').v2;
const { config } = require('../config');
const { mediaTypeOf } = require('../utils/media');

const c = config.storage.cloudinary;
cloudinary.config({ cloud_name: c.cloudName, api_key: c.apiKey, api_secret: c.apiSecret, secure: true });

/** Upload a verified file (streamed from disk) into the configured Cloudinary folder. */
function save(file, folder = 'general', { maxDimension } = {}) {
  return new Promise((resolve, reject) => {
    const options = {
      folder: c.folder + '/' + folder,
      resource_type: file.kind === 'video' ? 'video' : 'image',
      timeout: 10 * 60 * 1000,
      // Large photos are shrunk before they are stored (saves space, speeds up the site).
      ...(maxDimension && file.kind === 'image' && { transformation: [{ width: maxDimension, height: maxDimension, crop: 'limit' }] }),
    };
    const stream = cloudinary.uploader.upload_stream(options, (err, result) => {
      if (err) return reject(err);
      resolve({ url: result.secure_url, publicId: result.public_id, provider: 'cloudinary' });
    });
    fs.createReadStream(file.path).on('error', reject).pipe(stream);
  });
}

async function remove({ url, publicId }) {
  if (!publicId) return;
  await cloudinary.uploader.destroy(publicId, {
    resource_type: mediaTypeOf(url) === 'video' ? 'video' : 'image',
    invalidate: true,
  });
}

module.exports = { save, remove };
