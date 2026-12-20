// Store devices: a tablet or kiosk is paired to one store with a code from the
// back office; staff sign in on the tablet with their own PIN and see only that
// store's orders; a kiosk's orders go to its store. Removing a device, or the
// person's place, ends its sign-ins. The old shared PIN can be turned off.
// Run: node --test scripts/devices.test.cjs
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-devices-'));
process.env.MONGODB_URI = '';
process.env.NOTIFICATIONS_ENABLED = '';
process.env.ADMIN_EMAIL = 'test-owner@example.invalid';
process.env.ADMIN_PASSWORD = `test-${crypto.randomBytes(8).toString('hex')}`;
process.env.ADMIN_TOKEN_SECRET = crypto.randomBytes(24).toString('hex');
process.env.STAFF_PIN = '8642';

const express = require('express');
const stores = require('../lib/stores');
const pricing = require('../lib/pricingEngine');
const staffUsers = require('../lib/staffUsers');
const orders = require('../lib/orders');
const devices = require('../lib/devices');

const ids = {};
const tokens = {};
let server;

function call(method, url, body, token, headers = {}) {
  const { port } = server.address();
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: url, method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers } }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: data && res.headers['content-type']?.includes('json') ? JSON.parse(data) : data }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

const order = (store, name) => orders.create({ customer: { firstName: name, lastName: 'C', fullName: `${name} C`, email: `${name.toLowerCase()}@example.invalid`, phone: '555-010-0000' }, fulfillmentMethod: 'pickup', pickupTime: '2027-01-08T15:00', storeId: store, items: [{ productId: 'take-home', name: 'Pint', flavor: 'Vanilla', size: 'Pint', quantity: 1, price: 7.95 }], subtotal: 7.95, total: 7.95, status: 'Paid', paymentStatus: 'paid', amountPaid: 7.95 });

async function person(email, name, assignments) {
  const { user, token } = await staffUsers.invite({ email, name, assignments }, null);
  const session = await staffUsers.finishSetup(token, `Pw-${crypto.randomBytes(6).toString('hex')}!9a`);
  return { id: user._id, token: session.token };
}

before(async () => {
  ids.missoula = (await stores.list())[0]._id;
  const hours = Object.fromEntries(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((day) => [day, { closed: false, open: '00:00', close: '23:59' }]));
  ids.lakewood = (await stores.create({ name: 'Lakewood', address: { city: 'Lakewood', state: 'CO' }, hours, pickup: true, active: true }))._id;
  await pricing.createTerritory({ name: 'Denver', storeIds: [ids.lakewood] });
  ids.homeOrder = String((await order(ids.missoula, 'Mia'))._id);
  ids.lakeOrder = String((await order(ids.lakewood, 'Leo'))._id);

  const app = express();
  app.use(express.json());
  app.use('/api/admin', require('../routes/adminRoutes'));
  app.use('/api/admin', require('../routes/officeRoutes'));
  app.use('/api/staff', require('../routes/staffRoutes'));
  app.use('/api/orders', require('../routes/orderRoutes'));
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  tokens.owner = (await call('POST', '/api/admin/login', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD })).body.token;
  const lena = await person('lena@example.invalid', 'Lena', [{ place: `store:${ids.lakewood}`, role: 'manager' }]);
  const sam = await person('sam@example.invalid', 'Sam', [{ place: `store:${ids.lakewood}`, role: 'staff' }]);
  const mo = await person('mo@example.invalid', 'Mo', [{ place: `store:${ids.missoula}`, role: 'staff' }]);
  Object.assign(ids, { lena: lena.id, sam: sam.id, mo: mo.id });
  Object.assign(tokens, { lena: lena.token, sam: sam.token, mo: mo.token });
});
after(() => server?.close());

test('a PIN is 4-8 digits and not a repeat or a run', async () => {
  for (const bad of ['12', 'abcd', '1111', '1234', '9876', '123456789']) {
    assert.equal((await call('PUT', '/api/admin/me/pin', { pin: bad }, tokens.sam)).status, 400, bad);
  }
  const set = await call('PUT', '/api/admin/me/pin', { pin: '2580' }, tokens.sam);
  assert.equal(set.status, 200);
  assert.equal(set.body.hasPin, true);
  const me = await call('GET', '/api/admin/me', null, tokens.sam);
  assert.equal(me.body.admin.hasPin, true);
  const listed = await call('GET', '/api/admin/users', null, tokens.owner);
  const sam = listed.body.users.find((user) => user._id === ids.sam);
  assert.equal(sam.hasPin, true);
  assert.equal(sam.pinHash, undefined, 'the PIN is never sent');
});

