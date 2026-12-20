// Stock that keeps itself up to date: sales count down (and come back when
// cancelled), making adds and uses ingredients, low levels make tasks and add
// to the production schedule.
// Run: node --test scripts/inventory.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-stock-'));
process.env.MONGODB_URI = '';
const store = require('../lib/store');
const catalog = require('../lib/catalog');
const stock = require('../lib/inventory');
const orders = require('../lib/orders');
const production = require('../lib/production');

const items = store.collection('catalog_items');
const tasks = store.collection('tasks');

async function setup() {
  const all = [];
  const add = async (input) => {
    const saved = await items.insert(catalog.cleanItem(input, all));
    all.push(saved);
    return saved;
  };
  const cream = await add({ type: 'ingredient', name: 'Cream', cost: 10, quantity: 1, unit: 'gallon', onHand: 4, reorderAt: 1, fillTo: 6 });
  const sugar = await add({ type: 'ingredient', name: 'Sugar', cost: 5, quantity: 1000, unit: 'g', onHand: 5000 });
  const cups = await add({ type: 'ingredient', name: 'Pint cups', cost: 0.2, quantity: 1, unit: 'each', onHand: 100, reorderAt: 20 });
  // 1 gallon of base: 1 gallon of cream and 800 g of sugar.
  const base = await add({ type: 'product', name: 'Vanilla', yieldQuantity: 1, yieldUnit: 'gallon', components: [{ itemId: cream._id, quantity: 1, unit: 'gallon' }, { itemId: sugar._id, quantity: 800, unit: 'g' }] });
  const pints = await add({
    type: 'sellable', kind: 'ice-cream', name: 'Vanilla', siteFlavor: 'Vanilla', recipeId: base._id, onlineSale: true,
    components: [{ itemId: cups._id, quantity: 1, unit: 'each' }],
    sizes: [{ name: 'Pint', price: 7.95, quantity: 1, unit: 'pint', onHand: 6, reorderAt: 4, fillTo: 12 }, { name: 'Quart', price: 11.95, quantity: 1, unit: 'quart' }]
  });
  return { cream, sugar, cups, base, pints };
}

const fresh = async (id) => items.get(id);
const pintLine = (item) => item.sizes.find((line) => line.name === 'Pint');

test('levels: blank or from 0; Fill to above Low at', () => {
  assert.deepEqual(catalog.cleanLevels({ reorderAt: '4', fillTo: '' }), { reorderAt: 4, fillTo: null });
  assert.throws(() => catalog.cleanLevels({ reorderAt: 5, fillTo: 5 }), /Fill to must be more than Low at/);
  assert.throws(() => catalog.cleanLevels({ reorderAt: -1 }), /Low at must be a number/);
  assert.equal(stock.fillTarget({ reorderAt: 4, fillTo: null }), 8);
  assert.equal(stock.fillTarget({ reorderAt: 0, fillTo: null }), 1);
});

test('sales count down once, a cancel puts them back, and low makes a task', async () => {
  const { pints } = await setup();
  const order = await orders.create({ items: [{ productId: 'take-home', name: 'Vanilla', flavor: 'Vanilla', size: 'Pint', quantity: 3, price: 7.95 }, { productId: 'take-home', name: 'Vanilla', flavor: 'Vanilla', size: 'Quart', quantity: 1, price: 11.95 }], status: 'Paid', customer: { firstName: 'Test' }, total: 35.8 });
  await orders.updateWithHistory(String(order._id), { status: 'Ready' }, { type: 'status', by: 'Kai' });
  let item = await fresh(pints._id);
  assert.equal(pintLine(item).onHand, 3); // 6 - 3; the quart isn't counted, so it's left alone
  assert.equal(item.sizes.find((line) => line.name === 'Quart').onHand, null);
  // Ready -> Completed doesn't take it twice.
  await orders.updateWithHistory(String(order._id), { status: 'Completed' }, { type: 'status', by: 'Kai' });
  assert.equal(pintLine(await fresh(pints._id)).onHand, 3);
  // 3 is under Low at 4: one task to make more, filling back to 12.
  const low = (await tasks.list()).filter((task) => task.catalogItemId === pints._id);
  assert.equal(low.length, 1);
  assert.equal(low[0].title, 'Make more Vanilla (Pint)');
  assert.match(low[0].notes, /3 each on hand\. Get 9 more to fill it back to 12/);
  // Cancelled: the 3 come back.
  await orders.updateWithHistory(String(order._id), { status: 'Cancelled' }, { type: 'status', by: 'Kai' });
  assert.equal(pintLine(await fresh(pints._id)).onHand, 6);
  const history = await stock.history({ itemId: pints._id });
  assert.deepEqual(history.map((entry) => [entry.reason, entry.change]), [['return', 3], ['sale', -3]]);
  assert.ok(history.every((entry) => entry.orderId === String(order._id)));
});

