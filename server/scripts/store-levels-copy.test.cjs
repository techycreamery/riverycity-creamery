// A new store starts with another store's Low at / Fill to levels (never its
// counts), and a store can copy them later, keeping or replacing its own.
// Run: node --test scripts/store-levels-copy.test.cjs
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-levels-copy-'));
process.env.MONGODB_URI = '';
process.env.NOTIFICATIONS_ENABLED = '';
process.env.ADMIN_TOKEN_SECRET = crypto.randomBytes(24).toString('hex');

const store = require('../lib/store');
const stores = require('../lib/stores');
const storeStock = require('../lib/storeStock');

const hours = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => [day, { open: '12:00', close: '21:00', closed: false }]));
const ids = {};

before(async () => {
  ids.home = (await stores.create({ name: 'Missoula', address: { city: 'Missoula' }, hours, pickup: true, active: true }))._id;
  await store.collection('store_stock_settings').insert({ _id: 'home', storeId: ids.home });
  const items = store.collection('catalog_items');
  ids.cream = (await items.insert({ type: 'ingredient', name: 'Cream', unit: 'gallon', quantity: 1, onHand: 12, reorderAt: 4, fillTo: 10 }))._id;
  ids.sugar = (await items.insert({ type: 'ingredient', name: 'Sugar', unit: 'lb', quantity: 1, onHand: 3 }))._id;
  ids.pints = (await items.insert({ type: 'sellable', name: 'Vanilla', sizes: [{ id: 'p', name: 'Pint', price: 8, onHand: 20, reorderAt: 6, fillTo: 24 }, { id: 'q', name: 'Quart', price: 14, onHand: 5 }] }))._id;
  ids.boulder = (await stores.create({ name: 'Boulder', address: { city: 'Boulder', state: 'CO' }, hours, pickup: true, active: true }))._id;
});

test('levels copy to an empty store, counts do not', async () => {
  const result = await storeStock.copyLevels(ids.home, ids.boulder);
  assert.deepEqual(result, { copied: 2, kept: 0 });
  const boulder = await storeStock.at(ids.boulder);
  const cream = await boulder.get(ids.cream);
  assert.equal(cream.reorderAt, 4);
  assert.equal(cream.fillTo, 10);
  assert.equal(cream.onHand, null);
  const sugar = await boulder.get(ids.sugar);
  assert.equal(sugar.reorderAt, null);
  const pints = await boulder.get(ids.pints);
  assert.equal(pints.sizes[0].reorderAt, 6);
  assert.equal(pints.sizes[0].fillTo, 24);
  assert.equal(pints.sizes[0].onHand, null);
  assert.equal(pints.sizes[1].reorderAt, null);
});

test('levels already set stay unless replace is asked for', async () => {
  const boulder = await storeStock.at(ids.boulder);
  await boulder.save(ids.cream, { reorderAt: 2, fillTo: 5 });
  assert.deepEqual(await storeStock.copyLevels(ids.home, ids.boulder), { copied: 0, kept: 2 });
  assert.equal((await boulder.get(ids.cream)).reorderAt, 2);
  assert.deepEqual(await storeStock.copyLevels(ids.home, ids.boulder, { replace: true }), { copied: 2, kept: 0 });
  assert.equal((await boulder.get(ids.cream)).reorderAt, 4);
});

test('copying into the home store keeps its counts and other sizes', async () => {
  const boulder = await storeStock.at(ids.boulder);
  await boulder.save(ids.sugar, { reorderAt: 1, fillTo: 8 });
  await boulder.save(ids.pints, { sizes: [{ id: 'q', reorderAt: 2, fillTo: 6 }] });
  assert.deepEqual(await storeStock.copyLevels(ids.boulder, ids.home), { copied: 2, kept: 2 });
  const items = store.collection('catalog_items');
  const sugar = await items.get(ids.sugar);
  assert.equal(sugar.reorderAt, 1);
  assert.equal(sugar.onHand, 3);
  const pints = await items.get(ids.pints);
  assert.equal(pints.sizes[0].onHand, 20);
  assert.equal(pints.sizes[0].reorderAt, 6);
  assert.equal(pints.sizes[1].reorderAt, 2);
  assert.equal(pints.sizes[1].onHand, 5);
});
