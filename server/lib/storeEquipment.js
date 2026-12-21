// Equipment at each store. The equipment itself (name, make and model,
// training) is the company's; each store keeps whether it has it, how many,
// where it is, and whether it's working:
//   store_equipment { _id: "<storeId>:<itemId>", storeId, itemId, has, count,
//                     location, status, note, updatedBy, updatedAt }
// The home store (Missoula) has every piece of equipment until told otherwise,
// where the item's own "Where it is" says; other stores have nothing until
// someone marks it there.
const store = require('./store');
const storeStock = require('./storeStock');

const docs = store.collection('store_equipment');

const STATUSES = ['working', 'needs-repair', 'out-of-service'];
const STATUS_LABEL = { working: 'Working', 'needs-repair': 'Needs repair', 'out-of-service': 'Out of service' };

const docId = (storeId, itemId) => `${storeId}:${itemId}`;

class EquipmentError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
    this.userFacing = true;
  }
}

// What a store has of one piece of equipment, filled in from the defaults.
function view(item, doc, isHome) {
  const has = doc ? doc.has !== false : isHome;
  return {
    has,
    count: has ? Math.max(1, Number(doc?.count) || 1) : 0,
    location: doc ? doc.location || '' : isHome ? item.location || '' : '',
    status: has && STATUSES.includes(doc?.status) ? doc.status : 'working',
    note: doc?.note || '',
    updatedBy: doc?.updatedBy || '',
    updatedAt: doc?.updatedAt || ''
  };
}

// { itemId: { storeId: view } } for these stores and equipment items.
async function atStores(items, storeIds) {
  const home = await storeStock.homeStoreId();
  const wanted = new Set(storeIds);
  const byKey = new Map((await docs.list()).filter((doc) => wanted.has(doc.storeId)).map((doc) => [doc._id, doc]));
  const out = {};
  for (const item of items) {
    if (item.type !== 'equipment') continue;
    out[item._id] = {};
    for (const storeId of storeIds) out[item._id][storeId] = view(item, byKey.get(docId(storeId, item._id)), storeId === home);
  }
  return out;
}

function clean(input = {}) {
  const has = input.has !== false;
  const count = Math.round(Number(input.count));
  const status = STATUSES.includes(input.status) ? input.status : 'working';
  if (has && input.count !== undefined && input.count !== '' && (!Number.isFinite(count) || count < 1 || count > 999)) {
    throw new EquipmentError('How many should be a whole number from 1 to 999.');
  }
  return {
    has,
    count: has ? (Number.isFinite(count) && count >= 1 ? count : 1) : 0,
    location: String(input.location || '').trim().slice(0, 120),
    status: has ? status : 'working',
    note: String(input.note || '').trim().slice(0, 500)
  };
}

// Saves what a store has of one piece of equipment. Returns the store's view.
async function save(storeId, item, input, by = '') {
  if (!item || item.type !== 'equipment') throw new EquipmentError('That equipment no longer exists.', 404);
  const key = docId(storeId, item._id);
  const next = { storeId, itemId: item._id, ...clean(input), updatedBy: by, updatedAt: new Date().toISOString() };
  if (await docs.get(key)) await docs.update(key, next);
  else await docs.insert({ _id: key, ...next });
  return view(item, next, storeId === (await storeStock.homeStoreId()));
}

// When equipment is deleted, its store records go with it.
async function removeItem(itemId) {
  for (const doc of (await docs.list()).filter((entry) => entry.itemId === itemId)) await docs.remove(doc._id);
}

module.exports = { atStores, save, removeItem, view, STATUSES, STATUS_LABEL };