test('a manager pairs a tablet to their own store only', async () => {
  const elsewhere = await call('POST', '/api/admin/devices/pairing', { storeId: ids.missoula, kind: 'tablet' }, tokens.lena);
  assert.equal(elsewhere.status, 400);
  const made = await call('POST', '/api/admin/devices/pairing', { storeId: ids.lakewood, kind: 'tablet', name: 'Line tablet' }, tokens.lena);
  assert.equal(made.status, 200);
  assert.match(made.body.code, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.equal((await call('POST', '/api/staff/pair', { code: 'WRNG-CODE' })).status, 404);
  const paired = await call('POST', '/api/staff/pair', { code: made.body.code.toLowerCase() });
  assert.equal(paired.status, 200);
  assert.equal(paired.body.device.storeName, 'Lakewood');
  tokens.tablet = paired.body.deviceKey;
  assert.equal((await call('POST', '/api/staff/pair', { code: made.body.code })).status, 404, 'a code works once');
  const listed = await call('GET', '/api/admin/devices', null, tokens.lena);
  assert.deepEqual(listed.body.devices.map((device) => device.name), ['Line tablet']);
  assert.equal(listed.body.canChangeSharedPin, false);
});

test('the tablet lists only people at its store; each signs in with their own PIN', async () => {
  const info = await call('GET', '/api/staff/device', null, null, { 'X-Device-Key': tokens.tablet });
  assert.equal(info.status, 200);
  const names = info.body.staff.map((entry) => entry.name);
  assert.ok(names.includes('Sam') && names.includes('Lena'));
  assert.ok(!names.includes('Mo'), 'Mo works at Missoula');
  assert.equal(info.body.staff.find((entry) => entry.name === 'Lena').hasPin, false);

  const D = { 'X-Device-Key': tokens.tablet };
  assert.equal((await call('POST', '/api/staff/login', { userId: ids.lena, pin: '2580' }, null, D)).status, 401, 'Lena has no PIN yet');
  assert.equal((await call('POST', '/api/staff/login', { userId: ids.mo, pin: '2580' }, null, D)).status, 401);
  const wrong = await call('POST', '/api/staff/login', { userId: ids.sam, pin: '0000' }, null, D);
  assert.equal(wrong.status, 401);
  const ok = await call('POST', '/api/staff/login', { userId: ids.sam, pin: '2580' }, null, D);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.staff.name, 'Sam');
  assert.equal(ok.body.store.name, 'Lakewood');
  tokens.samTablet = ok.body.token;
});

test('the tablet shows its store\'s orders and records who moved them', async () => {
  const queue = await call('GET', '/api/staff/orders', null, tokens.samTablet);
  assert.equal(queue.status, 200);
  assert.deepEqual(queue.body.orders.map((entry) => String(entry._id)), [ids.lakeOrder]);
  assert.equal((await call('PATCH', `/api/staff/orders/${ids.homeOrder}/status`, { status: 'In Progress' }, tokens.samTablet)).status, 404);
  const moved = await call('PATCH', `/api/staff/orders/${ids.lakeOrder}/status`, { status: 'In Progress' }, tokens.samTablet);
  assert.equal(moved.status, 200);
  const saved = await orders.get(ids.lakeOrder);
  assert.equal(saved.status, 'In Progress');
  assert.ok(JSON.stringify(saved.statusHistory || saved.history || []).includes('Sam (kitchen tablet)'));
});

test('five wrong PINs lock that person out on that tablet', async () => {
  devices.resetForTest();
  const D = { 'X-Device-Key': tokens.tablet };
  for (let i = 0; i < 5; i += 1) await call('POST', '/api/staff/login', { userId: ids.sam, pin: '0000' }, null, D);
  const locked = await call('POST', '/api/staff/login', { userId: ids.sam, pin: '2580' }, null, D);
  assert.equal(locked.status, 429);
  devices.resetForTest();
});

