// Store devices: the kitchen tablet and the order kiosk.
//
// Each device belongs to one store. A manager makes a pairing code in the back
// office (Settings > Devices); the device enters it once and gets its own key,
// kept on the device. A removed device's key stops working at once.
//
// On a tablet, staff tap their name and enter their own PIN (set under Users,
// or by themselves). Only people who work at the device's store are listed, and
// what they do is recorded under their name. Five wrong PINs lock that person
// out on that device for five minutes.
//
// The old shared staff PIN still works until an owner turns it off (Devices).
const crypto = require('crypto');
const store = require('./store');
const auth = require('./auth');
const places = require('./places');
const access = require('./access');
const permissions = require('./permissions');

const devices = store.collection('devices');
const pairings = store.collection('device_pairings');
const settings = store.collection('device_settings');
const users = store.collection('staff_users');

const KINDS = { tablet: 'Kitchen tablet', kiosk: 'Order kiosk' };
const PAIRING_MINUTES = 15;
const SESSION_HOURS = 14;
const MAX_TRIES = 5;
const LOCK_MINUTES = 5;
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I/L

const fail = (message, status = 400) => Object.assign(new Error(message), { status, statusCode: status });
const TOKEN_SECRET = () => process.env.ADMIN_TOKEN_SECRET || 'river-city-admin-secret';
const clean = (value, max) => String(value || '').trim().slice(0, max);

function newCode() {
  const bytes = crypto.randomBytes(8);
  return [...bytes].map((byte) => CODE_LETTERS[byte % CODE_LETTERS.length]).join('');
}
const codeKey = (code) => auth.sha256(String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''));

async function storeName(storeId) {
  const node = (await places.load()).nodes.get(places.storeKey(storeId));
  return node?.name || '';
}

// A pairing code for a new device at a store: { code, expiresAt }. Shown once.
async function startPairing({ storeId, kind, name }, by) {
  if (!KINDS[kind]) throw fail('Choose a kitchen tablet or an order kiosk.');
  if (!(await storeName(storeId))) throw fail('Choose a store.');
  const code = newCode();
  const expiresAt = new Date(Date.now() + PAIRING_MINUTES * 60000).toISOString();
  await pairings.insert({ _id: codeKey(code), storeId, kind, name: clean(name, 60) || KINDS[kind], expiresAt, createdBy: clean(by, 120) });
  return { code: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt };
}

// The device enters the code: it becomes a device of that store and gets its key.
async function pair(code) {
  const key = codeKey(code);
  const pending = await pairings.get(key);
  if (!pending || pending.expiresAt < new Date().toISOString()) throw fail('That code is wrong or has expired. Make a new one in the back office under Devices.', 404);
  await pairings.remove(key);
  const deviceKey = auth.newToken();
  const device = await devices.insert({ name: pending.name, kind: pending.kind, storeId: pending.storeId, keyHash: auth.sha256(deviceKey), pairedAt: new Date().toISOString(), pairedBy: pending.createdBy, lastSeenAt: new Date().toISOString() });
  return { deviceKey, device: await describe(device) };
}

async function describe(device) {
  return { id: device._id, name: device.name, kind: device.kind, kindLabel: KINDS[device.kind], storeId: device.storeId, storeName: await storeName(device.storeId), pairedAt: device.pairedAt, pairedBy: device.pairedBy || '', lastSeenAt: device.lastSeenAt || '' };
}

// The device a key belongs to, or null.
async function fromKey(deviceKey) {
  if (!deviceKey) return null;
  const hash = auth.sha256(String(deviceKey));
  const [device] = await devices.list({ keyHash: hash });
  if (!device) return null;
  if (!device.lastSeenAt || Date.now() - Date.parse(device.lastSeenAt) > 5 * 60000) {
    device.lastSeenAt = new Date().toISOString();
    await devices.update(device._id, { lastSeenAt: device.lastSeenAt });
  }
  return device;
}

async function list(storeIds) {
  const all = await devices.list();
  const shown = storeIds ? all.filter((device) => storeIds.includes(device.storeId)) : all;
  return Promise.all(shown.sort((a, b) => String(a.name).localeCompare(String(b.name))).map(describe));
}

async function get(id) {
  return devices.get(id);
}

async function rename(id, name) {
  const device = await devices.get(id);
  if (!device) throw fail('Device not found.', 404);
  const next = clean(name, 60);
  if (!next) throw fail('Give the device a name.');
  await devices.update(id, { name: next });
  return describe({ ...device, name: next });
}

async function remove(id) {
  if (!(await devices.get(id))) throw fail('Device not found.', 404);
  await devices.remove(id);
}

// ---- PINs ----

