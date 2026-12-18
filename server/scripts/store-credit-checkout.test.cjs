// Store credit at website checkout, card refunds on orders paid partly with credit,
// and discount codes set aside for a customer's email or phone.
// Run: node --test scripts/store-credit-checkout.test.cjs
const { test, after } = require('node:test');
const assert = require('node:assert/strict');

process.env.MONGODB_URI = '';
process.env.NOTIFICATIONS_ENABLED = '';
const express = require('express');
const { setStripeClientForTests } = require('../lib/stripe');
const customers = require('../lib/customers');
const storeCredit = require('../lib/storeCredit');
const customerCredit = require('../lib/customerCredit');
const refunds = require('../lib/refunds');
const inMemoryOrders = require('../lib/inMemoryOrders');
const discounts = require('../lib/discounts');

const app = express();
app.use(express.json());
app.use('/api/payments', require('../routes/paymentRoutes'));
app.use('/api', require('../routes/customerLinkRoutes'));
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());

const post = async (path, body, token) => {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body)
  });
  return { status: response.status, body: await response.json() };
};

let seq = 0;
async function signedInWithCredit(dollars) {
  const email = `credit${++seq}@example.invalid`;
  const record = await customers.accountForContact({ email });
  if (dollars) await storeCredit.add(email, { amountCents: Math.round(dollars * 100), reason: 'Test credit', by: 'Test' });
  const session = await customers.signInWithLink(customers.emailLinkToken(record));
  return { email, token: session.token, record };
}

const pint = { productId: 'take-home', name: 'Prepacked', flavor: 'Chocolate', size: 'Pint', quantity: 1 };
const checkoutBody = (email, extra = {}) => ({
  items: [pint, { ...pint, flavor: 'Vanilla Sweet Cream' }],
  fulfillmentMethod: 'pickup',
  customer: { firstName: 'Cora', lastName: 'Credit', email, phone: '406-555-0100' },
  pickupTime: '2030-06-01T14:00',
  termsAccepted: true,
  ...extra
});

test('signed in: checkout shows the credit and takes it off what is due', async () => {
  const { email, token } = await signedInWithCredit(5);
  const priced = await post('/api/payments/price-cart', checkoutBody(email, { useStoreCredit: true }), token);
  assert.equal(priced.status, 200);
  assert.equal(priced.body.total, 15.9);
  assert.deepEqual(priced.body.storeCredit, { available: 5, applied: 5 });
  assert.equal(priced.body.amountDue, 10.9);

  // Turned off: nothing comes off, but they still see what they have.
  const off = await post('/api/payments/price-cart', checkoutBody(email), token);
  assert.deepEqual(off.body.storeCredit, { available: 5, applied: 0 });
  assert.equal(off.body.amountDue, 15.9);

  // Signed out: no credit at all.
  const anon = await post('/api/payments/price-cart', checkoutBody(email, { useStoreCredit: true }));
  assert.equal(anon.body.storeCredit, null);
  assert.equal(anon.body.amountDue, 15.9);
});

