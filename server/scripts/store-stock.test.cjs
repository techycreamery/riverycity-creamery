// Stock at each store: counts, levels, sales, making, low-stock tasks, supplier
// orders and production are per store; Missoula (home) keeps its counts as before.
// Run: node --test scripts/store-stock.test.cjs
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-store-stock-'));
process.env.MONGODB_URI = '';
process.env.NOTIFICATIONS_ENABLED = '';
process.env.ADMIN_EMAIL = 'test-owner@example.invalid';
process.env.ADMIN_PASSWORD = `test-${crypto.randomBytes(8).toString('hex')}`;
process.env.ADMIN_TOKEN_SECRET = crypto.randomBytes(24).toString('hex');

const express = require('express');
const store = require('../lib/store');
const catalog = require('../lib/catalog');
const stores = require('../lib/stores');
const pricing = require('../lib/pricingEngine');
const staffUsers = require('../lib/staffUsers');
const storeStock = require('../lib/storeStock');
const stock = require('../lib/inventory');
const orders = require('../lib/orders');
const supplierOrders = require('../lib/supplierOrders');

const items = store.collection('catalog_items');
const tasks = store.collection('tasks');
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
const pint = (item) => item.sizes.find((line) => line.name === 'Pint');

before(async () => {
  ids.missoula = (await stores.list())[0]._id;
  const hours = Object.fromEntries(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((day) => [day, { closed: false, open: '12:00', close: '22:00' }]));
  ids.lakewood = (await stores.create({ name: 'Lakewood', address: { street: '1 Main St', city: 'Lakewood', state: 'CO' }, hours, pickup: true, active: true }))._id;
  ids.denver = (await pricing.createTerritory({ name: 'Denver', storeIds: [ids.lakewood] }))._id;
  ids.supplier = (await store.collection('suppliers').insert({ name: 'Dairy Co', orderMethod: 'email', orderEmail: 'orders@example.invalid', deliveryDays: [], accountNumber: 'A-1' }))._id;

  const all = [];
  const add = async (input) => {
    const saved = await items.insert(catalog.cleanItem(input, all));
    all.push(saved);
    return saved;
  };
  ids.cream = (await add({ type: 'ingredient', name: 'Cream', cost: 10, quantity: 1, unit: 'gallon', onHand: 4, reorderAt: 1, fillTo: 6, supplierId: ids.supplier }))._id;
  ids.base = (await add({ type: 'product', name: 'Vanilla base', yieldQuantity: 1, yieldUnit: 'gallon', components: [{ itemId: ids.cream, quantity: 1, unit: 'gallon' }] }))._id;
  ids.pints = (await add({ type: 'sellable', kind: 'ice-cream', name: 'Vanilla', siteFlavor: 'Vanilla', recipeId: ids.base, onlineSale: true, sizes: [{ name: 'Pint', price: 7.95, quantity: 1, unit: 'pint', onHand: 6, reorderAt: 4, fillTo: 12 }] }))._id;

  const app = express();
  app.use(express.json());
  app.use('/api/admin', require('../routes/adminRoutes'));
  app.use('/api/admin', require('../routes/officeRoutes'));
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  tokens.owner = (await call('POST', '/api/admin/login', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD })).body.token;
  const { token } = await staffUsers.invite({ email: 'lena@example.invalid', name: 'Lena', assignments: [{ place: `store:${ids.lakewood}`, role: 'manager' }] }, null);
  tokens.lena = (await staffUsers.finishSetup(token, `Pw-${crypto.randomBytes(6).toString('hex')}!9a`)).token;
});
after(() => server?.close());

test('the home store is pinned and keeps its counts on the item; another store starts blank', async () => {
  assert.equal(await storeStock.homeStoreId(), ids.missoula);
  const home = await storeStock.at('');
  assert.equal(home.home, true);
  assert.equal(pint(await home.get(ids.pints)).onHand, 6);
  const lake = await storeStock.at(ids.lakewood);
  const item = await lake.get(ids.pints);
  assert.equal(pint(item).onHand, null);
  assert.equal(pint(item).reorderAt, null);
  assert.equal(item.name, 'Vanilla', 'everything but stock is the company\'s');
});

test('counting and levels at Lakewood leave Missoula alone', async () => {
  const H = { 'X-Place': `store:${ids.lakewood}` };
  const counted = await call('PATCH', `/api/admin/catalog/${ids.cream}/stock`, { onHand: 3 }, tokens.owner, H);
  assert.equal(counted.status, 200);
  assert.equal(counted.body.item.onHand, 3);
  assert.equal((await items.get(ids.cream)).onHand, 4, 'Missoula still has 4');
  // The product form from Lakewood: levels and counts are Lakewood's; the name is everyone's.
  const current = (await call('GET', '/api/admin/catalog', null, tokens.owner, H)).body;
  assert.equal(current.stockStore.name, 'Lakewood');
  const pints = current.items.find((item) => item._id === ids.pints);
  const saved = await call('PATCH', `/api/admin/catalog/${ids.pints}`, { ...pints, name: 'Vanilla Bean', sizes: pints.sizes.map((line) => ({ ...line, onHand: 10, reorderAt: 5, fillTo: 15 })) }, tokens.owner, H);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const home = await items.get(ids.pints);
  assert.equal(home.name, 'Vanilla Bean');
  assert.deepEqual([pint(home).onHand, pint(home).reorderAt, pint(home).fillTo], [6, 4, 12]);
  const lake = await (await storeStock.at(ids.lakewood)).get(ids.pints);
  assert.deepEqual([pint(lake).onHand, pint(lake).reorderAt, pint(lake).fillTo], [10, 5, 15]);
});

