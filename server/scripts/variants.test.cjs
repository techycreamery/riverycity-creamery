// Product options (Size, Color) and variants: each its own price, SKU, cost,
// count and on/off; costs, stock totals, the website and pricing.
// Run: node --test scripts/variants.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-variants-'));
process.env.MONGODB_URI = '';
const catalog = require('../lib/catalog');
const flavorPrices = require('../lib/flavorPrices');

const tee = (fields = {}) =>
  catalog.cleanItem({
    type: 'sellable', kind: 'other', name: 'Logo Tee', cost: '6',
    options: [{ name: 'Size', values: ['S', 'M', 'L'] }, { name: 'Color', values: ['Black', 'White'] }],
    sizes: [
      { values: { Size: 's', Color: 'black' }, price: '20', sku: 'TEE-S-BLK', onHand: '3' },
      { values: { Size: 'L', Color: 'White' }, price: '24', cost: '7.5', onHand: '0', active: false }
    ],
    ...fields
  }, []);

test('options: names and choices cleaned; limits and duplicates refused', () => {
  const item = tee();
  assert.deepEqual(item.options, [{ name: 'Size', values: ['S', 'M', 'L'] }, { name: 'Color', values: ['Black', 'White'] }]);
  assert.deepEqual(catalog.cleanOptions([{ name: ' Color ', values: ['Red', 'red', ' Blue '] }]), [{ name: 'Color', values: ['Red', 'Blue'] }]);
  assert.throws(() => catalog.cleanOptions([{ name: 'A', values: ['x'] }, { name: 'B', values: ['x'] }, { name: 'C', values: ['x'] }, { name: 'D', values: ['x'] }]), /Up to 3 options/);
  assert.throws(() => catalog.cleanOptions([{ name: 'Size', values: ['S'] }, { name: 'size', values: ['M'] }]), /two options called/);
  assert.throws(() => catalog.cleanOptions([{ name: 'Size', values: [] }]), /at least one/);
});

test('variants: named from their values, own price/SKU/cost/count/on-off', () => {
  const item = tee();
  assert.deepEqual(item.sizes.map((line) => line.name), ['S / Black', 'L / White']);
  assert.deepEqual(item.sizes[0].values, { Size: 'S', Color: 'Black' });
  assert.equal(item.sizes[0].sku, 'TEE-S-BLK');
  assert.equal(item.sizes[0].unit, 'each');
  assert.equal(item.sizes[1].active, false);
  assert.equal(item.onHand, 3); // total of the counted variants
  assert.equal(item.price, 20);
  assert.throws(() => tee({ sizes: [{ values: { Size: 'XL', Color: 'Black' }, price: 1 }] }), /needs a Size from its list/);
  assert.throws(() => tee({ sizes: [{ values: { Size: 'S', Color: 'Black' }, price: 1 }, { values: { Size: 's', Color: 'BLACK' }, price: 2 }] }), /two variants called S \/ Black/);
  assert.throws(() => tee({ sizes: [] }), /Make the variants/);
});

test('costs: typed per variant, else the product cost; margins', () => {
  const [described] = catalog.describe([{ ...tee(), _id: 'tee' }]);
  assert.deepEqual(described.purchaseLines.map((line) => [line.name, line.cost, line.margin]), [['S / Black', 6, 0.7], ['L / White', 7.5, 0.6875]]);
  assert.equal(described.costError, '');
});

test('ice cream sizes still need how much of the recipe they hold', () => {
  const recipe = { _id: 'r1', type: 'product', name: 'Vanilla base', yieldQuantity: 1, yieldUnit: 'gallon', components: [] };
  assert.throws(() => catalog.cleanItem({ type: 'sellable', kind: 'ice-cream', name: 'Vanilla', recipeId: 'r1', sizes: [{ name: 'Pint', price: 7.95, quantity: '', unit: 'pint' }] }, [recipe]), /how much Pint holds/);
  const ok = catalog.cleanItem({ type: 'sellable', kind: 'ice-cream', name: 'Vanilla', recipeId: 'r1', options: [{ name: 'Size', values: ['Pint', 'Quart'] }], sizes: [{ values: { Size: 'Pint' }, price: 7.95, quantity: '1', unit: 'pint' }, { values: { Size: 'Quart' }, price: 11.95, quantity: '1', unit: 'quart' }] }, [recipe]);
  assert.deepEqual(ok.sizes.map((line) => [line.name, line.unit]), [['Pint', 'pint'], ['Quart', 'quart']]);
});

test('the website only offers sizes that are on', () => {
  const vanilla = { ...catalog.cleanItem({ type: 'sellable', kind: 'ice-cream', name: 'Vanilla', siteFlavor: 'Vanilla', onlineSale: true, sizes: [{ name: 'Pint', price: 7.95, quantity: 1, unit: 'pint' }, { name: 'Quart', price: 11.95, quantity: 1, unit: 'quart', active: false }] }, []), _id: 'v' };
  flavorPrices.setForTest([vanilla]);
  assert.deepEqual(flavorPrices.sizesFor('Vanilla').map((size) => size.name), ['Pint']);
  const pricing = require('../lib/pricing');
  assert.throws(() => pricing.unitPriceCents({ productId: 'take-home', flavor: 'Vanilla', size: 'Quart' }), /doesn't come in Quart/);
});
