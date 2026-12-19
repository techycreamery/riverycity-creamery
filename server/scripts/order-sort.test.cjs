// Order page auto-sort (most ordered, customer rating, name) with pinned
// products, and customers rating completed orders.
// Run: node --test scripts/order-sort.test.cjs
const { test, after } = require('node:test');
const assert = require('node:assert/strict');

process.env.MONGODB_URI = '';
process.env.NOTIFICATIONS_ENABLED = '';
const express = require('express');
const customers = require('../lib/customers');
const orders = require('../lib/orders');
const ratings = require('../lib/ratings');
const orderStats = require('../lib/orderStats');
const orderLayout = require('../lib/orderLayout');
const { arrange } = require('../lib/orderSort');

const app = express();
app.use(express.json());
app.use('/api', require('../routes/customerLinkRoutes'));
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());

const call = async (method, path, body, token) => {
  const response = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: response.status, body: await response.json() };
};

const stats = {
  ordered: { 30: { b: 9, c: 2 }, 0: { a: 5, b: 9, c: 20, d: 1 } },
  ratings: { a: { average: 4.9, count: 10 }, b: { average: 4.2, count: 8 }, c: { average: 5, count: 1 }, d: { average: 3, count: 4 } }
};

test('most ordered counts the chosen window; ties keep their place', () => {
  assert.deepEqual(arrange(['a', 'b', 'c', 'd'], { sort: 'mostOrdered', window: 30 }, stats), ['b', 'c', 'a', 'd']);
  assert.deepEqual(arrange(['a', 'b', 'c', 'd'], { sort: 'mostOrdered', window: 0 }, stats), ['c', 'b', 'a', 'd']);
  assert.deepEqual(arrange(['a', 'b', 'c', 'd'], { sort: 'manual' }, stats), ['a', 'b', 'c', 'd']);
});

test('rating puts well-rated products first; too few ratings sort after, by orders', () => {
  // c has a 5 but only one rating, so it comes after a, b and d.
  assert.deepEqual(arrange(['d', 'c', 'b', 'a'], { sort: 'rating' }, stats), ['a', 'b', 'd', 'c']);
});

test('pinned products keep their spot and the rest sort around them', () => {
  const names = { a: 'Zebra', b: 'Apple', c: 'Mango', d: 'Banana' };
  // a pinned first, c pinned third: the others (b, d) fill spots 2 and 4 by name.
  assert.deepEqual(arrange(['a', 'd', 'c', 'b'], { sort: 'name', pinned: ['a', 'c'] }, {}, (key) => names[key]), ['a', 'b', 'c', 'd']);
  assert.deepEqual(arrange(['a', 'b', 'c', 'd'], { sort: 'mostOrdered', window: 0, pinned: ['d'] }, stats), ['c', 'b', 'a', 'd']);
});

test('saving checks the sort and keeps only pins that are in the list', () => {
  const clean = orderLayout.cleanLayout({
    filters: [{ name: 'Top', products: ['x', 'y'], sort: 'mostOrdered', window: 90, pinned: ['y', 'gone'] }, { name: 'Plain', products: ['x'] }],
    all: ['x', 'y'],
    allSort: { sort: 'rating', pinned: ['x'] }
  });
  assert.deepEqual(clean.filters[0], { id: clean.filters[0].id, name: 'Top', products: ['x', 'y'], sort: 'mostOrdered', window: 90, pinned: ['y'] });
  assert.deepEqual(clean.filters[1].sort, 'manual');
  assert.deepEqual(clean.allSort, { sort: 'rating', pinned: ['x'] });
  assert.throws(() => orderLayout.cleanLayout({ filters: [{ name: 'Bad', products: [], sort: 'random' }] }), /choose how to sort/);
  assert.throws(() => orderLayout.cleanLayout({ filters: [{ name: 'Bad', products: [], sort: 'mostOrdered', window: 7 }] }), /how far back/);
});

test('order lines map to order page products, renamed flavors included', () => {
  assert.equal(ratings.productKeyOf({ productId: 'take-home', flavor: 'Chocolate' }), 'take-home:Chocolate');
  assert.equal(ratings.productKeyOf({ productId: 'take-home', flavor: 'Sweet Cream Vanilla' }), 'take-home:Vanilla Sweet Cream');
  assert.equal(ratings.productKeyOf({ productId: 'ice-cream-cake' }), 'ice-cream-cake');
  assert.equal(ratings.productKeyOf({ productId: 'custom', name: 'Gift card' }), '');
  const counts = orderStats.orderedCounts(
    [
      { status: 'Completed', createdAt: new Date().toISOString(), items: [{ productId: 'take-home', flavor: 'Chocolate', quantity: 2 }] },
      { status: 'Completed', createdAt: '2020-01-01T00:00:00Z', items: [{ productId: 'take-home', flavor: 'Chocolate', quantity: 3 }] },
      { status: 'Cancelled', createdAt: new Date().toISOString(), items: [{ productId: 'take-home', flavor: 'Chocolate', quantity: 50 }] }
    ],
    new Date()
  );
  assert.equal(counts['30']['take-home:Chocolate'], 2);
  assert.equal(counts['0']['take-home:Chocolate'], 5);
});

