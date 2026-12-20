// Each ice cream flavor's sizes and prices, from its product in the back office
// (Products > a flavor > purchase lines). The website, the app and checkout all
// read them from here. A flavor with no product (or no lines) uses the shared
// list in pricing.js (TAKE_HOME_SIZE_LIST).
//
// Pricing has to answer at once, so the lines are kept in memory: loaded when
// the server starts, reloaded after every product change, and checked again
// every minute in case another server changed them.
//
// Each store sells at its own approved prices (lib/pricingEngine.js) and can
// have a flavor unavailable just there (store_availability). Which store: the
// one passed in, else the one checkout set for this request with withStore(),
// else the home store (Missoula).

const { AsyncLocalStorage } = require('async_hooks');
const store = require('./store');

const catalogItems = store.collection('catalog_items');
const RELOAD_MS = 60 * 1000;

const norm = (text) => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();

let byFlavor = new Map(); // home store: norm(flavor) -> { flavor, sizes: [{ name, short, cents, icon }] }
let byStore = new Map(); // storeId -> the same, at that store's prices
let homeId = '';
// storeId -> Map(productId -> { reason }): unavailable at that store only.
let localOut = new Map();
const current = new AsyncLocalStorage();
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

let productIdByFlavor = new Map(); // norm(flavor) -> productId (for the store-only switch)

async function reload() {
  if (!loading) {
    loading = Promise.all([catalogItems.list({ type: 'sellable' }), require('./unavailableReasons').list(), storePrices(), store.collection('store_availability').list()])
      .then(([items, reasons, { home, prices }, local]) => {
        homeId = home;
        byStore = new Map([...prices].map(([storeId, charged]) => [storeId, fromItems(items, charged)]));
        byFlavor = byStore.get(home) || fromItems(items, new Map());
        statusByFlavor = statusFrom(items, reasons);
        productIdByFlavor = productIds(items);
        localOut = localFrom(local, reasons);
        loadedAt = Date.now();
      })
      .catch((error) => console.error('Flavor prices could not load:', error.message))
      .finally(() => {
        loading = null;
      });
  }
  return loading;
}

// Every store's approved prices: { home, prices: Map(storeId -> charged) }.
async function storePrices() {
  const [list, home] = await Promise.all([require('./stores').list(), require('./storeStock').homeStoreId()]);
  const engine = require('./pricingEngine');
  const prices = new Map();
  for (const entry of list) prices.set(entry._id, await engine.chargedAt(entry._id));
  return { home: home || list[0]?._id || '', prices };
}

function productIds(items) {
  const out = new Map();
  for (const item of items) {
    if (item.type !== 'sellable' || !item.siteFlavor) continue;
    const key = norm(item.siteFlavor);
    if (!out.has(key) || onlineOf(item)) out.set(key, item._id);
  }
  return out;
}

function localFrom(records, reasons = []) {
  const reasonName = new Map(reasons.map((reason) => [reason._id, reason.name]));
  const out = new Map();
  for (const record of records) {
    if (record.available !== false) continue;
    if (!out.has(record.storeId)) out.set(record.storeId, new Map());
    out.get(record.storeId).set(record.productId, { reason: reasonName.get(record.reasonId) || 'Unavailable' });
  }
  return out;
}

// Runs fn with `storeId` as the store prices and availability are for (checkout).
function withStore(storeId, fn) {
  return current.run(String(storeId || ''), fn);
}

const storeOf = (storeId) => storeId || current.getStore() || homeId;
const flavorsAt = (storeId) => byStore.get(storeOf(storeId)) || byFlavor;

// A flavor's status at a store: the product's, then "unavailable here" on top.
function statusAt(key, storeId) {
  const base = statusByFlavor.get(key);
  if (!base) return null;
  const out = localOut.get(storeOf(storeId))?.get(productIdByFlavor.get(key));
  return out && base.available ? { ...base, available: false, reason: out.reason } : base;
}

// Reloads in the background when a minute old; pricing never waits for it.
function fresh() {
  if (Date.now() - loadedAt > RELOAD_MS) reload();
}

// Waits for the first load (for routes that can afford to).
async function ready() {
  if (!loadedAt) await reload();
}

// A flavor's own sizes (at a store's prices), or null when it uses the shared list.
function sizesFor(flavor, storeId = '') {
  fresh();
  return flavorsAt(storeId).get(norm(flavor))?.sizes || null;
}

// { flavor name: [{ name, short, price, icon }] } for the website and app.
function allFlavorSizes(storeId = '') {
  fresh();
  return Object.fromEntries([...flavorsAt(storeId).values()].map(({ flavor, sizes }) => [flavor, sizes.map(({ cents, ...size }) => ({ ...size, price: cents / 100 }))]));
}

// A flavor's status from its product, or null when it has none (the website's own lists then decide).
function statusFor(flavor, storeId = '') {
  fresh();
  return statusAt(norm(flavor), storeId);
}

// { flavor name: { online, available, reason, photos, photoStyle } } for the website and app.
function allFlavorStatus(storeId = '') {
  fresh();
  return Object.fromEntries([...statusByFlavor.keys()].map((key) => {
    const { flavor, inStore, ...status } = statusAt(key, storeId);
    return [flavor, status];
  }));
}

// A store the website may ask about (unknown ids mean the home store).
function knownStore(storeId) {
  return byStore.has(String(storeId || '')) ? String(storeId) : '';
}

// For tests: use these products (and reasons) instead of the database.
// stores: { [storeId]: charged } for other stores; local: store_availability records.
function setForTest(items, reasons = [], charged = new Map(), { home = '', stores = {}, local = [] } = {}) {
  homeId = home;
  byFlavor = fromItems(items, charged);
  byStore = new Map([[home, byFlavor], ...Object.entries(stores).map(([id, prices]) => [id, fromItems(items, prices)])]);
  statusByFlavor = statusFrom(items, reasons);
  productIdByFlavor = productIds(items);
  localOut = localFrom(local, reasons);
  loadedAt = Date.now() + 365 * 24 * 60 * 60 * 1000;
}

module.exports = { ready, reload, sizesFor, allFlavorSizes, statusFor, allFlavorStatus, setForTest, withStore, knownStore, norm };