test('making pints adds them and uses the recipe and the cups', async () => {
  await store.collection('catalog_items').list().then((list) => Promise.all(list.map((entry) => items.remove(entry._id))));
  const { cream, sugar, cups, pints } = await setup();
  // 8 pints = 1 gallon of base: 1 gallon of cream, 800 g of sugar, 8 cups.
  await stock.made({ itemId: pints._id, lineId: pintLine(pints).id, count: 8, by: 'Kai' });
  assert.equal(pintLine(await fresh(pints._id)).onHand, 14);
  assert.equal((await fresh(cream._id)).onHand, 3);
  assert.equal((await fresh(sugar._id)).onHand, 4200);
  assert.equal((await fresh(cups._id)).onHand, 92);
  // Making 2 more gallons of base straight from the recipe takes cream to 1: low.
  const { base } = { base: (await items.list()).find((entry) => entry.type === 'product') };
  await stock.made({ itemId: base._id, count: 2, by: 'Kai' });
  assert.equal((await fresh(cream._id)).onHand, 1);
  const creamTask = (await tasks.list()).find((task) => task.catalogItemId === cream._id);
  assert.equal(creamTask.title, 'Order more Cream');
  assert.match(creamTask.notes, /Get 5 more to fill it back to 6/);
  assert.throws(() => { throw new stock.StockError('x'); });
  await assert.rejects(stock.made({ itemId: pints._id, count: 0 }), /how many were made/);
});

test('production: low sizes are added to the schedule to fill stock', async () => {
  const list = await items.list();
  const pints = list.find((entry) => entry.type === 'sellable');
  await items.update(pints._id, { sizes: pints.sizes.map((line) => (line.name === 'Pint' ? { ...line, onHand: 2 } : line)) });
  const all = await items.list();
  const lines = production.stockLinesOf(all);
  assert.equal(lines['Vanilla|Pint'].onHand, 2);
  // No orders at all: the pint is low (2 <= 4), so make 10 to fill to 12.
  const plan = production.buildPlan([], {}, all, undefined, lines);
  const row = plan.rows.find((entry) => entry.key === 'Vanilla|Pint');
  assert.deepEqual([row.forOrders, row.forStock, row.toMake, row.lineId], [0, 10, 10, pintLine(pints).id]);
  assert.ok(plan.batches.find((batch) => batch.flavor === 'Vanilla'));
  // An order for 5: 3 short for the order, then fill to 12 from 0.
  const order = { _id: 'o1', status: 'Paid', paymentStatus: 'paid', amountPaid: 40, total: 40, items: [{ flavor: 'Vanilla', size: 'Pint', quantity: 5 }] };
  const withOrder = production.buildPlan([order], {}, all, { includeUnpaid: true, picks: {} }, lines).rows.find((entry) => entry.key === 'Vanilla|Pint');
  assert.deepEqual([withOrder.forOrders, withOrder.forStock, withOrder.toMake], [3, 12, 15]);
});
