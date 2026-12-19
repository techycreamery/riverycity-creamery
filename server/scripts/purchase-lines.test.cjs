// Ice cream products sold in sizes (purchase lines): saving them, their costs,
// the website and checkout using their prices, and the Products tidy-up.
// Run: node --test scripts/purchase-lines.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.MONGODB_URI = '';
const catalog = require('../lib/catalog');
const flavorPrices = require('../lib/flavorPrices');
const pricing = require('../lib/pricing');
const { plan } = require('./ice-cream-products.cjs');

const cream = { _id: 'cream', type: 'ingredient', name: 'Cream', cost: 16, quantity: 1, unit: 'gallon' };
const chocolate = { _id: 'choc', type: 'product', name: 'Chocolate', yieldQuantity: 1, yieldUnit: 'gallon', components: [{ itemId: 'cream', quantity: 1, unit: 'gallon' }], siteFlavors: [] };
const lines = [
  { name: 'Pint', price: '7.95', quantity: '1', unit: 'pint', icon: 'pint' },
  { name: 'Quart', price: '11.95', quantity: '1', unit: 'quart', icon: 'quart' },
  { name: 'Half Gallon', short: '½ Gal', price: '17.95', quantity: '1/2', unit: 'gallon', icon: '/api/media/abc.png' }
];

test('a product saves its sizes: name, price, how much recipe each holds, icon', () => {
  const saved = catalog.cleanItem({ type: 'sellable', kind: 'ice-cream', name: 'Chocolate', recipeId: 'choc', siteFlavor: 'Chocolate', sizes: lines }, [cream, chocolate]);
  assert.equal(saved.recipeId, 'choc');
  assert.equal(saved.siteFlavor, 'Chocolate');
  assert.deepEqual(saved.sizes.map((line) => [line.name, line.price, line.quantity, line.quantityText, line.unit, line.icon]), [
    ['Pint', 7.95, 1, '1', 'pint', 'pint'],
    ['Quart', 11.95, 1, '1', 'quart', 'quart'],
    ['Half Gallon', 17.95, 0.5, '1/2', 'gallon', '/api/media/abc.png']
  ]);
  assert.equal(saved.sizes[2].short, '½ Gal');
  assert.equal(saved.price, 7.95, 'the first size is the headline price');
});

test('bad lines are refused', () => {
  const save = (extra) => catalog.cleanItem({ type: 'sellable', kind: 'ice-cream', name: 'X', recipeId: 'choc', sizes: [{ ...lines[0], ...extra }] }, [cream, chocolate]);
  assert.throws(() => save({ name: '' }), /needs a name/);
  assert.throws(() => save({ price: '' }), /Enter a price for Pint/);
  assert.throws(() => save({ quantity: '0' }), /how much Pint holds/);
  assert.throws(() => save({ unit: 'lb' }), /measured by volume/);
  assert.throws(() => save({ icon: 'javascript:alert(1)' }), /icon/);
  assert.throws(() => catalog.cleanItem({ type: 'sellable', kind: 'ice-cream', name: 'X', sizes: [lines[0], lines[0]] }, []), /two purchase lines called Pint/);
  assert.throws(() => catalog.cleanItem({ type: 'sellable', kind: 'ice-cream', name: 'X', recipeId: 'cream', sizes: lines }, [cream]), /Choose a recipe/);
});

test('each size costs its share of the recipe, with its margin', () => {
  const product = { _id: 'p', type: 'sellable', kind: 'ice-cream', name: 'Chocolate', recipeId: 'choc', ...catalog.cleanItem({ type: 'sellable', kind: 'ice-cream', name: 'Chocolate', recipeId: 'choc', sizes: lines }, [cream, chocolate]) };
  const described = catalog.describe([cream, chocolate, product]).find((item) => item._id === 'p');
  assert.equal(described.costError, '');
  assert.equal(described.sizes.length, 3, 'the sizes come back with the product');
  assert.deepEqual(described.purchaseLines.map((line) => line.cost), [2, 4, 8], '$16 a gallon: a pint is $2');
  assert.equal(described.purchaseLines[0].margin, Math.round(((7.95 - 2) / 7.95) * 10000) / 10000);
  const recipe = catalog.describe([cream, chocolate, product]).find((item) => item._id === 'choc');
  assert.ok(recipe.usedIn.some((entry) => entry._id === 'p'), 'the recipe shows where it is sold');
  const noRecipe = catalog.describe([{ ...product, recipeId: '' }]).find((item) => item._id === 'p');
  assert.equal(noRecipe.costError, 'No recipe chosen');
});

