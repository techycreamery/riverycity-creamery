// Product categories (made here or bought in) and tags, and moving products
// over from the old fixed types.
// Run: node --test scripts/product-categories.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-categories-'));
process.env.MONGODB_URI = '';
const productCategories = require('../lib/productCategories');
const catalog = require('../lib/catalog');
const { plan } = require('./product-categories.cjs');

test('categories: add, rename, check names and modes, reorder, remove', async () => {
  const cakes = await productCategories.create({ name: '  Cakes ', mode: 'made' });
  const drinks = await productCategories.create({ name: 'Drinks', mode: 'bought' });
  assert.equal(cakes.name, 'Cakes');
  await assert.rejects(productCategories.create({ name: 'drinks', mode: 'bought' }), /already a category called "Drinks"/);
  await assert.rejects(productCategories.create({ name: 'Gifts', mode: 'sold' }), /made here or bought in/);
  await assert.rejects(productCategories.create({ name: '', mode: 'made' }), /name/);
  await productCategories.update(drinks._id, { name: 'Sodas', mode: 'made' });
  let list = await productCategories.reorder([drinks._id, cakes._id]);
  assert.deepEqual(list.map((entry) => [entry.name, entry.mode]), [['Sodas', 'made'], ['Cakes', 'made']]);
  await productCategories.remove(cakes._id);
  list = await productCategories.list();
  assert.deepEqual(list.map((entry) => entry.name), ['Sodas']);
  assert.equal(productCategories.kindFor({ mode: 'made' }), 'ice-cream');
  assert.equal(productCategories.kindFor({ mode: 'bought' }), 'other');
});

test('tags: cleaned, no repeats, renamed and merged', () => {
  assert.deepEqual(productCategories.cleanTags([' Sorbet ', 'sorbet', 'Pet  treats', '']), ['Sorbet', 'Pet treats']);
  assert.throws(() => productCategories.cleanTags('Sorbet'), /list/);
  assert.deepEqual(productCategories.renameTag(['Sorbet', 'Vegan'], 'sorbet', 'Dairy-free'), ['Dairy-free', 'Vegan']);
  assert.deepEqual(productCategories.renameTag(['Sorbet', 'Vegan'], 'Sorbet', 'vegan'), ['vegan'], 'merges into a tag it has');
  assert.deepEqual(productCategories.renameTag(['Sorbet', 'Vegan'], 'Sorbet', ''), ['Vegan'], 'removed');
  const saved = catalog.cleanItem({ type: 'sellable', kind: 'other', name: 'Mug', categoryId: 'c1', tags: ['Gifts', 'gifts'], category: 'old', price: '12' }, []);
  assert.equal(saved.categoryId, 'c1');
  assert.deepEqual(saved.tags, ['Gifts']);
  assert.equal(saved.category, '', 'products no longer keep the free-text category');
});

test('moving products: categories from their old type, old category text as a tag', () => {
  const items = [
    { _id: 'a', type: 'sellable', kind: 'ice-cream', name: 'Chocolate', category: 'Ice cream' },
    { _id: 'b', type: 'sellable', kind: 'ice-cream', name: 'Pup Trax', category: 'Pet treats' },
    { _id: 'c', type: 'sellable', kind: 'merchandise', name: 'Tee', category: '' },
    { _id: 'd', type: 'sellable', kind: 'other', name: 'Gift card', category: 'Gifts' },
    { _id: 'e', type: 'sellable', kind: 'drink', name: 'Soda', categoryId: 'have', tags: [] },
    { _id: 'r', type: 'product', name: 'Chocolate', category: 'Base' }
  ];
  const { create, updates } = plan(items, [{ _id: 'have', name: 'Drinks', mode: 'bought' }]);
  assert.deepEqual(create.map((entry) => entry.name).sort(), ['Ice cream', 'Merchandise', 'Other'], 'Drinks exists; Other only because a product needs it');
  const byId = Object.fromEntries(updates.map((update) => [update.item._id, update]));
  assert.equal(byId.a.categoryName, 'Ice cream');
  assert.deepEqual(byId.a.tags, [], 'the same name as its category is dropped');
  assert.deepEqual(byId.b.tags, ['Pet treats']);
  assert.equal(byId.c.categoryName, 'Merchandise');
  assert.deepEqual(byId.d.tags, ['Gifts']);
  assert.equal(byId.e, undefined, 'already in a category: left alone');
  assert.equal(byId.r, undefined, 'recipes are not products');
});