function pinProblem(pin) {
  const text = String(pin || '');
  if (!/^\d{4,8}$/.test(text)) return 'A PIN is 4 to 8 digits.';
  if (/^(\d)\1+$/.test(text)) return 'Pick a PIN that isn’t one digit repeated.';
  const ascending = '0123456789012345';
  const descending = '9876543210987654';
  if (ascending.includes(text) || descending.includes(text)) return 'Pick a PIN that isn’t a run like 1234.';
  return '';
}

async function setPin(userId, pin) {
  const user = await users.get(userId);
  if (!user) throw fail('Only people with their own login can have a PIN.', 404);
  if (pin === null || pin === '') {
    await users.update(userId, { pinHash: '' });
    return { hasPin: false };
  }
  const problem = pinProblem(pin);
  if (problem) throw fail(problem);
  await users.update(userId, { pinHash: auth.hashPassword(String(pin)) });
  return { hasPin: true };
}

// The people a device can sign in: active, working at its store, and allowed to see orders there.
async function staffAt(device) {
  const [{ nodes }, roleList, all, photos] = await Promise.all([places.load(), permissions.list(), users.list(), require('./staffPhotos').urlsByUser()]);
  const place = places.storeKey(device.storeId);
  return all
    .filter((user) => user.active && access.permissionsAt(user, roleList, nodes, place).includes('orders.view'))
    .map((user) => ({ id: user._id, name: user.name || user.email, photo: photos[user._id] || '', hasPin: Boolean(user.pinHash) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const tries = new Map(); // `${deviceId}:${userId}` -> { count, lockedUntil }

async function pinLogin(device, userId, pin) {
  const key = `${device._id}:${userId}`;
  const record = tries.get(key) || { count: 0, lockedUntil: 0 };
  if (record.lockedUntil > Date.now()) {
    const minutes = Math.ceil((record.lockedUntil - Date.now()) / 60000);
    throw fail(`Too many wrong PINs. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}, or ask a manager.`, 429);
  }
  const person = (await staffAt(device)).find((entry) => entry.id === userId);
  const user = person && (await users.get(userId));
  if (!user || !user.pinHash) throw fail(person ? 'Set a PIN first: in the back office under Users, or ask a manager.' : 'Choose your name.', 401);
  if (!auth.checkPassword(String(pin || ''), user.pinHash)) {
    record.count += 1;
    if (record.count >= MAX_TRIES) Object.assign(record, { count: 0, lockedUntil: Date.now() + LOCK_MINUTES * 60000 });
    tries.set(key, record);
    throw fail('That PIN isn’t right.', 401);
  }
  tries.delete(key);
  const token = auth.sign({ kind: 'device-staff', sub: user._id, name: person.name, deviceId: device._id, storeId: device.storeId, issuedAt: Date.now(), expiresAt: Date.now() + SESSION_HOURS * 3600000 }, TOKEN_SECRET());
  return { token, staff: { id: user._id, name: person.name, photo: person.photo, role: 'staff' }, store: { id: device.storeId, name: await storeName(device.storeId) } };
}

// A tablet session: { userId, name, storeId, deviceId, canMove } while the person,
// their place and the device are all still current; otherwise null.
async function fromStaffToken(token) {
  const payload = auth.verify(token, TOKEN_SECRET());
  if (!payload || payload.kind !== 'device-staff' || !(payload.expiresAt > Date.now())) return null;
  const device = await devices.get(payload.deviceId);
  const user = await users.get(payload.sub);
  if (!device || !user || !user.active || device.storeId !== payload.storeId) return null;
  const [{ nodes }, roleList] = await Promise.all([places.load(), permissions.list()]);
  const granted = access.permissionsAt(user, roleList, nodes, places.storeKey(device.storeId));
  if (!granted.includes('orders.view')) return null;
  return { userId: user._id, name: payload.name, storeId: device.storeId, deviceId: device._id, canMove: granted.includes('orders.manage') };
}

// The old shared staff PIN (STAFF_PIN): allowed until an owner turns it off.
async function sharedPinAllowed() {
  return (await settings.get('shared-pin'))?.allowed !== false;
}
async function setSharedPin(allowed, by) {
  const record = { allowed: Boolean(allowed), changedBy: clean(by, 120), changedAt: new Date().toISOString() };
  if (await settings.get('shared-pin')) await settings.update('shared-pin', record);
  else await settings.insert({ _id: 'shared-pin', ...record });
  return record.allowed;
}

function resetForTest() {
  tries.clear();
}

module.exports = { KINDS, startPairing, pair, fromKey, list, get, rename, remove, setPin, pinProblem, staffAt, pinLogin, fromStaffToken, sharedPinAllowed, setSharedPin, resetForTest };
