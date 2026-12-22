// Shop supplies (containers, lids, spoons): saved as ingredients marked supply,
// so they count, run low and go on supplier orders the same way.
// Run: node --test scripts/supplies.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-supplies-'));
process.env.MONGODB_URI = '';
process.env.NOTIFICATIONS_ENABLED = '';
const catalog = require('../lib/catalog');
const store = require('../lib/store');
const inventory = require('../lib/inventory');
const supplierOrders = require('../lib/supplierOrders');

test('a supply is saved as one, an ingredient is not', () => {
  const lid = catalog.cleanItem({ type: 'ingredient', supply: true, name: 'Pint lid', category: 'Lids', cost: '40', quantity: '500', unit: 'each' });
  assert.equal(lid.supply, true);
  assert.equal(lid.category, 'Lids');
  assert.equal(catalog.cleanItem({ type: 'ingredient', name: 'Sugar', quantity: '1', unit: 'lb' }).supply, false);
  assert.equal(catalog.describe([{ _id: 'l', ...lid }])[0].unitCost, 0.08);
});

test('a low supply shows as low and goes on its supplier order', async () => {
  await store.collection('stores').insert({ _id: 'home', name: 'Missoula', address: { city: 'Missoula' }, active: true });
  const supplier = await store.collection('suppliers').insert({ name: 'Paper Co', orderMethod: 'email' });
  const spoons = await store.collection('catalog_items').insert(catalog.cleanItem({ type: 'ingredient', supply: true, name: 'Spoons', category: 'Serving', cost: '20', quantity: '1000', unit: 'each', onHand: 300, reorderAt: 200, fillTo: 1200, supplierId: supplier._id }));
  await inventory.adjust({ itemId: spoons._id, change: -150, reason: 'count', by: 'Kai' });
  const low = inventory.lowList(await store.collection('catalog_items').list());
  assert.equal(low.length, 1);
  assert.equal(low[0].made, false);
  assert.equal(low[0].toFill, 1050);
  const [order] = await supplierOrders.list();
  assert.equal(order.supplierId, supplier._id);
  assert.equal(order.lines[0].itemId, spoons._id);
});

test('a product can use a supply, and making it takes one', async () => {
  const items = store.collection('catalog_items');
  const cup = await items.insert(catalog.cleanItem({ type: 'ingredient', supply: true, name: 'Sundae cup', cost: '10', quantity: '100', unit: 'each', onHand: 50 }));
  const sundae = await items.insert(catalog.cleanItem({ type: 'sellable', name: 'Sundae', price: 6, components: [{ itemId: cup._id, quantity: 1, unit: 'each' }] }, await items.list()));
  await inventory.made({ itemId: sundae._id, count: 3, by: 'Kai' });
  assert.equal((await items.get(cup._id)).onHand, 47);
});
