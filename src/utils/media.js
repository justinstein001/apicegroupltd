'use strict';
// Helpers that describe stored media and build the URLs the website uses.

const VIDEO_EXT = /\.(mp4|m4v|mov|webm|avi)(\?.*)?$/i;

function mediaTypeOf(url) {
  if (!url) return 'image';
  return url.includes('/video/upload/') || VIDEO_EXT.test(url) ? 'video' : 'image';
}

const isCloudinary = (url) => /^https:\/\/res\.cloudinary\.com\//.test(url || '');

/** Turn a stored media row into what the API returns to the browser. */
function present(row) {
  const original = row.image_path;
  const type = mediaTypeOf(original);
  const out = { id: row.id, type, url: original, thumb: original, poster: null, name: row.original_filename || null };

  if (isCloudinary(original)) {
    if (type === 'image') {
      out.url   = original.replace('/image/upload/', '/image/upload/f_auto,q_auto/');
      out.thumb = original.replace('/image/upload/', '/image/upload/f_auto,q_auto,w_900,c_limit/');
    } else {
      // Always deliver browser-friendly MP4, and a still frame for thumbnails.
      out.url    = original.replace(/\.(mov|m4v|avi)(\?.*)?$/i, '.mp4').replace('/video/upload/', '/video/upload/q_auto/');
      out.poster = original.replace('/video/upload/', '/video/upload/so_1,w_900,c_limit,q_auto/').replace(/\.[a-z0-9]+(\?.*)?$/i, '.jpg');
      out.thumb  = out.poster;
    }
  }
  return out;
}

/** Cover = chosen cover if present, otherwise first photo, otherwise first video. */
function pickCover(media, coverId) {
  return media.find(m => m.id === Number(coverId)) || media.find(m => m.type === 'image') || media[0] || null;
}

/** A site image (hero / about / team) with responsive sizes. Cloudinary resizes and converts on delivery. */
function responsive(row, widths) {
  const original = row.image_path;
  const out = { id: row.id, url: original, srcset: null, name: row.original_filename || null };
  if (isCloudinary(original)) {
    const at = (w) => original.replace('/image/upload/', `/image/upload/f_auto,q_auto,w_${w},c_limit/`);
    out.url = at(widths[widths.length - 1]);
    out.thumb = at(480);
    out.srcset = widths.map(w => `${at(w)} ${w}w`).join(', ');
  } else {
    out.thumb = original;
  }
  return out;
}

module.exports = { mediaTypeOf, present, pickCover, isCloudinary, responsive };
