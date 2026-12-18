const crypto = require('crypto');
const store = require('./store');
const customers = require('./customers');

// Customers' profile photos. The browser shrinks a photo to a small square before
// sending it, so each one is only tens of KB; they're kept in the database (not on
// the server's disk, which a redeploy can wipe). Each upload gets a new random id,
// so its address can't be guessed and can be cached for good.
const photos = store.collection('customer_photos');

const MAX_BYTES = 400 * 1024;
const TYPES = {
  'image/jpeg': (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  'image/png': (bytes) => bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (bytes) => bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP'
};
const ID_PATTERN = /^[a-f0-9]{32}$/;

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

const urlFor = (photoId) => (photoId ? `/api/account/photos/${photoId}` : '');

async function save(customer, buffer, mimeType) {
  const mime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  const looksRight = TYPES[mime];
  if (!looksRight) throw fail('Choose a JPG, PNG or WebP photo.');
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw fail('That photo is empty.');
  if (buffer.length > MAX_BYTES) throw fail('That photo is too big. Try a smaller one.');
  if (!looksRight(buffer)) throw fail("That file isn't a photo we can use.");

  const photoId = crypto.randomBytes(16).toString('hex');
  await photos.insert({ _id: photoId, customerId: String(customer._id), mime, data: buffer.toString('base64'), bytes: buffer.length });
  const old = customer.photoId;
  const updated = await customers.customers.update(customer._id, { photoId });
  if (old && old !== photoId) await photos.remove(old).catch(() => {});
  return updated;
}

async function remove(customer) {
  if (customer.photoId) await photos.remove(customer.photoId).catch(() => {});
  return customers.customers.update(customer._id, { photoId: '' });
}

async function get(photoId) {
  if (!ID_PATTERN.test(String(photoId || ''))) return null;
  const photo = await photos.get(photoId);
  if (!photo || !TYPES[photo.mime]) return null;
  return { mime: photo.mime, buffer: Buffer.from(photo.data, 'base64') };
}

module.exports = { save, remove, get, urlFor, MAX_BYTES };
