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
// norm(flavor) -> { flavor, online, inStore, available, reason, photos, photoStyle }, for every
// flavor that has a product: whether the website sells it, whether it can be
// bought now (and why not), and the pictures it shows.
let statusByFlavor = new Map();
let loadedAt = 0;
let loading = null;

const onlineOf = (item) => (item.onlineSale === undefined ? item.active !== false : Boolean(item.onlineSale));
const photoUrl = (ref) => (String(ref).startsWith('asset:') ? ref : `/api/media/${ref}`);

function statusFrom(items, reasons = []) {
  const reasonName = new Map(reasons.map((reason) => [reason._id, reason.name]));
  const next = new Map();
  for (const item of items) {
    if (item.type !== 'sellable' || !item.siteFlavor) continue;
    const key = norm(item.siteFlavor);
    if (next.has(key) && !onlineOf(item)) continue; // an online product wins over a duplicate that isn't
    const available = item.available !== false;
    next.set(key, {
      flavor: item.siteFlavor,
      online: onlineOf(item),
      inStore: item.inStoreSale === undefined ? item.active !== false : Boolean(item.inStoreSale),
      available,
      reason: available ? '' : reasonName.get(item.unavailableReasonId) || 'Unavailable',
      photos: (item.sitePhotos || []).map(photoUrl),
      photoStyle: item.photoStyle === 'carousel' || (item.sitePhotos || []).length > 2 ? 'carousel' : 'hover'
    });
  }
  return next;
}

// charged: Map(productId -> Map(lineId -> approved price)) at the main store
// (lib/pricingEngine.js). A size not approved yet sells at its typed price.
function fromItems(items, charged = new Map()) {
  const next = new Map();
  for (const item of items) {
    if (item.type !== 'sellable' || !onlineOf(item) || !item.siteFlavor || !item.sizes?.length) continue;
    const key = norm(item.siteFlavor);
    if (next.has(key)) continue;
    next.set(key, {
      flavor: item.siteFlavor,
      // A size turned off (not sold right now) isn't offered.
      sizes: item.sizes.filter((line) => line.active !== false).map((line) => {
        const price = charged.get(item._id)?.get(line.id) ?? Number(line.price);
        return { name: line.name, short: line.short || '', cents: Math.round(price * 100), icon: line.icon || '' };
      })
    });
  }
  return next;
}

async function reload() {
  if (!loading) {
    loading = Promise.all([catalogItems.list({ type: 'sellable' }), require('./unavailableReasons').list(), mainStorePrices()])
      .then(([items, reasons, charged]) => {
        byFlavor = fromItems(items, charged);
        statusByFlavor = statusFrom(items, reasons);
        loadedAt = Date.now();
      })
      .catch((error) => console.error('Flavor prices could not load:', error.message))
      .finally(() => {
        loading = null;
      });
  }
  return loading;
}

// The website and app sell at the main (first) store's approved prices.
async function mainStorePrices() {
  const [main] = await require('./stores').list();
  return main ? require('./pricingEngine').chargedAt(main._id) : new Map();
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

// A flavor's status from its product, or null when it has none (the website's own lists then decide).
function statusFor(flavor) {
  fresh();
  return statusByFlavor.get(norm(flavor)) || null;
}

// { flavor name: { online, available, reason, photos, photoStyle } } for the website and app.
function allFlavorStatus() {
  fresh();
  return Object.fromEntries([...statusByFlavor.values()].map(({ flavor, inStore, ...status }) => [flavor, status]));
}

// For tests: use these products (and reasons) instead of the database.
function setForTest(items, reasons = [], charged = new Map()) {
  byFlavor = fromItems(items, charged);
  statusByFlavor = statusFrom(items, reasons);
  loadedAt = Date.now() + 365 * 24 * 60 * 60 * 1000;
}

module.exports = { ready, reload, sizesFor, allFlavorSizes, statusFor, allFlavorStatus, setForTest, norm };
