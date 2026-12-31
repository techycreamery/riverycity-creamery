// Stores: address, owner and hours, the public list, and pickup times checked against
// the chosen store's hours. Run: node --test scripts/stores.test.cjs
process.env.STEEL_BARREL_CLOCK = '2026-12-17T10:00:00-07:00';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');

process.env.MONGODB_URI = '';
process.env.NOTIFICATIONS_ENABLED = '';
process.env.ADMIN_EMAIL = 'test-owner@example.invalid';
process.env.ADMIN_PASSWORD = `test-${crypto.randomBytes(8).toString('hex')}`;
process.env.ADMIN_TOKEN_SECRET = crypto.randomBytes(24).toString('hex');

const express = require('express');

let server;
let ownerToken;
function call(method, path, body, token) {
  const { port } = server.address();
  return new Promise((resolve, reject) => {
    const headers = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
    const req = http.request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

before(async () => {
  const app = express();
  app.use(express.json());
  const storeRoutes = require('../routes/storeRoutes');
  app.use('/api/delivery-windows', require('../routes/deliveryWindowsRoutes'));
  app.use('/api/admin', require('../routes/adminRoutes'));
  app.use('/api/admin', storeRoutes.admin);
  app.use('/api/admin', require('../routes/officeRoutes'));
  app.use('/api', storeRoutes.publicRoutes);
  app.use('/api/orders', require('../routes/orderRoutes'));
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const login = await call('POST', '/api/admin/login', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
  ownerToken = login.body.token;
});

after(() => server.close());

const weekHours = (overrides = {}) => ({
  sun: { closed: true, open: '12:00', close: '18:00' },
  mon: { closed: false, open: '12:00', close: '22:00' },
  tue: { closed: false, open: '12:00', close: '22:00' },
  wed: { closed: false, open: '12:00', close: '22:00' },
  thu: { closed: false, open: '14:00', close: '20:00' },
  fri: { closed: false, open: '12:00', close: '22:00' },
  sat: { closed: false, open: '10:00', close: '22:00' },
  ...overrides
});

test('stores: the Missoula shop is there to start, and staff manage stores', async () => {
  assert.equal((await call('GET', '/api/admin/stores')).status, 401);
  const start = await call('GET', '/api/admin/stores', null, ownerToken);
  assert.equal(start.status, 200);
  assert.equal(start.body.stores.length, 1);
  assert.equal(start.body.stores[0].address.city, 'Missoula');

  const bad = await call('POST', '/api/admin/stores', { name: 'Late Shop', address: { city: 'Missoula' }, hours: weekHours({ mon: { closed: false, open: '22:00', close: '12:00' } }) }, ownerToken);
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /Monday: closing time must be after opening time/);
  assert.equal((await call('POST', '/api/admin/stores', { name: 'No City', hours: weekHours() }, ownerToken)).status, 400);

  const homeless = await call('POST', '/api/admin/stores', { name: 'Nowhere', address: { city: 'Missoula' }, hours: weekHours() }, ownerToken);
  assert.equal(homeless.status, 400);
  assert.match(homeless.body.error, /Choose the territory/);
  assert.equal((await call('GET', '/api/admin/stores', null, ownerToken)).body.stores.length, 1);

  const created = await call('POST', '/api/admin/stores', {
    newTerritory: 'Western Montana',
    name: 'Steel Barrel Southgate',
    address: { street: '2901 Brooks St', city: 'Missoula', state: 'MT', zip: '59801' },
    phone: '(406) 555-0199',
    owner: { name: 'Jordan Owner', email: 'Jordan@Example.invalid', phone: '406-555-0100' },
    hours: weekHours(),
    closedDates: [{ date: '2026-12-31', note: 'for inventory' }]
  }, ownerToken);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.store.owner.email, 'jordan@example.invalid');

  // The public list has the address and hours, but not the owner.
  const pub = await call('GET', '/api/stores');
  const southgate = pub.body.stores.find((entry) => entry.name === 'Steel Barrel Southgate');
  assert.ok(southgate);
  assert.equal(southgate.owner, undefined);
  assert.deepEqual(southgate.hours.find((line) => line.days === 'Thu'), { days: 'Thu', hours: '2 PM – 8 PM' });
  assert.deepEqual(southgate.hours.at(-1), { days: 'Sun', hours: 'Closed' });
  assert.match(southgate.today, /Open today 2 PM – 8 PM/); // Dec 17, 2026 is a Thursday
});

test('stores: pickup times follow the chosen store\'s hours', async () => {
  const pub = await call('GET', '/api/stores');
  const southgate = pub.body.stores.find((entry) => entry.name === 'Steel Barrel Southgate');

  // Two stores: checkout has to say which one.
  const none = await call('GET', '/api/delivery-windows/pickup');
  assert.equal(none.status, 400);
  assert.match(none.body.error, /Choose a store/);

  const times = (await call('GET', `/api/delivery-windows/pickup?store=${southgate.id}`)).body.times;
  const thursday = times.filter((slot) => slot.day === '2026-12-17');
  assert.equal(thursday[0].value, '2026-12-17T14:00');
  assert.equal(thursday.at(-1).value, '2026-12-17T19:30');
  assert.ok(!times.some((slot) => slot.day === '2026-12-20'), 'closed Sundays');
  assert.ok(!times.some((slot) => slot.day === '2026-12-31'), 'closed for inventory');
  assert.ok(!times.some((slot) => slot.day === '2026-12-25'), 'closed Christmas');
  assert.equal(times.find((slot) => slot.day === '2026-12-19').value, '2026-12-19T10:00');

  const check = (pickupTime, storeId = southgate.id) => call('POST', '/api/stores/check-pickup', { storeId, pickupTime });
  assert.equal((await check('2026-12-17T15:00')).status, 200);
  assert.match((await check('2026-12-17T12:00')).body.error, /open 2 PM to 8 PM on Thursday, Dec 17\. Choose a pickup time between 2 PM and 7:30 PM/);
  assert.match((await check('2026-12-17T19:45')).body.error, /between 2 PM and 7:30 PM/);
  assert.match((await check('2026-12-20T13:00')).body.error, /closed on Sundays/);
  assert.match((await check('2026-12-31T13:00')).body.error, /closed for inventory/);
  assert.match((await check('2026-12-25T13:00')).body.error, /closed for Christmas/);
  assert.match((await check('2026-12-16T15:00')).body.error, /has passed/);
  assert.match((await check('2026-12-17T15:00', 'nope')).body.error, /isn't available for pickup/);

  // Orders saved without a card are checked too, and remember their store.
  const order = {
    customer: { firstName: 'Pat', lastName: 'Tester', email: 'pat@example.invalid', phone: '4065550100' },
    fulfillmentMethod: 'pickup',
    storeId: southgate.id,
    items: [{ productId: 'take-home', name: 'Prepacked', size: 'Pint', flavor: 'Chocolate', quantity: 1 }],
    total: 7.95
  };
  const { normalizeOrderPayload } = require('../lib/orderPayload');
  await assert.rejects(normalizeOrderPayload({ ...order, pickupTime: '2026-12-20T13:00' }), /closed on Sundays/);
  const ok = await normalizeOrderPayload({ ...order, pickupTime: '2026-12-19T10:30' });
  assert.equal(ok.orderData.storeName, 'Steel Barrel Southgate');
  assert.equal(ok.orderData.storeId, southgate.id);
});

test('stores: staff orders check hours unless staff choose outside hours', async () => {
  const southgate = (await call('GET', '/api/stores')).body.stores.find((entry) => entry.name === 'Steel Barrel Southgate');
  const body = {
    source: 'phone',
    customer: { firstName: 'Walk', lastName: 'In', phone: '4065550123' },
    items: [{ productId: 'take-home', name: 'Prepacked', size: 'Pint', flavor: 'Chocolate', quantity: 1 }],
    fulfillmentMethod: 'pickup',
    storeId: southgate.id,
    pickupTime: '2026-12-20T13:00',
    payment: { when: 'later' }
  };
  const refused = await call('POST', '/api/admin/orders', body, ownerToken);
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /closed on Sundays/);
  const allowed = await call('POST', '/api/admin/orders', { ...body, outsideHours: true }, ownerToken);
  assert.equal(allowed.status, 201, JSON.stringify(allowed.body));
  assert.equal(allowed.body.order.storeName, 'Steel Barrel Southgate');

  // An order's id alone never shows it: it holds the customer's name, phone and address.
  const open = await fetch(`http://127.0.0.1:${server.address().port}/api/orders/${allowed.body.order.id}`);
  assert.equal(open.status, 404);
  assert.doesNotMatch(await open.text(), /4065550123/);
});

test('every store is in one territory, and one that is in use can’t be deleted', async () => {
  const look = async () => (await call('GET', '/api/admin/stores', null, ownerToken)).body;
  let { stores: [first, second], territories: [west] } = await look();
  assert.equal(second.territoryId, west._id);
  assert.equal(first.territoryId, '');
  // The first store came before territories: whoever manages them has to choose one.
  assert.match((await call('PATCH', `/api/admin/stores/${first._id}`, { phone: '(406) 218-6410' }, ownerToken)).body.error, /Choose the territory/);
  assert.equal((await call('PATCH', `/api/admin/stores/${first._id}`, { territoryId: west._id }, ownerToken)).status, 200);
  assert.equal((await call('PATCH', `/api/admin/stores/${first._id}`, { phone: '(406) 218-6410' }, ownerToken)).status, 200);
  assert.equal((await look()).territories[0].storeIds.length, 2);

  assert.match((await call('PATCH', `/api/admin/territories/${west._id}`, { storeIds: [first._id] }, ownerToken)).body.error, /Southgate needs a territory/);
  assert.match((await call('DELETE', `/api/admin/territories/${west._id}`, null, ownerToken)).body.error, /Move the stores/);
  // A new territory takes the stores it's given out of the one they were in.
  const south = (await call('POST', '/api/admin/territories', { name: 'South', parentId: west._id, storeIds: [second._id] }, ownerToken)).body.territory;
  let now = await look();
  assert.deepEqual(now.territories.map((entry) => [entry.name, entry.storeIds]), [['South', [second._id]], ['Western Montana', [first._id]]]);
  // Deleted, its stores go to the group around it.
  assert.equal((await call('DELETE', `/api/admin/territories/${south._id}`, null, ownerToken)).status, 200);
  now = await look();
  assert.deepEqual([...now.territories[0].storeIds].sort(), [first._id, second._id].sort());
});

test('stores: the last active store can\'t be switched off or removed', async () => {
  const list = (await call('GET', '/api/admin/stores', null, ownerToken)).body.stores;
  const [first, second] = list;
  assert.equal((await call('DELETE', `/api/admin/stores/${second._id}`, null, ownerToken)).status, 200);
  const off = await call('PATCH', `/api/admin/stores/${first._id}`, { active: false }, ownerToken);
  assert.equal(off.status, 400);
  assert.match(off.body.error, /at least one store active/);
  assert.equal((await call('DELETE', `/api/admin/stores/${first._id}`, null, ownerToken)).status, 400);
  // With one store left, checkout doesn't have to name it.
  assert.equal((await call('GET', '/api/delivery-windows/pickup')).status, 200);
});
