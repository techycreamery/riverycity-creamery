// Reports → Sales → Compare stores: each store's sales, change, orders, open
// orders, low stock and supplier spend, and groups adding up their stores.
// Run: node --test scripts/store-scorecard.test.cjs
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-scorecard-'));
process.env.MONGODB_URI = '';
process.env.NOTIFICATIONS_ENABLED = '';

const stores = require('../lib/stores');
const pricing = require('../lib/pricingEngine');
const places = require('../lib/places');
const scorecard = require('../lib/storeScorecard');

const hours = Object.fromEntries(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((day) => [day, { closed: false, open: '12:00', close: '22:00' }]));
const ids = {};
const at = (day) => `${day}T19:00:00.000Z`;
const order = (storeId, day, total, extra = {}) => ({ storeId, createdAt: at(day), total, status: 'Completed', fulfillmentMethod: 'pickup', ...extra });

before(async () => {
  ids.missoula = (await stores.list())[0]._id;
  ids.lakewood = (await stores.create({ name: 'Lakewood', address: { city: 'Lakewood', state: 'CO' }, hours, pickup: true, active: true }))._id;
  ids.boulder = (await stores.create({ name: 'Boulder', address: { city: 'Boulder', state: 'CO' }, hours, pickup: true, active: true }))._id;
  ids.denver = (await pricing.createTerritory({ name: 'Denver', storeIds: [ids.lakewood, ids.boulder] }))._id;
  ids.montana = (await pricing.createTerritory({ name: 'Montana', storeIds: [ids.missoula] }))._id;
  places.changed?.();
});

const given = () => ({
  orders: [
    order(ids.lakewood, '2027-01-10', 40, { fulfillmentMethod: 'delivery' }),
    order(ids.lakewood, '2027-01-11', 20, { refundedAmount: 5 }),
    order(ids.lakewood, '2027-01-12', 99, { status: 'Cancelled' }),
    order(ids.lakewood, '2027-01-03', 25),
    order(ids.boulder, '2027-01-10', 30, { status: 'Paid' }),
    order(undefined, '2027-01-10', 10)
  ],
  supplierOrders: [
    { storeId: ids.boulder, status: 'ordered', orderedAt: at('2027-01-09'), lines: [{ quantity: 2, unitCost: 12.5 }] },
    { storeId: ids.boulder, status: 'draft', lines: [{ quantity: 5, unitCost: 10 }] }
  ],
  stock: {
    [ids.lakewood]: [{ _id: 'cream', type: 'ingredient', name: 'Cream', onHand: 0, reorderAt: 2 }, { _id: 'cones', type: 'ingredient', name: 'Cones', onHand: 1, reorderAt: 3 }],
    [ids.boulder]: [{ _id: 'cream', type: 'ingredient', name: 'Cream', onHand: 9, reorderAt: 2 }],
    [ids.missoula]: []
  }
});

test('each store gets its own numbers; the company total adds them up', async () => {
  const data = await scorecard.report({ from: '2027-01-08', to: '2027-01-14', storeIds: [ids.missoula, ids.lakewood, ids.boulder], place: 'company' }, given());
  const lake = data.byStore.find((row) => row.id === ids.lakewood);
  assert.equal(lake.sales, 55, '40 + (20 - 5 refunded); cancelled left out');
  assert.equal(lake.orders, 2);
  assert.equal(lake.averageOrder, 27.5);
  assert.equal(lake.deliveryShare, 50);
  assert.equal(lake.previousSales, 25);
  assert.equal(lake.change, 120);
  assert.equal(lake.lowItems, 2);
  assert.equal(lake.outItems, 1);
  const boulder = data.byStore.find((row) => row.id === ids.boulder);
  assert.equal(boulder.openOrders, 1);
  assert.equal(boulder.supplierSpend, 25, 'drafts are not spending yet');
  assert.equal(boulder.change, null, 'nothing to compare with');
  const missoula = data.byStore.find((row) => row.id === ids.missoula);
  assert.equal(missoula.sales, 10, 'orders with no store belong to the home store');
  assert.equal(data.total.sales, 95);
  assert.deepEqual(data.byStore.map((row) => row.label), ['Lakewood', 'Boulder', 'Steel Barrel Creamery Missoula']);
  assert.deepEqual(data.byGroup.map((row) => [row.label, row.sales, row.storeCount]), [['Denver', 85, 2], ['Montana', 10, 1]]);
});

test('a territory sees only its own stores, and no group rows', async () => {
  const data = await scorecard.report({ from: '2027-01-08', to: '2027-01-14', storeIds: [ids.lakewood, ids.boulder], place: `group:${ids.denver}` }, given());
  assert.deepEqual(data.byStore.map((row) => row.label).sort(), ['Boulder', 'Lakewood']);
  assert.equal(data.byGroup.length, 0);
  assert.equal(data.total.sales, 85);
});

test('a backwards date range is refused', async () => {
  await assert.rejects(() => scorecard.report({ from: '2027-02-01', to: '2027-01-01', storeIds: [ids.lakewood], place: 'company' }, given()), /start date is after/);
});
