'use strict';
// Saves go to the configured provider; removals go to whichever provider holds the file.
const { config } = require('../config');

const providers = {};
function load(name) {
  if (!providers[name]) {
    providers[name] = name === 'cloudinary'
      ? require('./cloudinaryStorage')
      : require('./localStorageProvider');
  }
  return providers[name];
}

const save = (file, folder, options) => load(config.storage.provider).save(file, folder, options);

/** row = a project_images / service_images record. Never throws: a failed clean-up must not fail a request. */
async function remove(row) {
  try {
    await load(row.storage_provider === 'cloudinary' ? 'cloudinary' : 'local')
      .remove({ url: row.image_path || row.url, publicId: row.cloudinary_public_id || row.publicId });
  } catch (err) {
    console.error('[storage] could not remove file:', err.message);
  }
}

/** Remove files that were just saved (used when a request fails half way). */
async function removeSaved(saved) {
  await Promise.all(saved.map(s => remove({ url: s.url, publicId: s.publicId, storage_provider: s.provider })));
}

module.exports = { save, remove, removeSaved };
