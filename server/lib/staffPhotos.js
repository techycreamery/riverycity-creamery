// Back-office users' profile photos, shown in the menu, Users, tasks, Team Chat
// and notifications. Like customers' photos (lib/customerPhotos.js): the browser
// shrinks a photo to a small square first, it's kept in the database (the
// server's disk is wiped on redeploy), and each upload gets a new random id so
// its address can't be guessed and can be cached for good.
const crypto = require('crypto');
const store = require('./store');

const photos = store.collection('staff_photos');
// The photo each person uses (the server login owner has no user record).
const profiles = store.collection('staff_profiles');

const MAX_BYTES = 400 * 1024;
const TYPES = {
  'image/jpeg': (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  'image/png': (bytes) => bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (bytes) => bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP'
};
const ID_PATTERN = /^[a-f0-9]{32}$/;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

const urlFor = (photoId) => (photoId ? `/api/staff-photos/${photoId}` : '');

async function photoIdFor(userId) {
  return (await profiles.get(String(userId)))?.photoId || '';
}

// { userId: photo address } for everyone who has one.
async function urlsByUser() {
  return Object.fromEntries((await profiles.list()).filter((profile) => profile.photoId).map((profile) => [profile._id, urlFor(profile.photoId)]));
}

async function save(userId, buffer, mimeType) {
  const mime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  const looksRight = TYPES[mime];
  if (!looksRight) throw fail('Choose a JPG, PNG or WebP photo.');
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw fail('That photo is empty.');
  if (buffer.length > MAX_BYTES) throw fail('That photo is too big. Try a smaller one.');
  if (!looksRight(buffer)) throw fail("That file isn't a photo we can use.");
  const photoId = crypto.randomBytes(16).toString('hex');
  await photos.insert({ _id: photoId, userId: String(userId), mime, data: buffer.toString('base64'), bytes: buffer.length });
  const old = await photoIdFor(userId);
  if (await profiles.get(String(userId))) await profiles.update(String(userId), { photoId });
  else await profiles.insert({ _id: String(userId), photoId });
  if (old) await photos.remove(old).catch(() => {});
  return urlFor(photoId);
}

async function remove(userId) {
  const old = await photoIdFor(userId);
  if (!old) return;
  await profiles.update(String(userId), { photoId: '' });
  await photos.remove(old).catch(() => {});
}

async function get(photoId) {
  if (!ID_PATTERN.test(String(photoId || ''))) return null;
  const photo = await photos.get(photoId);
  if (!photo || !TYPES[photo.mime]) return null;
  return { mime: photo.mime, buffer: Buffer.from(photo.data, 'base64') };
}

module.exports = { save, remove, get, urlFor, urlsByUser, photoIdFor, MAX_BYTES };
