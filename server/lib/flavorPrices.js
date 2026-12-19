// Each ice cream flavor's sizes and prices, from its product in the back office
// (Products > a flavor > purchase lines). The website, the app and checkout all
// read them from here. A flavor with no product (or no lines) uses the shared
// list in pricing.js (TAKE_HOME_SIZE_LIST).
//
// Pricing has to answer at once, so the lines are kept in memory: loaded when
// the server starts, reloaded after every product change, and checked again
// every minute in case another server changed them.

const store = require('./store');

const catalogItems = store.collection('catalog_items');
const RELOAD_MS = 60 * 1000;

const norm = (text) => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();

let byFlavor = new Map(); // norm(flavor) -> { flavor, sizes: [{ name, short, cents, icon }] }
let loadedAt = 0;
let loading = null;

function fromItems(items) {
  const next = new Map();
  for (const item of items) {
    if (item.type !== 'sellable' || item.active === false || !item.siteFlavor || !item.sizes?.length) continue;
    const key = norm(item.siteFlavor);
    if (next.has(key)) continue;
    next.set(key, {
      flavor: item.siteFlavor,
      sizes: item.sizes.map((line) => ({ name: line.name, short: line.short || '', cents: Math.round(Number(line.price) * 100), icon: line.icon || '' }))
    });
  }
  return next;
}

async function reload() {
  if (!loading) {
    loading = catalogItems
      .list({ type: 'sellable' })
      .then((items) => {
        byFlavor = fromItems(items);
        loadedAt = Date.now();
      })
      .catch((error) => console.error('Flavor prices could not load:', error.message))
      .finally(() => {
        loading = null;
      });
  }
  return loading;
}

// Reloads in the background when a minute old; pricing never waits for it.
function fresh() {
  if (Date.now() - loadedAt > RELOAD_MS) reload();
}

// Waits for the first load (for routes that can afford to).
async function ready() {
  if (!loadedAt) await reload();
}

// A flavor's own sizes, or null when it uses the shared list.
function sizesFor(flavor) {
  fresh();
  return byFlavor.get(norm(flavor))?.sizes || null;
}

// { flavor name: [{ name, short, price, icon }] } for the website and app.
function allFlavorSizes() {
  fresh();
  return Object.fromEntries([...byFlavor.values()].map(({ flavor, sizes }) => [flavor, sizes.map(({ cents, ...size }) => ({ ...size, price: cents / 100 }))]));
}

// For tests: use these products instead of the database.
function setForTest(items) {
  byFlavor = fromItems(items);
  loadedAt = Date.now() + 365 * 24 * 60 * 60 * 1000;
}

module.exports = { ready, reload, sizesFor, allFlavorSizes, setForTest, norm };
