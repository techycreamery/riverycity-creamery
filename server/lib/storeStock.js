// Stock at each store: how many are on hand, and its Low at / Fill to levels.
//
// The home store (the first store, Missoula: pinned the first time it's asked
// for, so adding or reordering stores never moves its counts) keeps its counts
// on the product or ingredient itself, as before there were several stores.
// Every other store keeps its own in store_stock, one record per item:
//   { _id: "<storeId>:<itemId>", storeId, itemId, onHand, reorderAt, fillTo,
//     stockCountedBy, stockCountedAt, sizes: { <lineId>: { onHand, reorderAt, fillTo } } }
// A store that hasn't counted something has it blank ("not counted"), and no
// levels until someone sets them there.
//
// at(storeId) gives { storeId, home, get(itemId), list(), save(itemId, patch) }:
// items come back as they'd look at that store, and save() takes the same stock
// fields the item itself has (sizes as the item's sizes with their stock fields).
const store = require('./store');

const items = store.collection('catalog_items');
const docs = store.collection('store_stock');
const settings = store.collection('store_stock_settings');

const ITEM_FIELDS = ['onHand', 'reorderAt', 'fillTo', 'stockCountedBy', 'stockCountedAt'];
const LINE_FIELDS = ['onHand', 'reorderAt', 'fillTo'];
const round = (value) => Math.round(value * 10000) / 10000;

let homeCache = null;
// The store whose counts live on the items themselves.
async function homeStoreId() {
  if (homeCache) return homeCache;
  const saved = await settings.get('home');
  if (saved?.storeId) return (homeCache = saved.storeId);
  const first = await require('./places').defaultStoreId();
  if (!first) return '';
  try {
    await settings.insert({ _id: 'home', storeId: first });
  } catch {
    // saved by someone else at the same moment
  }
  homeCache = (await settings.get('home'))?.storeId || first;
  return homeCache;
}

const docId = (storeId, itemId) => `${storeId}:${itemId}`;

// The item as it looks at a store that isn't home, from that store's record.
function overlay(item, doc) {
  const out = { ...item };
  for (const field of ITEM_FIELDS) out[field] = doc?.[field] ?? null;
  if (Array.isArray(item.sizes)) {
    out.sizes = item.sizes.map((line) => {
      const own = doc?.sizes?.[line.id] || {};
      const next = { ...line };
      for (const field of LINE_FIELDS) next[field] = own[field] ?? null;
      return next;
    });
    const counted = out.sizes.filter((line) => line.onHand != null);
    if (item.type === 'sellable' && counted.length) out.onHand = round(counted.reduce((sum, line) => sum + line.onHand, 0));
  }
  return out;
}

async function at(storeId) {
  const home = await homeStoreId();
  const id = storeId || home;
  const isHome = !id || id === home;
  if (isHome) {
    return {
      storeId: home,
      home: true,
      get: (itemId) => items.get(itemId),
      list: () => items.list(),
      save: (itemId, patch) => items.update(itemId, patch)
    };
  }
  return {
    storeId: id,
    home: false,
    async get(itemId) {
      const item = await items.get(itemId);
      return item ? overlay(item, await docs.get(docId(id, itemId))) : null;
    },
    async list() {
      const [list, mine] = await Promise.all([items.list(), docs.list()]);
      const byItem = new Map(mine.filter((doc) => doc.storeId === id).map((doc) => [doc.itemId, doc]));
      return list.map((item) => overlay(item, byItem.get(item._id)));
    },
    // Only the stock fields are kept here; anything else in the patch is ignored.
    async save(itemId, patch) {
      const item = await items.get(itemId);
      if (!item) return null;
      const key = docId(id, itemId);
      const current = (await docs.get(key)) || null;
      const next = { storeId: id, itemId, sizes: { ...(current?.sizes || {}) } };
      for (const field of ITEM_FIELDS) next[field] = patch[field] !== undefined ? patch[field] : current?.[field] ?? null;
      if (Array.isArray(patch.sizes)) {
        for (const line of patch.sizes) {
          if (!line?.id) continue;
          const own = { ...(next.sizes[line.id] || {}) };
          for (const field of LINE_FIELDS) if (line[field] !== undefined) own[field] = line[field];
          next.sizes[line.id] = own;
        }
      }
      if (current) await docs.update(key, next);
      else await docs.insert({ _id: key, ...next });
      return overlay(item, next);
    }
  };
}

// Takes the stock fields out of a catalog save, for a store that isn't home
// (the item's own counts stay Missoula's). Returns { item, stock }.
function splitStock(patch) {
  const item = { ...patch };
  const stock = {};
  for (const field of ITEM_FIELDS) {
    if (field in item) {
      stock[field] = item[field];
      delete item[field];
    }
  }
  return { item, stock };
}

// For tests.
function reset() {
  homeCache = null;
}

module.exports = { at, homeStoreId, overlay, splitStock, ITEM_FIELDS, LINE_FIELDS, reset };
