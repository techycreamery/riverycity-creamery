// Creates one simulated Stripe payment and an isolated, in-memory test order.
// Run explicitly: node scripts/checkout-smoke.cjs --run-stripe-test
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const dotenv = require('dotenv');
const Stripe = require('stripe');

async function main() {
  assert.ok(process.argv.includes('--run-stripe-test'), 'Explicit test-payment opt-in is required.');
  const root = path.resolve(__dirname, '..');
  const serverEnv = dotenv.parse(fs.readFileSync(path.join(root, '.env')));
  const clientEnv = dotenv.parse(fs.readFileSync(path.join(root, '../client/.env.local')));
  const secretKey = serverEnv.STRIPE_SECRET_KEY;
  const publishableKey = clientEnv.VITE_STRIPE_PUBLISHABLE_KEY;
  assert.ok(secretKey?.startsWith('sk_test_'), 'Only Stripe test secret keys are allowed.');
  assert.ok(publishableKey?.startsWith('pk_test_'), 'Only Stripe test publishable keys are allowed.');
  process.env.STRIPE_SECRET_KEY = secretKey;

  const { STRIPE_API_VERSION } = require('../lib/stripe');
  const stripe = new Stripe(secretKey, { apiVersion: STRIPE_API_VERSION, timeout: 15000, maxNetworkRetries: 0 });
  const browserStripe = new Stripe(publishableKey, { apiVersion: STRIPE_API_VERSION, timeout: 15000, maxNetworkRetries: 0 });
  const app = express();
  app.use(express.json());
  app.use('/api/payments', require('../routes/paymentRoutes'));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const items = [{ productId: 'take-home', name: 'TEST ONLY — Vanilla Pint', flavor: 'Sweet Cream Vanilla', size: 'Pint', quantity: 1, price: 7.95 }];
  async function post(route, body) {
    const response = await fetch(`${baseUrl}/api/payments/${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000)
    });
    return { status: response.status, data: await response.json() };
  }

  try {
    const invalid = await post('create-intent', { items, total: 1 });
    assert.equal(invalid.status, 409, 'Mismatched totals must be rejected.');

    const created = await post('create-intent', { source: 'checkout-smoke-test', items, total: 7.95 });
    assert.equal(created.status, 200, 'Test payment session should be created.');
    const paymentIntentId = created.data.paymentIntentId;
    const clientIntent = await browserStripe.paymentIntents.retrieve(paymentIntentId, {
      client_secret: created.data.clientSecret
    });
    assert.equal(clientIntent.livemode, false, 'Payment session must be in test mode.');
    assert.equal(clientIntent.amount, 795);
    const serverIntent = await stripe.paymentIntents.retrieve(paymentIntentId);
    assert.deepEqual(serverIntent.payment_method_types.filter((type) => !['card', 'link'].includes(type)), [], `Checkout must be cards only; got ${serverIntent.payment_method_types.join(', ')}.`);
    console.log(`PASS: Cards only (${serverIntent.payment_method_types.join(', ')}) on Stripe API ${STRIPE_API_VERSION}.`);
    console.log('PASS: Both keys access the same test payment session; invalid totals are rejected.');

    const order = {
      paymentIntentId,
      items,
      total: 7.95,
      fulfillmentMethod: 'pickup',
      pickupTime: new Date(Date.now() + 3600000).toISOString(),
      notes: 'Automated sandbox checkout test. Do not fulfill.',
      customer: { firstName: 'Checkout', lastName: 'Test', email: 'checkout-test@example.invalid', phone: '2025550100' }
    };
    const unpaid = await post('confirm-order', order);
    assert.equal(unpaid.status, 400, 'An unpaid order must not be accepted.');
    const paid = await stripe.paymentIntents.confirm(paymentIntentId, { payment_method: 'pm_card_visa' });
    assert.equal(paid.livemode, false);
    assert.equal(paid.status, 'succeeded', 'The simulated card payment should succeed.');
    const confirmed = await post('confirm-order', order);
    assert.equal(confirmed.status, 201, 'The paid test order should be accepted.');
    assert.equal(confirmed.data.paymentStatus, 'succeeded');
    assert.equal(confirmed.data.amountPaid, 7.95);
    assert.equal(confirmed.data.paymentMethodLast4, '4242');
    const repeated = await post('confirm-order', order);
    assert.equal(repeated.status, 200);
    assert.equal(repeated.data._id, confirmed.data._id, 'A retry must return the same order.');
    console.log('PASS: Simulated payment, order confirmation, and duplicate-submit protection.');
    console.log('No real charge was made. The isolated test order is discarded when this process exits.');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((error) => {
  // Do not log Stripe request objects, client secrets, or keys.
  console.error('Checkout smoke test failed:', error.code || error.type || error.name, '-', String(error.message || '').slice(0, 300));
  process.exitCode = 1;
});