test('a flavor with its own sizes is priced from them at checkout; others use the usual list', () => {
  flavorPrices.setForTest([
    { type: 'sellable', kind: 'ice-cream', siteFlavor: 'Chocolate', sizes: [{ name: 'Pint', price: 8.5 }, { name: 'Pie Tin', price: 20 }] },
    { type: 'sellable', kind: 'ice-cream', siteFlavor: 'Lemon', active: false, sizes: [{ name: 'Pint', price: 99 }] }
  ]);
  assert.equal(pricing.unitPriceCents({ productId: 'take-home', flavor: 'Chocolate', size: 'Pint' }), 850);
  assert.equal(pricing.unitPriceCents({ productId: 'take-home', flavor: 'chocolate', size: 'Pie Tin' }), 2000);
  assert.throws(() => pricing.unitPriceCents({ productId: 'take-home', flavor: 'Chocolate', size: 'Quart' }), /doesn't come in Quart/);
  assert.equal(pricing.unitPriceCents({ productId: 'take-home', flavor: 'Lemon', size: 'Pint' }), 795, 'not selling: the usual price');
  assert.equal(pricing.unitPriceCents({ productId: 'take-home', flavor: 'Mango Lime', size: 'Quart' }), 1195);
  assert.deepEqual(flavorPrices.allFlavorSizes(), { Chocolate: [{ name: 'Pint', short: '', icon: '', price: 8.5 }, { name: 'Pie Tin', short: '', icon: '', price: 20 }] });
  flavorPrices.setForTest([]);
});

test('the tidy-up gives each website flavor one product, tied to its recipe', () => {
  const items = [
    { _id: 'r1', type: 'product', name: 'Chocolate' },
    { _id: 'r2', type: 'product', name: 'Bubble Gum', siteFlavors: ['Bubblegum'] },
    { _id: 'r3', type: 'product', name: 'Vanilla (old)' },
    { _id: 's1', type: 'sellable', kind: 'ice-cream', name: 'Chocolate Pint', category: 'Pints', components: [{ itemId: 'r1', quantity: 1, unit: 'pint' }, { itemId: 'lid', quantity: 1, unit: 'each' }] },
    { _id: 's2', type: 'sellable', kind: 'ice-cream', name: 'Bubble Gum Pint', category: 'Pints', components: [{ itemId: 'r2', quantity: 1, unit: 'pint' }] },
    { _id: 's3', type: 'sellable', kind: 'ice-cream', name: 'Mystery Pint', components: [] }
  ];
  const changes = plan(items, ['Chocolate', 'Bubblegum', 'Vanilla']);
  const [choc, gum, vanilla] = changes;
  assert.equal(choc.product._id, 's1');
  assert.equal(choc.fields.name, 'Chocolate');
  assert.equal(choc.fields.recipeId, 'r1');
  assert.equal(choc.fields.category, 'Ice cream');
  assert.deepEqual(choc.fields.components, [{ itemId: 'lid', quantity: 1, unit: 'each' }], 'other things it used stay');
  assert.deepEqual(choc.fields.sizes.map((line) => [line.name, line.price, line.unit, line.icon]), [
    ['Pint', 7.95, 'pint', 'pint'],
    ['Quart', 11.95, 'quart', 'quart'],
    ['Half Gallon', 17.95, 'half gallon', 'half-gallon']
  ]);
  assert.equal(gum.product._id, 's2', 'found through the recipe');
  assert.equal(gum.fields.name, 'Bubblegum');
  assert.equal(vanilla.product, null, 'a new product');
  assert.equal(vanilla.recipe, null, 'old recipes are not used');
  // Lines a product already has are kept.
  const kept = plan([{ ...items[3], sizes: [{ name: 'Pint', price: 9 }] }, items[0]], ['Chocolate'])[0];
  assert.equal(kept.fields.sizes[0].price, 9);
});