test('the card pays the rest; the credit is taken once the payment succeeds', async () => {
  const { email, token, record } = await signedInWithCredit(5);
  const intents = new Map();
  setStripeClientForTests({
    paymentIntents: {
      create: async (args) => {
        const id = `pi_credit_${intents.size + 1}`;
        intents.set(id, { id, ...args });
        return { id, client_secret: `${id}_secret` };
      },
      retrieve: async (id) => ({ ...intents.get(id), status: 'succeeded', amount_received: intents.get(id).amount, livemode: false, latest_charge: { payment_method_details: { card: { brand: 'visa', last4: '4242' } } } })
    }
  });
  try {
    const made = await post('/api/payments/create-intent', checkoutBody(email, { useStoreCredit: true, total: 15.9 }), token);
    assert.equal(made.status, 200);
    const intent = intents.get(made.body.paymentIntentId);
    assert.equal(intent.amount, 1090);
    assert.equal(intent.metadata.storeCreditCents, '500');
    assert.equal(intent.metadata.customerId, String(record._id));
    // Not taken yet: the card hasn't been charged.
    assert.equal(await storeCredit.balanceCents(email), 500);

    const confirmed = await post('/api/payments/confirm-order', { ...checkoutBody(email), total: 15.9, paymentIntentId: made.body.paymentIntentId });
    assert.equal(confirmed.status, 201, JSON.stringify(confirmed.body));
    assert.equal(confirmed.body.amountPaid, 15.9);
    assert.equal(confirmed.body.storeCreditUsed, 5);
    assert.equal(confirmed.body.status, 'Paid');
    assert.equal(await storeCredit.balanceCents(email), 0);
    const used = (await storeCredit.entriesFor(email))[0];
    assert.equal(used.amountCents, -500);
    assert.match(used.reason, /Used on order #/);

    // The same payment confirmed again doesn't take credit twice.
    await post('/api/payments/confirm-order', { ...checkoutBody(email), total: 15.9, paymentIntentId: made.body.paymentIntentId });
    assert.equal(await storeCredit.balanceCents(email), 0);
  } finally {
    setStripeClientForTests(null);
  }
});

test('credit that covers the whole order: no card, the order is paid with credit', async () => {
  const { email, token } = await signedInWithCredit(20);
  const priced = await post('/api/payments/price-cart', checkoutBody(email, { useStoreCredit: true }), token);
  assert.equal(priced.body.amountDue, 0);
  const intent = await post('/api/payments/create-intent', checkoutBody(email, { useStoreCredit: true, total: 15.9 }), token);
  assert.equal(intent.body.code, 'NO_PAYMENT_NEEDED');

  const placed = await post('/api/payments/free-order', checkoutBody(email, { useStoreCredit: true, total: 15.9 }), token);
  assert.equal(placed.status, 201, JSON.stringify(placed.body));
  assert.equal(placed.body.status, 'Paid');
  assert.equal(placed.body.paymentProvider, 'store credit');
  assert.equal(placed.body.amountPaid, 15.9);
  assert.equal(placed.body.storeCreditUsed, 15.9);
  assert.equal(await storeCredit.balanceCents(email), 410);

  // Not signed in, or credit turned off: still needs a card.
  const anon = await post('/api/payments/free-order', checkoutBody(email, { useStoreCredit: true, total: 15.9 }));
  assert.equal(anon.status, 400);
  assert.match(anon.body.error, /needs a card/);
});

test('credit leaves at least 50 cents for the card', () => {
  assert.equal(customerCredit.amountToApply(1570, 1590), 1540);
  assert.equal(customerCredit.amountToApply(1590, 1590), 1590);
  assert.equal(customerCredit.amountToApply(30, 40), 0);
  assert.equal(customerCredit.amountToApply(0, 1590), 0);
});

test('spending is all or nothing, from email credit first, then a proven phone', async () => {
  const email = `both${++seq}@example.invalid`;
  const customer = { email, verifiedPhone: '4065550142' };
  await storeCredit.add(email, { amountCents: 300, reason: 'x', by: 'Test' });
  await storeCredit.add('phone:4065550142', { amountCents: 400, reason: 'x', by: 'Test' });
  assert.equal(await customerCredit.balanceCents(customer), 700);
  await customerCredit.spend(customer, 500, { reason: 'Test spend' });
  assert.equal(await storeCredit.balanceCents(email), 0);
  assert.equal(await storeCredit.balanceCents('phone:4065550142'), 200);
  await assert.rejects(customerCredit.spend(customer, 900, { reason: 'Too much' }), /balance changed/);
  assert.equal(await customerCredit.balanceCents(customer), 200, 'nothing taken when there is not enough');
});

test('an order paid partly with credit only refunds the card part to the card', async () => {
  const order = inMemoryOrders.createOrder({
    customer: { email: 'split@example.invalid' }, items: [], total: 15.9, amountPaid: 15.9, storeCreditUsed: 5, paymentIntentId: 'pi_split', paymentStatus: 'paid', status: 'Paid'
  });
  assert.equal(refunds.cardRefundableCents(order), 1090);
  setStripeClientForTests({ refunds: { create: async () => ({ id: 're_split', status: 'succeeded' }) } });
  try {
    await assert.rejects(refunds.refund(order, { amountCents: 1590, method: 'card', reason: 'Too much', by: 'Test' }), /Only \$10\.90 can go back to their card/);
    const done = await refunds.refund(order, { amountCents: 1090, method: 'card', reason: 'Card part', by: 'Test' });
    assert.equal(refunds.cardRefundableCents(done), 0);
  } finally {
    setStripeClientForTests(null);
  }
});

test('codes for an email or phone show in the account; others do not', async () => {
  const { email, token, record } = await signedInWithCredit(0);
  await discounts.createCode({ code: `MINE${seq}`, description: 'Thanks for waiting', benefits: [{ target: 'order', type: 'amount', value: 3 }], allowedEmails: `${email}\n(406) 555-0123`, maxUses: 2 });
  await discounts.createCode({ code: `THEIRS${seq}`, benefits: [{ target: 'order', type: 'percent', value: 10 }], allowedEmails: 'someone.else@example.invalid' });
  await discounts.createCode({ code: `OLD${seq}`, benefits: [{ target: 'order', type: 'percent', value: 10 }], allowedEmails: email, endsAt: '2020-01-02' });
  await discounts.createCode({ code: `OFF${seq}`, benefits: [{ target: 'order', type: 'percent', value: 10 }], allowedEmails: email, active: false });

  const saved = await discounts.findCode(`MINE${seq}`);
  assert.deepEqual(saved.allowedEmails, [email]);
  assert.deepEqual(saved.allowedPhones, ['4065550123']);

  const me = await fetch(`${base}/api/account/me`, { headers: { Authorization: `Bearer ${token}` } }).then((response) => response.json());
  assert.deepEqual(me.discountCodes.map((code) => code.code), [`MINE${seq}`]);
  assert.deepEqual(me.discountCodes[0].offers, ['$3 off your order']);
  assert.equal(me.discountCodes[0].usesLeft, 2);
  assert.equal(me.storeCredit.balance, 0);

  // At checkout, the phone works as well as the email.
  const definition = await discounts.findCode(`MINE${seq}`);
  assert.doesNotThrow(() => discounts.assertUsable(definition, { phone: '406.555.0123', subtotalCents: 1000 }));
  assert.throws(() => discounts.assertUsable(definition, { email: 'nope@example.invalid', subtotalCents: 1000 }), /different email or phone/);
  assert.throws(() => discounts.assertUsable(definition, { subtotalCents: 1000 }), /email or phone number this code was sent to/);
  assert.ok(record);
});

test('editing a code in the admin can remove a phone', async () => {
  await discounts.createCode({ code: `EDIT${++seq}`, benefits: [{ target: 'order', type: 'percent', value: 10 }], allowedEmails: 'a@example.invalid\n4065550111' });
  const updated = await discounts.updateCode(`EDIT${seq}`, { allowedEmails: 'a@example.invalid' });
  assert.deepEqual(updated.allowedPhones, []);
  await assert.rejects(discounts.updateCode(`EDIT${seq}`, { allowedEmails: '12345' }), /valid email or 10-digit phone/);
});
