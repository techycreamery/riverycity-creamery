// One-time move to For sale online / For sale in store / Available on Products.
//
// - Adds the usual unavailable reasons (Out of stock, Seasonal, Coming soon).
// - Every product that was "Currently selling" is for sale in store, and online
//   when the website has a card for it. Chocolate is linked to the website's
//   Chocolate card (it wasn't, so the site couldn't follow it).
// - Flavors on the website's out-of-stock list become unavailable: Out of stock.
// - Deletes the stray "Mint Chip Pint" (the website sells Mint Chocolate Chip).
// Products that already have the new settings are left alone.
//
// Run from server/:  node scripts/product-sale-settings.cjs          (shows what it would do)
//                    node scripts/product-sale-settings.cjs --apply  (does it)
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const store = require('../lib/store');
const reasons = require('../lib/unavailableReasons');
const { OUT_OF_STOCK_FLAVORS } = require('../lib/stock');
const { FLAVORS } = require('../lib/menu');

const REMOVE = ['Mint Chip Pint'];
const plain = (text) => String(text || '').trim().toLowerCase();

function plan(items, siteFlavors = FLAVORS.map((flavor) => flavor.name)) {
  const products = items.filter((item) => item.type === 'sellable');
  const remove = products.filter((item) => REMOVE.some((name) => plain(name) === plain(item.name)));
  const updates = [];
  for (const item of products) {
    if (remove.includes(item) || item.onlineSale !== undefined) continue;
    const changes = {};
    let siteFlavor = item.siteFlavor || '';
    if (!siteFlavor) {
      const match = siteFlavors.find((name) => plain(name) === plain(item.name));
      const taken = match && products.some((other) => other !== item && plain(other.siteFlavor) === plain(match));
      if (match && !taken) siteFlavor = changes.siteFlavor = match;
    }
    const selling = item.active !== false;
    changes.inStoreSale = selling;
    changes.onlineSale = selling && Boolean(siteFlavor);
    changes.available = !OUT_OF_STOCK_FLAVORS.has(siteFlavor);
    changes.outOfStock = !changes.available;
    updates.push({ item, changes });
  }
  return { remove, updates };
}

async function main() {
  const apply = process.argv.includes('--apply');
  if (process.env.MONGODB_URI) await mongoose.connect(process.env.MONGODB_URI);
  const catalogItems = store.collection('catalog_items');
  const items = await catalogItems.list();
  const { remove, updates } = plan(items);
  const existing = await reasons.list();
  console.log(`Reasons to add: ${existing.length ? 'none' : reasons.DEFAULTS.join(', ')}`);
  console.log(`Products to update: ${updates.length}`);
  for (const { item, changes } of updates) {
    const notes = [];
    if (changes.siteFlavor) notes.push(`linked to the website's ${changes.siteFlavor}`);
    if (!changes.onlineSale) notes.push(changes.inStoreSale ? 'in store only (no website card)' : 'not for sale');
    if (changes.outOfStock) notes.push('unavailable: Out of stock');
    if (notes.length) console.log(`  ${item.name}: ${notes.join('; ')}`);
  }
  console.log(`Products to delete: ${remove.map((item) => item.name).join(', ') || 'none'}`);

  if (apply) {
    await reasons.seed();
    const outOfStock = (await reasons.list()).find((reason) => plain(reason.name) === 'out of stock');
    const now = new Date().toISOString();
    for (const { item, changes } of updates) {
      const { outOfStock: out, ...fields } = changes;
      await catalogItems.update(item._id, {
        ...fields,
        active: fields.onlineSale || fields.inStoreSale,
        unavailableReasonId: out ? outOfStock?._id || '' : '',
        sitePhotos: item.sitePhotos || [],
        photoStyle: item.photoStyle || 'hover',
        updatedBy: 'Product sale settings',
        updatedAt: now
      });
    }
    for (const item of remove) await catalogItems.remove(item._id);
    await require('../lib/flavorPrices').reload();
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
