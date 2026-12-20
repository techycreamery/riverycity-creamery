// The order page's quick filters (Holiday, Prepackaged, Cakes...) and the order
// products appear in, as staff arrange them in the back office.
//
// Products are named by their keys from the website: "take-home:<Flavor>" for
// pints and quarts, or a product id such as "ice-cream-cake". The website owns
// the product list; this only stores where each one goes.
//
// Saved as one record:
//   filters  [{ id, name, products: [key...], showFrom?: 'MM-DD', showUntil?: 'MM-DD' }]
//            in the order customers see the filters
//   all      [key...]   the order of the "All" view
//   allSort  { sort, window, pinned }  how All sorts itself (see orderSort.js)
//            Each filter has the same fields; its sort can also be 'all', the
//            default: its products show in All's order.
//   known    [key...]   every product the editor knew about when it saved, so the
//                       website can tell a brand-new product (placed by its own
//                       defaults) from one staff took out of a filter on purpose.
// No record yet means the website uses its built-in filters.

const crypto = require('crypto');
const store = require('./store');
const { SORTS, WINDOWS, arrange } = require('./orderSort');

const layouts = store.collection('order_layout');
const LAYOUT_ID = 'order-page';

const MAX_FILTERS = 30;
const MAX_PRODUCTS = 600;
const MAX_KEY = 120;
const MAX_NAME = 40;
const DATE = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function userError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function cleanKeys(value, label) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw userError(`${label} must be a list.`);
  if (value.length > MAX_PRODUCTS) throw userError(`${label} has too many products.`);
  const seen = new Set();
  const keys = [];
  for (const raw of value) {
    const key = typeof raw === 'string' ? raw.trim() : '';
    if (!key || key.length > MAX_KEY) throw userError(`${label} has a product that isn't valid.`);
    if (!seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  }
  return keys;
}

function cleanDate(value, label) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || !DATE.test(value)) throw userError(`${label} must be a month and day like 11-15.`);
  return value;
}

// How a list sorts itself: manual, or auto with some products pinned. A filter
// can also follow All's order ('all'), which is its default.
const FOLLOW_ALL = 'all';
function cleanSort(value = {}, keys, label, { isFilter = false } = {}) {
  const sort = value.sort === undefined || value.sort === '' ? (isFilter ? FOLLOW_ALL : 'manual') : value.sort;
  if (isFilter && sort === FOLLOW_ALL) return { sort };
  if (!SORTS.includes(sort)) throw userError(`${label}: choose how to sort it.`);
  if (sort === 'manual') return { sort };
  const window = value.window === undefined || value.window === null || value.window === '' ? 0 : Number(value.window);
  if (!WINDOWS.includes(window)) throw userError(`${label}: choose how far back to count orders.`);
  const inList = new Set(keys);
  const pinned = cleanKeys(value.pinned, `${label} pinned`).filter((key) => inList.has(key));
  return { sort, ...(sort === 'mostOrdered' ? { window } : {}), pinned };
}

function cleanLayout(body = {}) {
  if (!Array.isArray(body.filters)) throw userError('Send the list of filters.');
  if (body.filters.length > MAX_FILTERS) throw userError(`Up to ${MAX_FILTERS} filters.`);
  const names = new Set();
  const ids = new Set();
  const filters = body.filters.map((filter, index) => {
    const name = typeof filter?.name === 'string' ? filter.name.replace(/\s+/g, ' ').trim() : '';
    if (!name) throw userError(`Filter ${index + 1} needs a name.`);
    if (name.length > MAX_NAME) throw userError(`"${name.slice(0, 20)}…" is too long. Up to ${MAX_NAME} characters.`);
    if (name.toLowerCase() === 'all') throw userError('"All" is always there. Pick another name.');
    if (names.has(name.toLowerCase())) throw userError(`There are two filters called "${name}".`);
    names.add(name.toLowerCase());
    let id = typeof filter.id === 'string' && /^[a-z0-9-]{1,40}$/.test(filter.id) ? filter.id : '';
    if (!id || ids.has(id)) id = crypto.randomBytes(6).toString('hex');
    ids.add(id);
    const showFrom = cleanDate(filter.showFrom, `"${name}" start date`);
    const showUntil = cleanDate(filter.showUntil, `"${name}" end date`);
    if (Boolean(showFrom) !== Boolean(showUntil)) throw userError(`"${name}" needs both a start and an end date, or neither.`);
    const products = cleanKeys(filter.products, `"${name}"`);
    return {
      id,
      name,
      products,
      ...(showFrom ? { showFrom, showUntil } : {}),
      ...cleanSort(filter, products, `"${name}"`, { isFilter: true })
    };
  });
  const all = cleanKeys(body.all, 'All');
  return {
    filters,
    all,
    allSort: cleanSort(body.allSort, all, 'All'),
    known: cleanKeys(body.known, 'The product list')
  };
}

const publicLayout = (doc) =>
  doc ? { filters: doc.filters || [], all: doc.all || [], allSort: doc.allSort || { sort: 'manual' }, known: doc.known || [], updatedAt: doc.updatedAt || null } : null;

async function getLayout() {
  return publicLayout(await layouts.get(LAYOUT_ID));
}

async function saveLayout(body, by) {
  const layout = { ...cleanLayout(body), updatedBy: by || 'Staff', updatedAt: new Date().toISOString() };
  if (await layouts.get(LAYOUT_ID)) await layouts.update(LAYOUT_ID, layout);
  else await layouts.insert({ _id: LAYOUT_ID, ...layout });
  return getLayout();
}

// Back to the website's built-in filters.
async function resetLayout() {
  if (await layouts.get(LAYOUT_ID)) await layouts.remove(LAYOUT_ID);
  return null;
}

// The layout as customers see it right now: today's products placed (new ones
// where they belong) and each list in its current order: All first, then each
// filter, in All's order unless it has a sort of its own. Both the
// website and the app read this, so they show the same order.
function sortLayout(saved, stats) {
  const menu = require('./menu');
  const products = menu.orderProducts();
  const resolved = menu.resolveLayout(products, saved);
  const nameOf = (key) => require('./ratings').labelOf(key);
  const allSort = saved?.allSort || { sort: 'manual' };
  const all = arrange(resolved.all, allSort, stats, nameOf);
  const filters = resolved.filters.map((filter) => {
    if ((filter.sort || FOLLOW_ALL) !== FOLLOW_ALL) return { ...filter, products: arrange(filter.products, filter, stats, nameOf) };
    const members = new Set(filter.products);
    return { ...filter, products: all.filter((key) => members.has(key)) };
  });
  return {
    filters,
    all,
    known: [...new Set([...(saved?.known || []), ...products.map((product) => product.key)])]
  };
}

async function liveLayout() {
  const saved = await getLayout();
  if (!saved) return null;
  const sorts = [saved.allSort, ...saved.filters].some((entry) => entry?.sort && entry.sort !== 'manual' && entry.sort !== FOLLOW_ALL);
  const stats = sorts ? await require('./orderStats').getStats() : {};
  return sortLayout(saved, stats);
}

module.exports = { getLayout, saveLayout, resetLayout, cleanLayout, sortLayout, liveLayout };
