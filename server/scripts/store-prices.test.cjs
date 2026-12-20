// Each store sells at its own approved prices: the website's sizes, checkout's
// total and the order's store follow the pickup store, or the store that
// delivers to the ZIP. A flavor can be unavailable at one store only.
// Run: node --test scripts/store-prices.test.cjs
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-store-prices-'));
process.env.MONGODB_URI = '';
process.env.NOTIFICATIONS_ENABLED = '';
process.env.ADMIN_TOKEN_SECRET = crypto.randomBytes(24).toString('hex');

const store = require('../lib/store');
const stores = require('../lib/stores');
const flavorPrices = require('../lib/flavorPrices');
const { priceOrder } = require('../lib/orderPayload');
const delivery = require('../lib/delivery');

const hours = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => [day, { open: '12:00', close: '21:00', closed: false }]));
const ids = {};

before(async () => {
  const [home] = await stores.list().then((list) => (list.length ? list : require('../lib/stores').ensureDefault?.() || list));
  ids.home = home?._id || (await stores.create({ name: 'Missoula', address: { city: 'Missoula' }, hours, pickup: true, active: true }))._id;
  await store.collection('store_stock_settings').insert({ _id: 'home', storeId: ids.home });
  ids.boulder = (await stores.create({ name: 'Boulder', address: { city: 'Boulder', state: 'CO' }, hours, pickup: true, active: true, deliveryZips: '80301 80302', deliveryFee: '5' }))._id;

  const product = await store.collection('catalog_items').insert({ type: 'sellable', name: 'Cookie Dough', siteFlavor: 'Cookie Dough', onlineSale: true, sizes: [{ id: 'p', name: 'Pint', price: 7.95 }] });
  ids.product = product._id;
  const approved = store.collection('approved_prices');
  await approved.insert({ _id: `${ids.home}:${ids.product}:p`, storeId: ids.home, productId: ids.product, lineId: 'p', price: 7.95 });
  await approved.insert({ _id: `${ids.boulder}:${ids.product}:p`, storeId: ids.boulder, productId: ids.product, lineId: 'p', price: 9.5 });
  await flavorPrices.reload();
});

const pint = [{ productId: 'take-home', name: 'Cookie Dough', flavor: 'Cookie Dough', size: 'Pint', quantity: 2 }];

test('the website shows each store its own prices', () => {
  assert.equal(flavorPrices.allFlavorSizes()['Cookie Dough'][0].price, 7.95);
  assert.equal(flavorPrices.allFlavorSizes(ids.boulder)['Cookie Dough'][0].price, 9.5);
  assert.equal(flavorPrices.allFlavorSizes('no-such-store')['Cookie Dough'][0].price, 7.95);
});

test('pickup is charged at the pickup store', async () => {
  const home = await priceOrder({ fulfillmentMethod: 'pickup', storeId: ids.home, items: pint }, { paid: true });
  const boulder = await priceOrder({ fulfillmentMethod: 'pickup', storeId: ids.boulder, items: pint }, { paid: true });
  assert.equal(home.subtotal, 15.9);
  assert.equal(boulder.subtotal, 19);
  assert.equal(boulder.storeId, ids.boulder);
});

test('delivery goes to the store that delivers to the ZIP, at its prices and fee', async () => {
  const quote = await delivery.deliveryQuote('80302');
  assert.equal(quote.storeId, ids.boulder);
  assert.equal(quote.cents, 500);
  const priced = await priceOrder({ fulfillmentMethod: 'delivery', deliveryZip: '80302', items: pint }, { paid: true });
  assert.equal(priced.storeId, ids.boulder);
  assert.equal(priced.deliveryFee, 5);
  assert.equal(priced.subtotal, 19);
  // The home store still delivers the usual Missoula ZIPs.
  const missoula = await priceOrder({ fulfillmentMethod: 'delivery', deliveryZip: '59801', items: pint }, { paid: true });
  assert.equal(missoula.storeId, ids.home);
  assert.equal(missoula.deliveryFee, 7);
  await assert.rejects(() => priceOrder({ fulfillmentMethod: 'delivery', deliveryZip: '10001', items: pint }, { paid: true }), /don't deliver to 10001/);
  const zones = await delivery.allDeliveryZones();
  assert.ok(zones.some((zone) => zone.zip === '80301' && zone.fee === 5));
  assert.ok(zones.some((zone) => zone.zip === '59801' && zone.fee === 7));
});

test('a flavor unavailable at one store is refused there only', async () => {
  const reason = await store.collection('unavailable_reasons').insert({ name: 'Sold out' });
  await store.collection('store_availability').insert({ _id: `${ids.boulder}:${ids.product}`, storeId: ids.boulder, productId: ids.product, available: false, reasonId: reason._id });
  await flavorPrices.reload();
  assert.equal(flavorPrices.allFlavorStatus(ids.boulder)['Cookie Dough'].available, false);
  assert.equal(flavorPrices.allFlavorStatus(ids.boulder)['Cookie Dough'].reason, 'Sold out');
  assert.equal(flavorPrices.allFlavorStatus()['Cookie Dough'].available, true);
  await assert.rejects(() => priceOrder({ fulfillmentMethod: 'pickup', storeId: ids.boulder, items: pint }, { paid: true }), /sold out/);
  const home = await priceOrder({ fulfillmentMethod: 'pickup', storeId: ids.home, items: pint }, { paid: true });
  assert.equal(home.subtotal, 15.9);
});

test('a store saves its delivery ZIPs and fee, and rejects a bad ZIP', async () => {
  const saved = await stores.get(ids.boulder);
  assert.deepEqual(saved.deliveryZips, ['80301', '80302']);
  assert.equal(saved.deliveryFee, 5);
  await assert.rejects(() => stores.update(ids.boulder, { deliveryZips: '8030' }), /5-digit/);
});
