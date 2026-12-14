// Photos and videos uploaded in the back office (product pictures, training videos).
// Files are saved in DATA_DIR/media with random names, so a file's address can't be
// guessed; the address is only shown to logged-in staff.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
// Under `node --test` uploads go to a temp folder so tests never touch real files.
const MEDIA_DIR =
  process.env.MEDIA_DIR ||
  (process.env.NODE_TEST_CONTEXT && !process.env.DATA_DIR
    ? path.join(require('os').tmpdir(), `steel-barrel-test-media-${process.pid}`)
    : path.join(DATA_DIR, 'media'));

const TYPES = {
  'image/jpeg': { ext: 'jpg', kind: 'image' },
  'image/png': { ext: 'png', kind: 'image' },
  'image/webp': { ext: 'webp', kind: 'image' },
  'image/gif': { ext: 'gif', kind: 'image' },
  'video/mp4': { ext: 'mp4', kind: 'video' },
  'video/quicktime': { ext: 'mov', kind: 'video' },
  'video/webm': { ext: 'webm', kind: 'video' }
};
const MAX_BYTES = { image: 25 * 1024 * 1024, video: 500 * 1024 * 1024 };
const FILE_PATTERN = /^[a-f0-9]{32}\.(jpg|png|webp|gif|mp4|mov|webm)$/;

class MediaError extends Error {}

function save(buffer, mimeType, originalName = '') {
  const type = TYPES[String(mimeType || '').split(';')[0].trim().toLowerCase()];
  if (!type) throw new MediaError('Upload a JPG, PNG, WebP or GIF photo, or an MP4, MOV or WebM video. (iPhone HEIC photos: share them as JPG.)');
  if (!buffer || !buffer.length) throw new MediaError('That file is empty.');
  if (buffer.length > MAX_BYTES[type.kind]) {
    throw new MediaError(`That ${type.kind} is too big. The limit is ${MAX_BYTES[type.kind] / 1024 / 1024} MB.`);
  }
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  const file = `${crypto.randomBytes(16).toString('hex')}.${type.ext}`;
  fs.writeFileSync(path.join(MEDIA_DIR, file), buffer);
  return {
    file,
    url: `/api/media/${file}`,
    type: type.kind,
    name: String(originalName || '').replace(/[^\w .()-]/g, '').slice(0, 120),
    size: buffer.length
  };
}

// Keeps only well-formed media entries pointing at our own files.
function cleanList(list, { training = false } = {}) {
  return (Array.isArray(list) ? list : [])
    .filter((entry) => entry && FILE_PATTERN.test(String(entry.file || '')))
    .slice(0, 40)
    .map((entry) => ({
      file: entry.file,
      url: `/api/media/${entry.file}`,
      type: /\.(mp4|mov|webm)$/.test(entry.file) ? 'video' : 'image',
      name: String(entry.name || '').slice(0, 120),
      caption: String(entry.caption || '').slice(0, 300),
      training: entry.training === undefined ? training : Boolean(entry.training)
    }));
}

module.exports = { MEDIA_DIR, MAX_BYTES, FILE_PATTERN, MediaError, save, cleanList };
