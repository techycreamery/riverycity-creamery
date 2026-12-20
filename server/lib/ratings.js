// Customer ratings: after an order is completed, its owner can give each flavor
// or product in it 1 to 5 stars from their account (website or app). One rating
// per product per order; rating again changes it, 0 takes it away.
//
// Products are named by the order page's keys: "take-home:<Flavor>" for pints,
// quarts and half gallons, or a product id such as "ice-cream-cake".

const store = require('./store');
const menu = require('./menu');

const ratings = store.collection('product_ratings');

const RATEABLE_STATUSES = new Set(['Completed']);
// Flavors renamed since older orders were placed.
const RENAMED_FLAVORS = { 'sweet cream vanilla': 'Vanilla Sweet Cream' };

const norm = (text) => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
const flavorByName = new Map(menu.FLAVORS.map((flavor) => [norm(flavor.name), flavor.name]));
const productById = new Map(menu.PRODUCTS.map((product) => [product.id, product]));

// The order page product an order line is, or '' (custom lines, unknown things).
function productKeyOf(item) {
  if (!item || item.productId === 'custom') return '';
  if (item.productId === 'take-home') {
    const wanted = norm(item.flavor);
    const name = flavorByName.get(wanted) || RENAMED_FLAVORS[wanted];
    return name ? `take-home:${name}` : '';
  }
  return productById.has(item.productId) ? item.productId : '';
}

function labelOf(key) {
  if (key.startsWith('take-home:')) return key.slice('take-home:'.length);
  return productById.get(key)?.name || key;
}

// The products in an order that can be rated, once.
function rateableProducts(order) {
  const seen = new Set();
  const list = [];
  for (const item of order?.items || []) {
    const key = productKeyOf(item);
    if (key && !seen.has(key)) {
      seen.add(key);
      list.push({ key, label: labelOf(key) });
    }
  }
  return list;
}

const canRate = (order) => RATEABLE_STATUSES.has(order?.status) && rateableProducts(order).length > 0;

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

const ratingId = (orderId, key) => `${orderId}:${key}`;

// Rates (or, with 0 stars, un-rates) one product of an order.
async function rate(order, key, stars, by = '') {
  if (!RATEABLE_STATUSES.has(order?.status)) throw fail('You can rate an order once it has been picked up or delivered.');
  if (!rateableProducts(order).some((product) => product.key === key)) throw fail("That isn't in this order.");
  const value = Number(stars);
  if (!Number.isInteger(value) || value < 0 || value > 5) throw fail('Choose 1 to 5 stars.');
  const id = ratingId(String(order._id), key);
  const existing = await ratings.get(id);
  if (!value) {
    if (existing) await ratings.remove(id);
    return 0;
  }
  const now = new Date().toISOString();
  if (existing) await ratings.update(id, { stars: value, updatedAt: now });
  else {
    await ratings.insert({ _id: id, orderId: String(order._id), productKey: key, stars: value, by, createdAt: now, updatedAt: now });
    // Rewards plans can pay for a first rating (once per product per order).
    await require('./rewards').onRating(order, key);
  }
  return value;
}

// { productKey: stars } for one order.
async function forOrder(orderId) {
  const list = await ratings.list({ orderId: String(orderId) });
  return Object.fromEntries(list.map((rating) => [rating.productKey, rating.stars]));
}

// { orderId: { productKey: stars } } for many orders at once.
async function forOrders(orderIds) {
  const wanted = new Set(orderIds.map(String));
  const byOrder = {};
  for (const rating of await ratings.list()) {
    if (!wanted.has(rating.orderId)) continue;
    (byOrder[rating.orderId] ||= {})[rating.productKey] = rating.stars;
  }
  return byOrder;
}

// { productKey: { average, count } } across every rating.
async function summary() {
  const totals = {};
  for (const rating of await ratings.list()) {
    const entry = (totals[rating.productKey] ||= { sum: 0, count: 0 });
    entry.sum += rating.stars;
    entry.count += 1;
  }
  return Object.fromEntries(Object.entries(totals).map(([key, { sum, count }]) => [key, { average: Math.round((sum / count) * 100) / 100, count }]));
}

module.exports = { productKeyOf, labelOf, rateableProducts, canRate, rate, forOrder, forOrders, summary, RATEABLE_STATUSES };
