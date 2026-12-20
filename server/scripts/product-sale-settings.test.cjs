// Products: for sale online / in store, available (with a reason), the pictures
// the website shows, and checkout refusing what can't be ordered.
// Run: node --test scripts/product-sale-settings.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-sale-'));
process.env.MONGODB_URI = '';
const catalog = require('../lib/catalog');
const flavorPrices = require('../lib/flavorPrices');
const stock = require('../lib/stock');
const pricing = require('../lib/pricing');
const reasons = require('../lib/unavailableReasons');
const media = require('../lib/media');
const { plan } = require('./product-sale-settings.cjs');

const product = (fields) => catalog.cleanItem({ type: 'sellable', kind: 'ice-cream', name: 'Chocolate', price: '7.95', ...fields }, []);

test('sale settings: online and in store, older products follow "active"', () => {
  const both = product({});
  assert.equal(both.onlineSale, true);
  assert.equal(both.inStoreSale, true);
  const old = product({ active: false });
  assert.equal(old.onlineSale, false);
  assert.equal(old.active, false);
  const storeOnly = product({ onlineSale: false, inStoreSale: true });
  assert.equal(storeOnly.active, true, 'still selling somewhere');
});

test('unavailable needs a reason; available clears it', () => {
  assert.throws(() => product({ available: false }), /why it's unavailable/);
  assert.equal(product({ available: false, unavailableReasonId: 'r1' }).unavailableReasonId, 'r1');
  assert.equal(product({ available: true, unavailableReasonId: 'r1' }).unavailableReasonId, '');
});

test('website pictures: only ours, at most two on hover, more is a carousel', () => {
  const file = 'a'.repeat(32) + '.jpg';
  const two = product({ sitePhotos: ['asset:chocolate_top.jpg', file, 'https://elsewhere.com/x.jpg', file], photoStyle: 'hover' });
  assert.deepEqual(two.sitePhotos, ['asset:chocolate_top.jpg', file]);
  assert.equal(two.photoStyle, 'hover');
  const three = product({ sitePhotos: ['asset:a.jpg', 'asset:b.png', 'asset:containers/c.png'], photoStyle: 'hover' });
  assert.equal(three.photoStyle, 'carousel');
});

test('the website, app and checkout follow each flavor product', async () => {
  const reason = await reasons.create({ name: 'Seasonal' });
  flavorPrices.setForTest(
    [
      { type: 'sellable', siteFlavor: 'Chocolate', onlineSale: true, inStoreSale: true, available: true, sizes: [{ name: 'Pint', price: 7.95 }] },
      { type: 'sellable', siteFlavor: 'Pumpkin Spice', onlineSale: true, inStoreSale: true, available: false, unavailableReasonId: reason._id, sitePhotos: ['asset:pumpkin_spice.jpg'] },
      { type: 'sellable', siteFlavor: 'Honeycomb', onlineSale: false, inStoreSale: true, available: true }
    ],
    await reasons.list()
  );
  assert.equal(stock.isOutOfStockFlavor('Chocolate'), false);
  assert.equal(stock.isOutOfStockFlavor('Pumpkin Spice'), true);
  assert.equal(stock.unavailableReason('Pumpkin Spice'), 'seasonal');
  assert.equal(stock.isOutOfStockFlavor('Honeycomb'), true, 'not sold online');
  assert.equal(stock.isOutOfStockFlavor('Honeycomb', { inStore: true }), false, 'the kiosk sells it');
  assert.equal(stock.isOutOfStockFlavor('Peaches and Cream'), true, 'no product: the old list');
  assert.throws(() => pricing.unitPriceCents({ productId: 'take-home', flavor: 'Pumpkin Spice', size: 'Pint' }), /Pumpkin Spice is seasonal/);
  const status = flavorPrices.allFlavorStatus();
  assert.deepEqual(status['Pumpkin Spice'], { online: true, available: false, reason: 'Seasonal', photos: ['asset:pumpkin_spice.jpg'], photoStyle: 'hover' });
  const menu = require('../lib/menu').catalog(null);
  assert.equal(menu.flavors.some((flavor) => flavor.name === 'Honeycomb'), false, 'the app hides what is not sold online');
  assert.equal(menu.flavors.find((flavor) => flavor.name === 'Pumpkin Spice')?.unavailableReason, 'Seasonal');
});

test('reasons: added, renamed, no repeats, ordered', async () => {
  const added = await reasons.create({ name: 'Back soon' });
  await assert.rejects(reasons.create({ name: 'back soon' }), /already a reason/);
  await reasons.rename(added._id, 'Back Friday');
  const list = await reasons.reorder([added._id]);
  assert.equal(list[0].name, 'Back Friday');
});

test('photos are kept in the database, videos on disk', async () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const saved = await media.store(jpeg, 'image/jpeg', 'top.jpg');
  assert.match(saved.url, /^\/api\/media\/[a-f0-9]{32}\.jpg$/);
  const read = await media.read(saved.file);
  assert.equal(read.mime, 'image/jpeg');
  assert.deepEqual(read.buffer, jpeg);
  assert.equal(await media.read('../../etc/passwd'), null);
});

test('moving products over: online when the site has a card, the stray Mint Chip Pint goes', () => {
  const items = [
    { _id: 'a', type: 'sellable', name: 'Chocolate', active: true },
    { _id: 'b', type: 'sellable', name: 'Peaches and Cream', siteFlavor: 'Peaches and Cream', active: true },
    { _id: 'c', type: 'sellable', name: 'Watermelon Sorbet Pint', active: true },
    { _id: 'd', type: 'sellable', name: 'Mint Chip Pint', active: true },
    { _id: 'e', type: 'sellable', name: 'Done', siteFlavor: 'Done', onlineSale: true }
  ];
  const { remove, updates } = plan(items, ['Chocolate', 'Peaches and Cream']);
  assert.deepEqual(remove.map((item) => item._id), ['d']);
  const byId = Object.fromEntries(updates.map((update) => [update.item._id, update.changes]));
  assert.equal(byId.a.siteFlavor, 'Chocolate');
  assert.equal(byId.a.onlineSale, true);
  assert.equal(byId.b.available, false);
  assert.equal(byId.c.onlineSale, false);
  assert.equal(byId.c.inStoreSale, true);
  assert.equal(byId.e, undefined, 'already moved');
});
