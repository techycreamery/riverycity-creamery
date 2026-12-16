// Subscriptions with a fake Stripe client. Run: node --test scripts/subscriptions.test.cjs
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sbc-subs-'));
delete process.env.MONGODB_URI;

const stripeModule = require('../lib/stripe');
const subscriptions = require('../lib/subscriptions');
const orders = require('../lib/orders');

let n = 0;
const calls = [];
const stripeSubs = new Map();
const fake = {
  products: {
    create: async (data) => { calls.push(['products.create', data]); return { id: `prod_${++n}` }; },
    update: async (id, data) => { calls.push(['products.update', id, data]); return { id }; }
  },
  prices: {
    create: async (data) => { calls.push(['prices.create', data]); return { id: `price_${++n}` }; },
    update: async (id, data) => { calls.push(['prices.update', id, data]); return { id }; }
  },
  checkout: {
    sessions: {
      create: async (data) => { calls.push(['checkout.create', data]); return { id: `cs_${++n}`, url: 'https://checkout.stripe.test/x' }; },
      retrieve: async (id) => ({ id, mode: 'subscription', metadata: lastCheckoutMetadata, subscription: stripeSubs.get('sub_live'), invoice: 'in_first', amount_total: 3000 })
    }
  },
  subscriptions: {
    retrieve: async (id) => stripeSubs.get(id),
    update: async (id, data) => {
      const sub = { ...stripeSubs.get(id) };
      if ('pause_collection' in data) sub.pause_collection = data.pause_collection || null;
      if ('cancel_at_period_end' in data) sub.cancel_at_period_end = data.cancel_at_period_end;
      stripeSubs.set(id, sub);
      return sub;
    },
    cancel: async (id) => {
      const sub = { ...stripeSubs.get(id), status: 'canceled' };
      stripeSubs.set(id, sub);
      return sub;
    }
  },
  billingPortal: { sessions: { create: async () => ({ url: 'https://billing.stripe.test/p' }) } }
};
let lastCheckoutMetadata = {};

