import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { createServer } from 'vite';

let server;
let CheckoutPage;
let OrderCompletePage;
let confirmation;
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const originalSessionStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');

before(async () => {
  server = await createServer({
    root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true, hmr: false, watch: null },
    define: { 'import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY': JSON.stringify('') }
  });
  ({ default: CheckoutPage } = await server.ssrLoadModule('/src/components/CheckoutPage.jsx'));
  ({ default: OrderCompletePage } = await server.ssrLoadModule('/src/components/OrderCompletePage.jsx'));
  confirmation = await server.ssrLoadModule('/src/lib/orderConfirmation.js');
});

after(async () => {
  if (originalStorage) {
    Object.defineProperty(globalThis, 'localStorage', originalStorage);
  } else {
    delete globalThis.localStorage;
  }
  for (const [name, descriptor] of [['sessionStorage', originalSessionStorage], ['window', originalWindow]]) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
  await server?.close();
});

function renderCheckout(storedCart) {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => storedCart }
  });
  return renderToString(React.createElement(CheckoutPage));
}

test('checkout renders an empty cart before Stripe is configured', () => {
  const html = renderCheckout('[]');
  assert.match(html, /Customer Information/);
  assert.match(html, /Your cart is empty/);
  assert.match(html, /Stripe publishable key is missing/);
  assert.match(html, /<button[^>]*type="submit"[^>]*disabled=""/);
});

test('checkout keeps customer fields and order totals available without a payment session', () => {
  const html = renderCheckout(JSON.stringify([
    { cartId: 'sample', id: 'take-home', name: 'Prepackaged', flavor: 'Chocolate Chip', size: 'Pint', price: 7.95, quantity: 2 }
  ]));
  assert.match(html, /name="firstName"/);
  assert.match(html, /Order Summary/);
  assert.match(html, /Chocolate Chip/);
  assert.match(html, /\$15\.90/);
  assert.match(html, /<button[^>]*type="submit"[^>]*disabled=""/);
});

test('checkout safely displays an empty cart when saved JSON is damaged', () => {
  assert.match(renderCheckout('{invalid'), /Your cart is empty/);
});

const confirmedOrder = {
  _id: 'test-order-abc123',
  paymentStatus: 'succeeded',
  createdAt: '2026-12-10T18:00:00Z',
  customer: { firstName: 'Alex', email: 'test@example.invalid', phone: '2025550100' },
  fulfillmentMethod: 'pickup',
  pickupTime: '2026-12-11T15:30',
  items: [{ productId: 'prepacked', name: 'Prepacked', flavor: 'Chocolate Chip', size: 'Pint', quantity: 2, price: 7.95 }],
  total: 15.9,
  amountPaid: 15.9,
  paymentMethodBrand: 'visa',
  paymentMethodLast4: '4242'
};

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}

function setupReceiptStorage(history = '[]') {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: memoryStorage({ riverCityOrders: history, riverCityCart: '[{"name":"existing cart"}]' }) });
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: memoryStorage() });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { search: '?order=test-order-abc123' } } });
}

test('confirmed orders keep a refreshable receipt after the cart is cleared', () => {
  setupReceiptStorage();
  confirmation.saveOrderConfirmation({ ...confirmedOrder, clientSecret: 'must-not-be-saved' }, { testMode: true });
  assert.equal(localStorage.getItem('riverCityCart'), '[]');
  const receipt = confirmation.readOrderConfirmation();
  assert.equal(receipt._id, confirmedOrder._id);
  assert.equal(receipt.total, 15.9);
  assert.equal(receipt.testMode, true);
  assert.equal(receipt.clientSecret, undefined);
  assert.equal(receipt.customer.email, undefined);
  assert.equal(receipt.customer.phone, undefined);
  assert.equal(JSON.parse(localStorage.getItem('riverCityOrders')).length, 1);
  assert.match(renderToString(React.createElement(OrderCompletePage)), /Your order is confirmed/);
});

test('unpaid or invalid orders never clear the cart or produce a receipt', () => {
  setupReceiptStorage();
  for (const order of [null, { ...confirmedOrder, paymentStatus: 'requires_payment_method' }, { ...confirmedOrder, items: [null] }]) {
    assert.throws(() => confirmation.saveOrderConfirmation(order));
  }
  assert.match(localStorage.getItem('riverCityCart'), /existing cart/);
  assert.equal(confirmation.readOrderConfirmation(), null);
});

test('damaged order history does not hide success and duplicate receipts do not duplicate history', () => {
  setupReceiptStorage('{broken');
  confirmation.saveOrderConfirmation(confirmedOrder);
  confirmation.saveOrderConfirmation(confirmedOrder);
  assert.equal(JSON.parse(localStorage.getItem('riverCityOrders')).length, 1);
  assert.ok(confirmation.readOrderConfirmation());
});

test('storage failures still return the live confirmation for successful payment', () => {
  const blocked = { getItem() { throw new Error('Blocked'); }, setItem() { throw new Error('Full'); } };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: blocked });
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: blocked });
  const receipt = confirmation.saveOrderConfirmation(confirmedOrder);
  assert.equal(receipt._id, confirmedOrder._id);
  assert.match(renderToString(React.createElement(OrderCompletePage, { order: receipt })), /Your order is confirmed/);
});

test('pickup confirmation shows reference, receipt, pickup details, and menu action', () => {
  const html = renderToString(React.createElement(OrderCompletePage, { order: confirmedOrder })).replace(/<!--.*?-->/g, '');
  for (const text of ['#ABC123', 'Alex', 'Pickup time', 'Dec 11, 2026', 'Missoula', 'Chocolate Chip', 'Pint', '$15.90', '4242', 'Back to the menu']) {
    assert.ok(html.includes(text), `Missing receipt detail: ${text}`);
  }
  assert.doesNotMatch(html, /confirmation email|email sent|Test order/);
});

test('delivery confirmation shows address and delivery window instead of pickup', () => {
  const html = renderToString(React.createElement(OrderCompletePage, { order: {
    ...confirmedOrder,
    fulfillmentMethod: 'delivery',
    customer: { firstName: 'Alex', address: '123 Test Lane' },
    deliveryWindow: 'Friday, 4–6 PM',
    testMode: true
  } }));
  assert.match(html, /123 Test Lane/);
  assert.match(html, /Friday, 4–6 PM/);
  assert.match(html, /Test order — no real charge/);
  assert.doesNotMatch(html, /Pickup time|Pickup location/);
});

test('missing, mismatched, or malformed receipts show a safe empty state', () => {
  setupReceiptStorage();
  confirmation.saveOrderConfirmation(confirmedOrder);
  assert.equal(confirmation.readOrderConfirmation('another-order'), null);
  sessionStorage.setItem('riverCityOrderConfirmation:test-order-abc123', '{broken');
  assert.equal(confirmation.readOrderConfirmation(), null);
  const html = renderToString(React.createElement(OrderCompletePage));
  assert.match(html, /No order confirmation to show/);
  assert.doesNotMatch(html, /Your order is confirmed/);
});
