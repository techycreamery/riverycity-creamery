// One-time move of Products from fixed types to managed categories and tags.
//
// - Creates the categories: Ice cream (made here), Drinks, Merchandise and,
//   only if a product needs it, Other (bought in). Existing categories with
//   those names are reused.
// - Puts each product in the category for its old type.
// - Its old free-text category (Sorbet, Pet treats...) becomes a tag, unless it
//   just repeated the category's name.
// Products already in a category are left alone, so it's safe to run again.
//
// Run from server/:  node scripts/product-categories.cjs          (shows what it would do)
//                    node scripts/product-categories.cjs --apply  (does it)
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const store = require('../lib/store');
const productCategories = require('../lib/productCategories');

const FROM_KIND = {
  'ice-cream': { name: 'Ice cream', mode: 'made' },
  drink: { name: 'Drinks', mode: 'bought' },
  merchandise: { name: 'Merchandise', mode: 'bought' },
  other: { name: 'Other', mode: 'bought' }
};
// Always created, so staff see them even before anything is in them.
const STARTERS = ['ice-cream', 'drink', 'merchandise'];

const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

// What to create and change. categories: the ones that exist now.
function plan(items, categories) {
  const products = items.filter((item) => item.type === 'sellable');
  const needed = new Set(STARTERS);
  for (const item of products) if (!categories.some((entry) => entry._id === item.categoryId)) needed.add(FROM_KIND[item.kind] ? item.kind : 'other');
  const create = [...needed]
    .map((kind) => FROM_KIND[kind])
    .filter((wanted) => !categories.some((entry) => same(entry.name, wanted.name)));
  const updates = [];
  for (const item of products) {
    if (categories.some((entry) => entry._id === item.categoryId)) continue;
    const category = FROM_KIND[item.kind] || FROM_KIND.other;
    const old = String(item.category || '').trim();
    const tags = [...(item.tags || [])];
    if (old && !same(old, category.name) && !tags.some((tag) => same(tag, old))) tags.push(old);
    updates.push({ item, categoryName: category.name, mode: category.mode, tags });
  }
  return { create, updates };
}

async function main() {
  const apply = process.argv.includes('--apply');
  if (process.env.MONGODB_URI) await mongoose.connect(process.env.MONGODB_URI);
  const catalogItems = store.collection('catalog_items');
  const items = await catalogItems.list();
  let categories = await productCategories.list();
  const { create, updates } = plan(items, categories);

  console.log(`Categories to add: ${create.length ? create.map((entry) => `${entry.name} (${entry.mode === 'made' ? 'made here' : 'bought in'})`).join(', ') : 'none'}`);
  const byCategory = {};
  for (const update of updates) byCategory[update.categoryName] = (byCategory[update.categoryName] || 0) + 1;
  console.log(`Products to move: ${updates.length} (${Object.entries(byCategory).map(([name, count]) => `${count} to ${name}`).join(', ') || 'none'})`);
  const tagged = updates.filter((update) => update.tags.length);
  for (const update of tagged) console.log(`  ${update.item.name}: tags ${update.tags.join(', ')}`);

  if (apply) {
    for (const entry of create) await productCategories.create(entry);
    categories = await productCategories.list();
    const now = new Date().toISOString();
    for (const update of updates) {
      const category = categories.find((entry) => same(entry.name, update.categoryName));
      await catalogItems.update(update.item._id, {
        categoryId: category._id,
        kind: productCategories.kindFor(category),
        tags: update.tags,
        category: '',
        updatedBy: 'Product categories',
        updatedAt: now
      });
    }
  }
  console.log(apply ? 'Done.' : 'Nothing changed. Run with --apply to do it.');
  if (process.env.MONGODB_URI) await mongoose.disconnect();
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = { plan };