test('a Lakewood sale comes off Lakewood; running low makes a Lakewood task and draft', async () => {
  const order = await orders.create({ storeId: ids.lakewood, storeName: 'Lakewood', items: [{ productId: 'take-home', name: 'Vanilla', flavor: 'Vanilla', size: 'Pint', quantity: 6, price: 7.95 }], status: 'Paid', customer: { firstName: 'Test' }, total: 47.7 });
  await orders.updateWithHistory(String(order._id), { status: 'Ready' }, { type: 'status', by: 'Kai' });
  assert.equal(pint(await (await storeStock.at(ids.lakewood)).get(ids.pints)).onHand, 4);
  assert.equal(pint(await items.get(ids.pints)).onHand, 6, 'Missoula untouched');
  const low = (await tasks.list()).filter((task) => task.catalogItemId === ids.pints);
  assert.equal(low.length, 1);
  assert.equal(low[0].place, `store:${ids.lakewood}`);
  assert.match(low[0].notes, /4 each on hand\. Get 11 more to fill it back to 15/);
  // Cancel: back to Lakewood.
  await orders.updateWithHistory(String(order._id), { status: 'Cancelled' }, { type: 'status', by: 'Kai' });
  assert.equal(pint(await (await storeStock.at(ids.lakewood)).get(ids.pints)).onHand, 10);

  // Cream at Lakewood: 3 counted, no levels there yet, so using 3 gallons (out) asks for more.
  await stock.made({ itemId: ids.base, count: 3, by: 'Kai', storeId: ids.lakewood });
  assert.equal((await (await storeStock.at(ids.lakewood)).get(ids.cream)).onHand, 0);
  assert.equal((await items.get(ids.cream)).onHand, 4);
  const drafts = (await supplierOrders.list()).filter((entry) => entry.status === 'draft');
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].storeId, ids.lakewood);
  assert.equal(drafts[0].storeName, 'Lakewood');
  assert.match(supplierOrders.orderText(drafts[0], { accountNumber: 'A-1' }, await supplierOrders.shipToFor(drafts[0])), /Deliver to: Lakewood, 1 Main St, Lakewood, CO/);
});

test('Missoula low stock is a Missoula task and its own draft', async () => {
  await stock.adjust({ itemId: ids.cream, change: -3, reason: 'used', by: 'Kai' });
  const drafts = (await supplierOrders.list()).filter((entry) => entry.status === 'draft');
  assert.deepEqual(drafts.map((entry) => entry.storeId).sort(), [ids.lakewood, ids.missoula].sort());
  const creamTasks = (await tasks.list()).filter((task) => task.catalogItemId === ids.cream);
  assert.deepEqual(creamTasks.map((task) => task.place || `store:${ids.missoula}`).sort(), [`store:${ids.lakewood}`, `store:${ids.missoula}`].sort());
});

test('the Stock, Supplier orders and Production screens follow the store', async () => {
  const lena = (url) => call('GET', url, null, tokens.lena);
  const stockScreen = (await lena('/api/admin/stock')).body;
  assert.equal(stockScreen.stockStore.name, 'Lakewood');
  assert.ok(stockScreen.moves.length && stockScreen.moves.every((move) => move.storeId === ids.lakewood));
  assert.ok(stockScreen.low.some((entry) => entry.name === 'Cream'));
  const orderList = (await lena('/api/admin/supplier-orders')).body.orders;
  assert.deepEqual(orderList.map((entry) => entry.storeName), ['Lakewood']);
  const missoulaDraft = (await supplierOrders.list([ids.missoula]))[0];
  assert.equal((await call('POST', `/api/admin/supplier-orders/${missoulaDraft._id}/cancel`, {}, tokens.lena)).status, 404);
  // Receiving the Lakewood order adds to Lakewood.
  const lakeDraft = orderList[0];
  assert.equal((await call('POST', `/api/admin/supplier-orders/${lakeDraft._id}/send`, { how: 'phone' }, tokens.lena)).status, 200);
  assert.equal((await call('POST', `/api/admin/supplier-orders/${lakeDraft._id}/receive`, {}, tokens.lena)).status, 200);
  assert.equal((await (await storeStock.at(ids.lakewood)).get(ids.cream)).onHand, lakeDraft.lines[0].quantity);
  assert.equal((await items.get(ids.cream)).onHand, 1);
  // Production: Lakewood's pints, not Missoula's.
  const plan = (await lena('/api/admin/production')).body;
  assert.equal(plan.stockStore.name, 'Lakewood');
  // The whole company: the stock picker chooses, home by default.
  const company = (await call('GET', '/api/admin/stock', null, tokens.owner)).body;
  assert.equal(company.stockStore.id, ids.missoula);
  assert.equal(company.stockStores.length, 2);
  const picked = (await call('GET', '/api/admin/stock', null, tokens.owner, { 'X-Stock-Store': ids.lakewood })).body;
  assert.equal(picked.stockStore.id, ids.lakewood);
  // Lena can't pick Missoula.
  assert.equal((await call('GET', '/api/admin/stock', null, tokens.lena, { 'X-Stock-Store': ids.missoula })).body.stockStore.id, ids.lakewood);
});
