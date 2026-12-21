// Equipment at each store: the home store has everything until told
// otherwise; other stores have nothing until it's marked there. Each store
// keeps its own count, place, condition and note.
// Run: node --test scripts/store-equipment.test.cjs
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-store-equipment-'));
process.env.MONGODB_URI = '';
process.env.NOTIFICATIONS_ENABLED = '';
process.env.ADMIN_TOKEN_SECRET = crypto.randomBytes(24).toString('hex');

const store = require('../lib/store');
const stores = require('../lib/stores');
const storeEquipment = require('../lib/storeEquipment');

const hours = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => [day, { open: '12:00', close: '21:00', closed: false }]));
const ids = {};
let freezer;

before(async () => {
  ids.home = (await stores.create({ name: 'Missoula', address: { city: 'Missoula' }, hours, pickup: true, active: true }))._id;
  await store.collection('store_stock_settings').insert({ _id: 'home', storeId: ids.home });
  ids.boulder = (await stores.create({ name: 'Boulder', address: { city: 'Boulder', state: 'CO' }, hours, pickup: true, active: true }))._id;
  freezer = await store.collection('catalog_items').insert({ type: 'equipment', name: 'Batch freezer', location: 'Back wall' });
});

test('home has it where the item says; other stores do not', async () => {
  const at = (await storeEquipment.atStores([freezer], [ids.home, ids.boulder]))[freezer._id];
  assert.equal(at[ids.home].has, true);
  assert.equal(at[ids.home].location, 'Back wall');
  assert.equal(at[ids.home].status, 'working');
  assert.equal(at[ids.boulder].has, false);
  assert.equal(at[ids.boulder].count, 0);
});

test('each store keeps its own count, place and condition', async () => {
  const saved = await storeEquipment.save(ids.boulder, freezer, { has: true, count: '2', location: 'Prep room', status: 'needs-repair', note: 'Dasher squeaks' }, 'Bo');
  assert.deepEqual({ ...saved, updatedAt: '' }, { has: true, count: 2, location: 'Prep room', status: 'needs-repair', note: 'Dasher squeaks', updatedBy: 'Bo', updatedAt: '' });
  const at = (await storeEquipment.atStores([freezer], [ids.home, ids.boulder]))[freezer._id];
  assert.equal(at[ids.home].status, 'working');
  assert.equal(at[ids.home].location, 'Back wall');
  assert.equal(at[ids.boulder].count, 2);
});

test('marking it gone clears the count and condition; bad counts are refused', async () => {
  const gone = await storeEquipment.save(ids.home, freezer, { has: false, count: 3, status: 'out-of-service' });
  assert.equal(gone.has, false);
  assert.equal(gone.count, 0);
  assert.equal(gone.status, 'working');
  await assert.rejects(storeEquipment.save(ids.home, freezer, { has: true, count: '0' }), /whole number/);
  await assert.rejects(storeEquipment.save(ids.home, { _id: 'x', type: 'ingredient' }, { has: true }), /no longer exists/);
});

test('deleting the equipment removes its store records', async () => {
  await storeEquipment.removeItem(freezer._id);
  const left = (await store.collection('store_equipment').list()).filter((doc) => doc.itemId === freezer._id);
  assert.equal(left.length, 0);
});