test('a manager resets a PIN only for people they manage', async () => {
  assert.equal((await call('PUT', `/api/admin/users/${ids.mo}/pin`, { pin: '4826' }, tokens.lena)).status, 403);
  assert.equal((await call('PUT', `/api/admin/users/${ids.sam}/pin`, { pin: null }, tokens.lena)).status, 200);
  assert.equal((await call('POST', '/api/staff/login', { userId: ids.sam, pin: '2580' }, null, { 'X-Device-Key': tokens.tablet })).status, 401);
  assert.equal((await call('PUT', `/api/admin/users/${ids.sam}/pin`, { pin: '3691' }, tokens.lena)).status, 200);
});

test('a kiosk places its orders at its own store', async () => {
  const made = await call('POST', '/api/admin/devices/pairing', { storeId: ids.lakewood, kind: 'kiosk' }, tokens.owner);
  const paired = await call('POST', '/api/staff/pair', { code: made.body.code });
  tokens.kiosk = paired.body.deviceKey;
  const body = { customer: { firstName: 'Kim', lastName: 'K', email: 'kim@example.invalid', phone: '555-010-1111' }, fulfillmentMethod: 'pickup', pickupTime: 'In-store kiosk', items: [{ productId: 'prepackaged', name: 'Vanilla', flavor: 'Vanilla', size: 'Pint', quantity: 1 }], total: 7.95 };
  const placed = await call('POST', '/api/orders', body, null, { 'X-Device-Key': tokens.kiosk });
  assert.equal(placed.status, 201, JSON.stringify(placed.body));
  assert.equal(placed.body.storeId, ids.lakewood);
  assert.equal(placed.body.source, 'kiosk');
  assert.equal((await call('POST', '/api/orders', body, null, { 'X-Device-Key': 'not-a-key' })).status, 401);
});

test('removing a device ends its sign-ins; so does losing your place', async () => {
  const D = { 'X-Device-Key': tokens.tablet };
  const lena = await call('PUT', '/api/admin/me/pin', { pin: '1470' }, tokens.lena);
  assert.equal(lena.status, 200);
  const session = (await call('POST', '/api/staff/login', { userId: ids.lena, pin: '1470' }, null, D)).body.token;
  assert.equal((await call('GET', '/api/staff/orders', null, session)).status, 200);
  // Sam moves to Missoula: his tablet session at Lakewood stops working.
  await staffUsers.updateUser(ids.sam, { assignments: [{ place: `store:${ids.missoula}`, role: 'staff' }] }, null);
  const samAgain = (await call('POST', '/api/staff/login', { userId: ids.sam, pin: '3691' }, null, D));
  assert.equal(samAgain.status, 401);
  assert.equal((await call('GET', '/api/staff/orders', null, tokens.samTablet)).status, 401);

  const [device] = (await call('GET', '/api/admin/devices', null, tokens.owner)).body.devices.filter((entry) => entry.kind === 'tablet');
  assert.equal((await call('DELETE', `/api/admin/devices/${device.id}`, null, tokens.lena)).status, 200);
  assert.equal((await call('GET', '/api/staff/orders', null, session)).status, 401);
  assert.equal((await call('GET', '/api/staff/device', null, null, D)).status, 401);
});

test('the old shared PIN works until a company owner turns it off', async () => {
  const before = await call('POST', '/api/staff/login', { name: 'Front', pin: '8642' });
  assert.equal(before.status, 200);
  const queue = await call('GET', '/api/staff/orders', null, before.body.token);
  assert.ok(queue.body.orders.every((entry) => String(entry._id) !== ids.lakeOrder), 'the shared PIN sees the home store only');
  assert.equal((await call('PUT', '/api/admin/devices/shared-pin', { allowed: false }, tokens.lena)).status, 403);
  assert.equal((await call('PUT', '/api/admin/devices/shared-pin', { allowed: false }, tokens.owner)).status, 200);
  assert.equal((await call('POST', '/api/staff/login', { name: 'Front', pin: '8642' })).status, 401);
  assert.equal((await call('GET', '/api/staff/orders', null, before.body.token)).status, 401);
});