test('the live layout sorts a filter for the website and app', () => {
  const live = orderLayout.sortLayout(
    { filters: [{ id: 'top', name: 'Top', products: ['take-home:Chocolate', 'take-home:Lemon', 'take-home:Matcha'], sort: 'mostOrdered', window: 0, pinned: ['take-home:Matcha'] }], all: [], allSort: { sort: 'manual' }, known: [] },
    { ordered: { 0: { 'take-home:Lemon': 10, 'take-home:Chocolate': 1 } } }
  );
  const top = live.filters.find((filter) => filter.id === 'top');
  assert.deepEqual(top.products.slice(0, 3), ['take-home:Lemon', 'take-home:Chocolate', 'take-home:Matcha']);
  assert.ok(live.all.length > 10, 'All still lists every product');
  assert.ok(live.known.includes('take-home:Chocolate'));
});

test('customers rate completed orders from their account', async () => {
  const email = 'rater@example.test';
  const record = await customers.accountForContact({ email });
  const code = await customers.newSignInCode(record, { via: 'email' });
  const { token } = await customers.signInWithCode({ email, code });
  const order = await orders.create({
    customer: { firstName: 'Ray', lastName: 'Ter', email, phone: '' },
    fulfillmentMethod: 'pickup',
    storeName: 'Test Store',
    items: [
      { productId: 'take-home', name: 'Prepacked', flavor: 'Chocolate', size: 'Pint', quantity: 1, price: 7.95 },
      { productId: 'take-home', name: 'Prepacked', flavor: 'Chocolate', size: 'Quart', quantity: 1, price: 12.95 },
      { productId: 'ice-cream-cake', name: 'Ice Cream Cake', quantity: 1, price: 40 }
    ],
    subtotal: 60.9,
    total: 60.9,
    status: 'Paid',
    paymentStatus: 'paid'
  });

  const early = await call('POST', `/api/account/orders/${order._id}/rating`, { productKey: 'take-home:Chocolate', stars: 5 }, token);
  assert.equal(early.status, 400, 'Not until it is completed');

  await orders.update(order._id, { status: 'Completed' });
  const me = (await call('GET', '/api/account/me', null, token)).body;
  const mine = me.orders.find((entry) => entry.id === String(order._id));
  assert.equal(mine.canRate, true);
  assert.deepEqual(mine.ratings.map((entry) => entry.key), ['take-home:Chocolate', 'ice-cream-cake'], 'one line per product, even in two sizes');

  const rated = await call('POST', `/api/account/orders/${order._id}/rating`, { productKey: 'take-home:Chocolate', stars: 4 }, token);
  assert.equal(rated.status, 200);
  assert.equal(rated.body.order.ratings[0].stars, 4);
  await call('POST', `/api/account/orders/${order._id}/rating`, { productKey: 'take-home:Chocolate', stars: 5 }, token);
  assert.deepEqual((await ratings.summary())['take-home:Chocolate'], { average: 5, count: 1 }, 'rating again changes it');

  assert.equal((await call('POST', `/api/account/orders/${order._id}/rating`, { productKey: 'take-home:Lemon', stars: 5 }, token)).status, 400);
  assert.equal((await call('POST', `/api/account/orders/${order._id}/rating`, { productKey: 'ice-cream-cake', stars: 9 }, token)).status, 400);
  await call('POST', `/api/account/orders/${order._id}/rating`, { productKey: 'take-home:Chocolate', stars: 0 }, token);
  assert.equal((await ratings.summary())['take-home:Chocolate'], undefined, '0 takes it away');

  const other = await customers.signInWithCode({ email: 'other@example.test', code: await customers.newSignInCode(await customers.accountForContact({ email: 'other@example.test' }), { via: 'email' }) });
  assert.equal((await call('POST', `/api/account/orders/${order._id}/rating`, { productKey: 'ice-cream-cake', stars: 5 }, other.token)).status, 404);
});
