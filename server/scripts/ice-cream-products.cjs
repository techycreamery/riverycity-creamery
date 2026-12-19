// One-time tidy-up of Products: one ice cream product per website flavor.
//
// - "Chocolate Pint" becomes "Chocolate", sold as Pint, Quart and Half Gallon
//   (purchase lines with the website's current prices and size icons).
// - Each is tied to its recipe (the recipe named for the flavor, or listing it
//   under "website flavors"), and to the website flavor it sells as.
// - Flavors on the website with no product get one.
// Products that already have purchase lines keep them.
//
// Run from server/:  node scripts/ice-cream-products.cjs          (shows what it would do)
//                    node scripts/ice-cream-products.cjs --apply  (does it)
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const crypto = require('crypto');
const store = require('../lib/store');
const menu = require('../lib/menu');
const { TAKE_HOME_SIZE_LIST } = require('../lib/pricing');

const ICONS = { Pint: 'pint', Quart: 'quart', 'Half Gallon': 'half-gallon' };
const AMOUNTS = { Pint: [1, 'pint'], Quart: [1, 'quart'], 'Half Gallon': [1, 'half gallon'] };

// Website flavors whose recipe and old product go by another name.
const ALSO_KNOWN_AS = { 'Chocolate Graham Cracker Pretzel': 'Graham Cracker Pretzel' };

const norm = (text) => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
const withoutPint = (name) => String(name || '').replace(/\s+pint$/i, '');

function defaultLines() {
  return TAKE_HOME_SIZE_LIST.map((size) => {
    const [quantity, unit] = AMOUNTS[size.name] || [1, 'pint'];
    return { id: crypto.randomBytes(5).toString('hex'), name: size.name, short: size.short || '', price: size.cents / 100, quantity, quantityText: String(quantity), unit, icon: ICONS[size.name] || 'pint' };
  });
}

// What to change, given the catalog as it is. Pure, so tests can check it.
function plan(items, flavors) {
  const recipes = items.filter((item) => item.type === 'product');
  const sellables = items.filter((item) => item.type === 'sellable' && item.kind === 'ice-cream');
  const published = (recipe) => !/\(old\)/i.test(recipe.name);
  const recipeFor = (flavor) =>
    recipes.find((recipe) => published(recipe) && (recipe.siteFlavors || []).some((name) => norm(name) === norm(flavor))) ||
    recipes.find((recipe) => published(recipe) && [flavor, ALSO_KNOWN_AS[flavor]].some((name) => name && norm(recipe.name) === norm(name))) ||
    null;
  const used = new Set();
  const changes = [];
  for (const flavor of flavors) {
    const recipe = recipeFor(flavor);
    const product =
      sellables.find((item) => !used.has(item._id) && norm(item.siteFlavor) === norm(flavor)) ||
      sellables.find((item) => !used.has(item._id) && [flavor, ALSO_KNOWN_AS[flavor]].some((name) => name && norm(withoutPint(item.name)) === norm(name))) ||
      (recipe ? sellables.find((item) => !used.has(item._id) && (item.components || []).some((line) => line.itemId === recipe._id)) : null) ||
      (recipe ? sellables.find((item) => !used.has(item._id) && norm(withoutPint(item.name)) === norm(recipe.name)) : null);
    if (product) used.add(product._id);
    const recipeId = recipe?._id || product?.recipeId || (product?.components || []).find((line) => recipes.some((entry) => entry._id === line.itemId))?.itemId || '';
    const lines = product?.sizes?.length ? product.sizes : defaultLines();
    const fields = {
      name: flavor,
      kind: 'ice-cream',
      siteFlavor: flavor,
      recipeId,
      sizes: lines,
      price: lines[0].price,
      // The recipe moves to recipeId; anything else it used stays.
      components: (product?.components || []).filter((line) => line.itemId !== recipeId),
      category: !product?.category || /^pints?$/i.test(product.category) ? 'Ice cream' : product.category
    };
    changes.push({ flavor, product, recipe: recipeId ? items.find((item) => item._id === recipeId) : null, fields });
  }
  return changes;
}

async function main() {
  const apply = process.argv.includes('--apply');
  if (process.env.MONGODB_URI) await mongoose.connect(process.env.MONGODB_URI);
  const catalogItems = store.collection('catalog_items');
  const items = await catalogItems.list();
  const flavors = menu.FLAVORS.filter((flavor) => !menu.HIDDEN_FLAVORS.has(flavor.name)).map((flavor) => flavor.name);
  const changes = plan(items, flavors);
  const now = new Date().toISOString();
  for (const change of changes) {
    const was = change.product ? `"${change.product.name}"` : 'new';
    const recipe = change.recipe ? change.recipe.name : 'NO RECIPE FOUND';
    console.log(`${change.flavor.padEnd(34)} ${was.padEnd(36)} recipe: ${recipe}`);
    if (!apply) continue;
    if (change.product) await catalogItems.update(change.product._id, { ...change.fields, updatedBy: 'Products tidy-up', updatedAt: now });
    else await catalogItems.insert({ type: 'sellable', sku: '', cost: null, supplier: '', supplierId: '', notes: '', media: [], active: true, yieldQuantity: 1, yieldUnit: 'each', priceUnit: 'each', ...change.fields, createdBy: 'Products tidy-up' });
  }
  const leftover = items.filter((item) => item.type === 'sellable' && item.kind === 'ice-cream' && !changes.some((change) => change.product?._id === item._id));
  console.log(`\n${changes.filter((c) => c.product).length} renamed or updated, ${changes.filter((c) => !c.product).length} new, ${changes.filter((c) => !c.recipe).length} without a recipe.`);
  if (leftover.length) console.log(`Ice cream products not on the website (left as they are): ${leftover.map((item) => item.name).join(', ')}`);
  console.log(apply ? 'Done.' : 'Nothing changed. Run with --apply to do it.');
  if (process.env.MONGODB_URI) await mongoose.disconnect();
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = { plan, defaultLines };
