// Orders move to Paid on their own once Stripe says a payment link was paid.
// Run: node --test scripts/payment-auto.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.MONGODB_URI = '';
process.env.NOTIFICATIONS_ENABLED = '';
const { setStripeClientForTests } = require('../lib/stripe');
const inMemoryOrders = require('../lib/inMemoryOrders');
const payments = require('../lib/orderPayments');
const orders = require('../lib/orders');

const newOrder = (extra = {}) => inMemoryOrders.createOrder({
  customer: { name: 'Test Person', email: 'test@example.invalid' },
  items: [{ flavor: 'Chocolate', size: 'Pint', quantity: 1, price: 9 }],
  total: 9, amountPaid: 0, paymentStatus: 'unpaid', status: 'Awaiting Payment', ...extra
});

test('webhook: a paid payment link marks the order Paid', async () => {
  const order = newOrder({ checkoutSessionId: 'cs_1' });
  const id = String(order._id);
  const event = (type, extra = {}) => ({ type, data: { object: { id: 'cs_1', mode: 'payment', payment_status: 'paid', amount_total: 900, metadata: { orderId: id }, ...extra } } });
  assert.equal(await payments.handleStripeEvent(event('checkout.session.completed', { payment_status: 'unpaid' })), false);
  assert.equal((await orders.get(id)).status, 'Awaiting Payment');
  assert.equal(await payments.handleStripeEvent(event('checkout.session.completed', { mode: 'subscription' })), false);
  assert.equal(await payments.handleStripeEvent(event('checkout.session.completed')), true);
  const paid = await orders.get(id);
  assert.equal(paid.status, 'Paid');
  assert.equal(paid.paymentStatus, 'paid');
  assert.equal(paid.amountPaid, 9);
  assert.match(paid.statusHistory.at(-1).text, /Paid/);
  // a repeat of the same event changes nothing
  assert.equal(await payments.handleStripeEvent(event('checkout.session.completed')), false);
});

test('webhook: an order already moving along keeps its status', async () => {
  const order = newOrder({ status: 'In Progress', checkoutSessionId: 'cs_2' });
  await payments.handleStripeEvent({ type: 'checkout.session.async_payment_succeeded', data: { object: { id: 'cs_2', mode: 'payment', payment_status: 'paid', amount_total: 900, metadata: { orderId: String(order._id) } } } });
  const after = await orders.get(String(order._id));
  assert.equal(after.paymentStatus, 'paid');
  assert.equal(after.status, 'In Progress');
});

test('sweep: asks Stripe about open payment links and marks paid ones', async () => {
  const paidOne = newOrder({ checkoutSessionId: 'cs_paid', paymentLinkCreatedAt: new Date().toISOString() });
  const openOne = newOrder({ checkoutSessionId: 'cs_open', paymentLinkCreatedAt: new Date().toISOString() });
  const cancelled = newOrder({ checkoutSessionId: 'cs_cancel', status: 'Cancelled', paymentLinkCreatedAt: new Date().toISOString() });
  const asked = [];
  const sessions = {
    cs_paid: { id: 'cs_paid', payment_status: 'paid', amount_total: 900, metadata: { orderId: String(paidOne._id) } },
    cs_open: { id: 'cs_open', payment_status: 'unpaid', metadata: { orderId: String(openOne._id) } },
    cs_cancel: { id: 'cs_cancel', payment_status: 'paid', amount_total: 900, metadata: { orderId: String(cancelled._id) } }
  };
  setStripeClientForTests({ checkout: { sessions: { retrieve: async (id) => { asked.push(id); return sessions[id]; } } } });
  try {
    assert.equal(await payments.sweepUnpaid(), 1);
  } finally {
    setStripeClientForTests(null);
  }
  assert.ok(asked.includes('cs_paid') && asked.includes('cs_open'));
  assert.ok(!asked.includes('cs_cancel'));
  assert.equal((await orders.get(String(paidOne._id))).status, 'Paid');
  assert.equal((await orders.get(String(openOne._id))).status, 'Awaiting Payment');
});
