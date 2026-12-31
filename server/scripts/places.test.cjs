// Stores, groups and roles at places: what each person sees and can do where.
// Run: node --test scripts/places.test.cjs
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-places-'));
process.env.MONGODB_URI = '';
process.env.NOTIFICATIONS_ENABLED = '';
process.env.ADMIN_EMAIL = 'test-owner@example.invalid';
process.env.ADMIN_PASSWORD = `test-${crypto.randomBytes(8).toString('hex')}`;
process.env.ADMIN_TOKEN_SECRET = crypto.randomBytes(24).toString('hex');

const express = require('express');
const stores = require('../lib/stores');
const pricing = require('../lib/pricingEngine');
const territories = require('../lib/territories');
const places = require('../lib/places');
const access = require('../lib/access');
const permissions = require('../lib/permissions');
const staffUsers = require('../lib/staffUsers');
const inMemoryOrders = require('../lib/inMemoryOrders');

let server;
function call(method, url, body, token, place = '') {
  const { port } = server.address();
  return new Promise((resolve, reject) => {
    const headers = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(place ? { 'X-Place': place } : {}) };
    const req = http.request({ host: '127.0.0.1', port, path: url, method, headers }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: data && res.headers['content-type']?.includes('json') ? JSON.parse(data) : data }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

// Missoula (first store, under the company), and a Front Range region with a
// Denver territory of two stores.
const ids = {};
const tokens = {};
async function person(email, name, assignments) {
  const { user, token } = await staffUsers.invite({ email, name, assignments }, null);
  const session = await staffUsers.finishSetup(token, `Pw-${crypto.randomBytes(6).toString('hex')}!9a`);
  tokens[name] = session.token;
  return user;
}

before(async () => {
  ids.missoula = (await stores.list())[0]._id;
  const hours = Object.fromEntries(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((day) => [day, { closed: false, open: '12:00', close: '22:00' }]));
  ids.lakewood = (await stores.create({ name: 'Lakewood', address: { city: 'Lakewood', state: 'CO' }, hours, pickup: true, active: true }))._id;
  ids.boulder = (await stores.create({ name: 'Boulder', address: { city: 'Boulder', state: 'CO' }, hours, pickup: true, active: true }))._id;
  ids.region = (await territories.create({ name: 'Front Range', level: 'Region', storeIds: [] }))._id;
  ids.denver = (await territories.create({ name: 'Denver', level: 'Territory', parentId: ids.region, storeIds: [ids.lakewood, ids.boulder] }))._id;

  const app = express();
  app.use(express.json());
  app.use('/api/admin', require('../routes/adminRoutes'));
  app.use('/api/admin', require('../routes/officeRoutes'));
  app.use('/api/admin', require('../routes/teamRoutes'));
  app.use('/api/admin', require('../routes/siteAnalyticsRoutes').admin);
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  tokens.owner = (await call('POST', '/api/admin/login', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD })).body.token;

  ids.franchisee = (await person('fran@example.invalid', 'Fran', [{ place: `group:${ids.denver}`, role: 'owner' }]))._id;
  ids.lena = (await person('lena@example.invalid', 'Lena', [{ place: `store:${ids.lakewood}`, role: 'manager' }]))._id;
  ids.max = (await person('max@example.invalid', 'Max', [{ place: `store:${ids.missoula}`, role: 'staff' }]))._id;

  const order = (storeId, total, name) => inMemoryOrders.createOrder({
    customer: { firstName: name, lastName: 'Test', email: `${name.toLowerCase()}@example.invalid`, phone: '406-555-0100' },
    items: [{ productId: 'take-home', name: 'Prepacked', flavor: 'Vanilla', size: 'Pint', quantity: 1, price: total }],
    subtotal: total, total, fulfillmentMethod: 'pickup', storeId, paymentStatus: 'paid', amountPaid: total, status: 'Paid', createdAt: new Date().toISOString()
  });
  ids.oldOrder = order(undefined, 10, 'Older')._id; // before stores were recorded: Missoula's
  ids.lakewoodOrder = order(ids.lakewood, 20, 'Lake')._id;
  ids.boulderOrder = order(ids.boulder, 30, 'Boulder')._id;
});
after(() => server?.close());

test('the tree: company, region, territory, stores; loops and deleted parents are safe', async () => {
  const { nodes } = await places.load();
  assert.equal(nodes.get(`group:${ids.denver}`).parent, `group:${ids.region}`);
  assert.equal(nodes.get(`store:${ids.lakewood}`).parent, `group:${ids.denver}`);
  assert.equal(nodes.get(`store:${ids.missoula}`).parent, 'company');
  assert.deepEqual((await places.storesUnder(`group:${ids.region}`)).sort(), [ids.lakewood, ids.boulder].sort());
  assert.ok(await places.covers('company', `store:${ids.boulder}`));
  assert.ok(!(await places.covers(`store:${ids.lakewood}`, `group:${ids.denver}`)));
  await assert.rejects(territories.update(ids.region, { parentId: ids.denver }), /inside itself/);
  const list = await places.list();
  assert.deepEqual(list.map((entry) => entry.name), ['All of Steel Barrel', 'Front Range', 'Denver', 'Boulder', 'Lakewood', 'Steel Barrel Creamery Missoula']);
});

test('roles at places: company-wide abilities only from a company role', async () => {
  const roles = await permissions.list();
  const { nodes } = await places.load();
  const fran = await staffUsers.users.get(ids.franchisee);
  const atDenver = access.permissionsAt(fran, roles, nodes, `group:${ids.denver}`);
  assert.ok(atDenver.includes('orders.refund') && atDenver.includes('users.manage') && atDenver.includes('pricing.local'));
  assert.ok(!atDenver.includes('site.setup') && !atDenver.includes('catalog.edit') && !atDenver.includes('pricing.formulas'));
  assert.deepEqual(access.permissionsAt(fran, roles, nodes, `store:${ids.missoula}`), []);
  assert.equal(access.resolvePlace(fran, nodes, `store:${ids.missoula}`), `group:${ids.denver}`);
  assert.equal(access.resolvePlace(fran, nodes, `store:${ids.boulder}`), `store:${ids.boulder}`);
  // Someone saved before places: one role for the whole company, or at their territories.
  assert.deepEqual(access.assignmentsOf({ role: 'manager' }), [{ place: 'company', role: 'manager' }]);
  assert.deepEqual(access.assignmentsOf({ role: 'staff', territoryIds: [ids.denver] }), [{ place: `group:${ids.denver}`, role: 'staff' }]);
  assert.ok(!access.isCompanyOwner(fran));
  assert.equal((await staffUsers.owners()).length, 0, 'a franchise owner is not an owner of the whole company');
});

test('orders follow the place being looked at; older orders are the first store\'s', async () => {
  const seen = async (token, place) => (await call('GET', '/api/admin/orders', null, token, place)).body.orders.map((entry) => entry.customer.firstName).sort();
  assert.deepEqual(await seen(tokens.owner), ['Boulder', 'Lake', 'Older']);
  assert.deepEqual(await seen(tokens.owner, `group:${ids.denver}`), ['Boulder', 'Lake']);
  assert.deepEqual(await seen(tokens.Fran), ['Boulder', 'Lake']);
  assert.deepEqual(await seen(tokens.Fran, 'company'), ['Boulder', 'Lake'], 'asking for a place you can\'t see shows your own');
  assert.deepEqual(await seen(tokens.Lena), ['Lake']);
  assert.deepEqual(await seen(tokens.Max), ['Older']);
  const all = (await call('GET', '/api/admin/orders', null, tokens.owner)).body;
  assert.equal(all.multiStore, true);
  assert.equal(all.orders.find((entry) => entry._id === ids.oldOrder).storeLabel, 'Steel Barrel Creamery Missoula');
  // An order in another store can't be opened or changed.
  assert.equal((await call('GET', `/api/admin/orders/${ids.boulderOrder}/messages`, null, tokens.Lena)).status, 404);
  assert.equal((await call('GET', `/api/admin/orders/${ids.lakewoodOrder}/messages`, null, tokens.Lena)).status, 200);
  assert.equal((await call('PATCH', `/api/admin/orders/${ids.lakewoodOrder}`, { status: 'Ready' }, tokens.Max)).status, 404);
});

test('who am I: the places I can switch between', async () => {
  const fran = (await call('GET', '/api/admin/me', null, tokens.Fran)).body;
  assert.equal(fran.place.key, `group:${ids.denver}`);
  assert.deepEqual(fran.places.map((entry) => entry.name), ['Denver', 'Boulder', 'Lakewood']);
  assert.ok(!fran.admin.permissions.includes('site.setup'));
  const lena = (await call('GET', '/api/admin/me', null, tokens.Lena)).body;
  assert.deepEqual(lena.places.map((entry) => entry.name), ['Lakewood']);
  const owner = (await call('GET', '/api/admin/me', null, tokens.owner, `store:${ids.boulder}`)).body;
  assert.equal(owner.place.name, 'Boulder');
  assert.ok(owner.admin.permissions.includes('site.setup'), 'a company owner keeps company abilities when looking at one store');
});

test('tasks belong to a place; you see your place, what\'s inside it, and tasks given to you', async () => {
  const made = (await call('POST', '/api/admin/tasks', { title: 'Deep clean the dipping cabinet' }, tokens.Lena)).body.task;
  assert.equal(made.place, `store:${ids.lakewood}`);
  const forOrder = (await call('POST', '/api/admin/tasks', { title: 'Call Boulder customer', orderId: ids.boulderOrder }, tokens.Fran)).body.task;
  assert.equal(forOrder.place, `store:${ids.boulder}`);
  assert.equal((await call('POST', '/api/admin/tasks', { title: 'Sneaky', orderId: ids.boulderOrder }, tokens.Lena)).status, 403);
  await call('POST', '/api/admin/tasks', { title: 'Count Missoula sprinkles', assigneeId: ids.lena }, tokens.owner, `store:${ids.missoula}`);
  const titles = async (token, place) => (await call('GET', '/api/admin/tasks', null, token, place)).body.tasks.map((task) => task.title).sort();
  assert.deepEqual(await titles(tokens.Lena), ['Count Missoula sprinkles', 'Deep clean the dipping cabinet']);
  assert.deepEqual(await titles(tokens.Fran), ['Call Boulder customer', 'Deep clean the dipping cabinet']);
  assert.deepEqual(await titles(tokens.Max), ['Count Missoula sprinkles']);
  assert.equal((await call('DELETE', `/api/admin/tasks/${forOrder._id}`, null, tokens.Max)).status, 404);
});

test('sales roll up through the tree', async () => {
  const company = (await call('GET', '/api/admin/reports/sales', null, tokens.owner)).body;
  assert.equal(company.totals.orders, 3);
  assert.deepEqual(company.rollup.map((row) => [row.label, row.sales]), [['Front Range', 50], ['Steel Barrel Creamery Missoula', 10]]);
  const denver = (await call('GET', '/api/admin/reports/sales', null, tokens.Fran)).body;
  assert.equal(denver.totals.orders, 2);
  assert.deepEqual(denver.rollup.map((row) => [row.label, row.sales]), [['Boulder', 30], ['Lakewood', 20]]);
  assert.deepEqual(denver.storeOptions.map((entry) => entry.name).sort(), ['Boulder', 'Lakewood']);
  const lena = (await call('GET', '/api/admin/reports/sales', null, tokens.Lena)).body;
  assert.equal(lena.totals.orders, 1);
  assert.deepEqual(lena.rollup, []);
});

test('giving access: only places you manage, people inside them; roles are set company-wide', async () => {
  // The franchise owner can hire for their stores, not for Missoula or the company.
  const hired = await call('POST', '/api/admin/users', { email: 'bo@example.invalid', name: 'Bo', assignments: [{ place: `store:${ids.boulder}`, role: 'staff' }] }, tokens.Fran);
  assert.equal(hired.status, 201);
  assert.equal((await call('POST', '/api/admin/users', { email: 'x@example.invalid', name: 'X', assignments: [{ place: `store:${ids.missoula}`, role: 'staff' }] }, tokens.Fran)).status, 400);
  assert.equal((await call('POST', '/api/admin/users', { email: 'y@example.invalid', name: 'Y', assignments: [{ place: 'company', role: 'owner' }] }, tokens.Fran)).status, 400);
  // They can't change Max (Missoula) and only see people near Denver.
  assert.equal((await call('PATCH', `/api/admin/users/${ids.max}`, { name: 'Maxwell' }, tokens.Fran)).status, 403);
  const names = (await call('GET', '/api/admin/users', null, tokens.Fran)).body.users.map((user) => user.name).sort();
  assert.deepEqual(names, ['Bo', 'Fran', 'Lena']);
  // Roles (what Manager means) are the same everywhere: only from the whole-company view.
  assert.equal((await call('POST', '/api/admin/roles', { name: 'Shift lead', permissions: ['orders.view'] }, tokens.Fran)).status, 403);
  assert.equal((await call('POST', '/api/admin/roles', { name: 'Shift lead', permissions: ['orders.view'] }, tokens.owner)).status, 201);
  // Different roles at different places.
  const lena = await call('PATCH', `/api/admin/users/${ids.lena}`, { assignments: [{ place: `store:${ids.lakewood}`, role: 'manager' }, { place: `store:${ids.boulder}`, role: 'staff' }] }, tokens.Fran);
  assert.equal(lena.status, 200);
  const roles = await permissions.list();
  const { nodes } = await places.load();
  const saved = await staffUsers.users.get(ids.lena);
  assert.ok(access.permissionsAt(saved, roles, nodes, `store:${ids.lakewood}`).includes('orders.refund'));
  assert.ok(!access.permissionsAt(saved, roles, nodes, `store:${ids.boulder}`).includes('orders.refund'));
});

test('team chat: a room for each store and group, people near the place', async () => {
  const threads = (await call('GET', '/api/admin/team/threads', null, tokens.Lena, `store:${ids.lakewood}`)).body.threads;
  const rooms = threads.filter((thread) => thread.kind === 'place').map((thread) => thread.title).sort();
  assert.deepEqual(rooms, ['Denver', 'Front Range', 'Lakewood']);
  assert.equal((await call('GET', `/api/admin/team/messages?thread=place:store:${ids.missoula}`, null, tokens.Lena)).status, 403);
  assert.equal((await call('POST', '/api/admin/team/messages', { thread: `place:group:${ids.denver}`, text: 'Truck at 3' }, tokens.Lena)).status, 201);
  const team = (await call('GET', '/api/admin/team', null, tokens.Max)).body.team.map((entry) => entry.name);
  assert.ok(!team.includes('Lena') && team.includes('Max'));
});

test('website-wide reports only from the whole-company view', async () => {
  assert.equal((await call('GET', '/api/admin/traffic/settings', null, tokens.Fran)).status, 403);
  assert.equal((await call('GET', '/api/admin/traffic/settings', null, tokens.owner)).status, 200);
  assert.equal((await call('GET', '/api/admin/traffic/settings', null, tokens.owner, `store:${ids.boulder}`)).status, 403);
});

test('deleting a group keeps its people, one level up', async () => {
  await territories.remove(ids.denver);
  const fran = await staffUsers.users.get(ids.franchisee);
  assert.deepEqual(fran.assignments, [{ place: `group:${ids.region}`, role: 'owner' }]);
  const { nodes } = await places.load();
  assert.equal(nodes.get(`store:${ids.boulder}`).parent, `group:${ids.region}`);
});

test('people at a territory right under the company never end up with a role everywhere', async () => {
  const solo = await territories.create({ name: 'Solo' });
  const gus = await person('gus@example.invalid', 'Gus', [{ place: `group:${solo._id}`, role: 'owner' }]);
  await assert.rejects(territories.remove(solo._id), /Gus works at Solo/);
  assert.deepEqual((await staffUsers.users.get(gus._id)).assignments, [{ place: `group:${solo._id}`, role: 'owner' }]);
  // Missoula has no territory here, so its people would move to the whole company.
  await assert.rejects(stores.remove(ids.missoula), /works? at .*Missoula/);
});