test('plans, signup, billing and changes go through Stripe', async () => {
  // Without Stripe, plans still save and say so.
  stripeModule.setStripeClientForTests(null);
  const saved = process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_SECRET_KEY;
  const offline = await subscriptions.createPlan({ name: 'Offline plan', price: 20, interval: 'month' }, 'Test');
  assert.equal(offline.stripeSync, 'Not connected');
  await assert.rejects(subscriptions.createPlan({ name: '', price: 20 }, 'Test'), /name/);
  await assert.rejects(subscriptions.createPlan({ name: 'Too cheap', price: 0.1 }, 'Test'), /\$0\.50/);
  if (saved) process.env.STRIPE_SECRET_KEY = saved;

  stripeModule.setStripeClientForTests(fake);
  const plan = await subscriptions.createPlan({ name: 'Pint of the Month', price: 30, interval: 'month', includes: '3 pints', fulfillment: 'either' }, 'Test');
  assert.equal(plan.stripeSync, 'Synced');
  assert.ok(plan.stripeProductId && plan.stripePriceId);
  const priceCall = calls.find((call) => call[0] === 'prices.create')[1];
  assert.deepEqual(priceCall.recurring, { interval: 'month', interval_count: 1 });
  assert.equal(priceCall.unit_amount, 3000);

  // A price change makes a new Stripe price and retires the old one.
  const oldPrice = plan.stripePriceId;
  const repriced = await subscriptions.updatePlan(plan._id, { price: 32 });
  assert.notEqual(repriced.stripePriceId, oldPrice);
  assert.ok(calls.some((call) => call[0] === 'prices.update' && call[1] === oldPrice && call[2].active === false));
  const renamed = await subscriptions.updatePlan(plan._id, { name: 'Pint Club' });
  assert.equal(renamed.stripePriceId, repriced.stripePriceId); // same price, no new one
  await subscriptions.updatePlan(plan._id, { name: 'Pint of the Month', price: 30 });

  // Staff add a customer; the customer pays through Checkout.
  await assert.rejects(subscriptions.createSubscription({ planId: plan._id, email: 'nope', firstName: 'Sam' }, 'Test'), /email/);
  const sub = await subscriptions.createSubscription({ planId: plan._id, email: 'Sam@Example.invalid', firstName: 'Sam', lastName: 'Sub', fulfillment: 'delivery', address: '1 Main' }, 'Test');
  assert.equal(sub.status, 'pending');
  assert.equal(sub.email, 'sam@example.invalid');
  assert.equal(sub.fulfillment, 'delivery');
  assert.ok(sub.signupToken.length >= 20);
  await assert.rejects(subscriptions.createSubscription({ planId: plan._id, email: 'sam@example.invalid', firstName: 'Sam' }, 'Test'), /already has/);

  const url = await subscriptions.checkoutUrl(sub, 'http://site.test');
  assert.equal(url, 'https://checkout.stripe.test/x');
  const checkout = calls.filter((call) => call[0] === 'checkout.create').pop()[1];
  assert.equal(checkout.mode, 'subscription');
  assert.equal(checkout.customer_email, 'sam@example.invalid');
  assert.match(checkout.success_url, /\/subscribe\/.+session_id=/);
  lastCheckoutMetadata = checkout.metadata;

  const periodEnd = Math.floor(Date.UTC(2027, 0, 13) / 1000);
  stripeSubs.set('sub_live', { id: 'sub_live', status: 'active', customer: 'cus_1', current_period_end: periodEnd, cancel_at_period_end: false, pause_collection: null });
  const signed = await subscriptions.confirmSignup(await subscriptions.subs.get(sub._id), 'cs_any');
  assert.equal(signed.status, 'active');
  assert.equal(signed.stripeCustomerId, 'cus_1');
  assert.equal(signed.currentPeriodEnd, '2027-01-13T00:00:00.000Z');

  // The first paid period became an order for the kitchen.
  const firstOrder = (await orders.list()).find((order) => order.subscriptionId === String(sub._id));
  assert.ok(firstOrder);
  assert.equal(firstOrder.source, 'subscription');
  assert.equal(firstOrder.paymentStatus, 'paid');
  assert.equal(firstOrder.total, 30);
  assert.equal(firstOrder.fulfillmentMethod, 'delivery');

  // Renewals: one order per invoice, even if Stripe sends the event twice.
  const invoice = { type: 'invoice.paid', data: { object: { id: 'in_2', subscription: 'sub_live', amount_paid: 3000 } } };
  await subscriptions.handleEvent(invoice);
  await subscriptions.handleEvent(invoice);
  const count = (await orders.list()).filter((order) => order.subscriptionId === String(sub._id)).length;
  assert.equal(count, 2);

  // A failed payment, then pause, resume, cancel at period end, undo, cancel now.
  await subscriptions.handleEvent({ type: 'invoice.payment_failed', data: { object: { id: 'in_3', subscription: 'sub_live' } } });
  let current = await subscriptions.subs.get(sub._id);
  assert.equal(current.status, 'past_due');
  current = await subscriptions.refresh(current, 'Test');
  assert.equal(current.status, 'active');
  current = await subscriptions.pause(current, 'Test');
  assert.equal(current.status, 'paused');
  current = await subscriptions.resume(current, 'Test');
  assert.equal(current.status, 'active');
  current = await subscriptions.cancel(current, {}, 'Test');
  assert.equal(current.cancelAtPeriodEnd, true);
  assert.equal(current.status, 'active');
  current = await subscriptions.undoCancel(current, 'Test');
  assert.equal(current.cancelAtPeriodEnd, false);
  assert.equal(await subscriptions.portalUrl(current, 'http://site.test'), 'https://billing.stripe.test/p');
  current = await subscriptions.cancel(current, { now: true }, 'Test');
  assert.equal(current.status, 'canceled');
  assert.ok(current.history.length >= 6);

  // A pending signup can be canceled without Stripe.
  const later = await subscriptions.createSubscription({ planId: plan._id, email: 'lee@example.invalid', firstName: 'Lee' }, 'Test');
  const dropped = await subscriptions.cancel(later, {}, 'Test');
  assert.equal(dropped.status, 'canceled');
  assert.equal(dropped.signupToken, null);
  stripeModule.setStripeClientForTests(null);
});

test('plans keep separate Stripe IDs for test and live keys', async () => {
  const saved = process.env.STRIPE_SECRET_KEY;
  try {
    stripeModule.setStripeClientForTests(fake);
    process.env.STRIPE_SECRET_KEY = 'sk_test_example';
    const plan = await subscriptions.createPlan({ name: 'Mode plan', price: 25, interval: 'month' }, 'Test');
    assert.equal(stripeModule.stripeMode(), 'test');
    assert.ok(plan.stripeIds.test.priceId);
    process.env.STRIPE_SECRET_KEY = 'rk_live_example';
    assert.equal(stripeModule.stripeMode(), 'live');
    const listed = (await subscriptions.listPlans()).find((entry) => entry._id === plan._id);
    assert.equal(listed.stripeSync, 'Not synced (live mode)');
    const live = await subscriptions.syncPlan(plan);
    assert.ok(live.stripeIds.live.priceId);
    assert.notEqual(live.stripeIds.live.productId, plan.stripeIds.test.productId);
    assert.deepEqual(live.stripeIds.test, plan.stripeIds.test);
    process.env.STRIPE_SECRET_KEY = 'sk_test_example';
    assert.equal((await subscriptions.syncPlan(live)).stripeIds.test.productId, plan.stripeIds.test.productId);
  } finally {
    if (saved === undefined) delete process.env.STRIPE_SECRET_KEY; else process.env.STRIPE_SECRET_KEY = saved;
  }
});
