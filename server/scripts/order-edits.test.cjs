// Changing an order after it was placed: pricing, money owed or given back, who
// may change it, and the accounts every customer gets behind the scenes.
// Run: node --test scripts/order-edits.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.MONGODB_URI = '';
process.env.NOTIFICATIONS_ENABLED = '';
const { setStripeClientForTests } = require('../lib/stripe');
const inMemoryOrders = require('../lib/inMemoryOrders');
const payments = require('../lib/orderPayments');
const orders = require('../lib/orders');
const edits = require('../lib/orderEdits');
const storeCredit = require('../lib/storeCredit');
const customers = require('../lib/customers');

const pint = (flavor = 'Chocolate', quantity = 1) => ({ productId: 'take-home', name: 'Prepacked', flavor, size: 'Pint', quantity });
let seq = 0;
const paidOrder = (extra = {}) => inMemoryOrders.createOrder({
  customer: { firstName: 'Edie', lastName: 'Tor', fullName: 'Edie Tor', email: `edie${++seq}@example.invalid`, phone: '' },
  fulfillmentMethod: 'pickup',
  items: [{ ...pint(), price: 7.95 }, { ...pint('Vanilla Sweet Cream'), price: 7.95 }],
  subtotal: 15.9, total: 15.9, amountPaid: 15.9, paymentStatus: 'paid', status: 'Paid', ...extra
});

test('adding to a paid order: waits for the rest, and the first payment is not counted twice', async () => {
  const order = paidOrder({ checkoutSessionId: 'cs_first' });
  const id = String(order._id);
  const quote = edits.quoteFor(order, (await edits.priceEdit(order, { items: [pint(), pint('Vanilla Sweet Cream'), pint('Strawberry')] })).priced);
  assert.equal(quote.money.amountDue, 7.95);
  assert.equal(quote.money.refundDue, 0);

  const { order: edited } = await edits.applyEdit(order, { items: [pint(), pint('Vanilla Sweet Cream'), pint('Strawberry')], expectedTotal: 23.85 }, { by: 'customer', actor: 'Edie (online)' });
  assert.equal(edited.total, 23.85);
  assert.equal(edited.status, 'Awaiting Payment');
  assert.equal(edited.paymentStatus, 'partial');
  assert.equal(payments.amountDueCents(edited), 795);
  assert.equal(edited.checkoutSessionId, '');
  assert.ok(edited.paidSessions.includes('cs_first'));
  assert.equal(edited.edits.length, 1);
  assert.match(edited.statusHistory.at(-1).text, /Customer changed the order online/);

  // The old session coming round again (sweep or webhook replay) changes nothing.
  assert.equal(await payments.handleStripeEvent({ type: 'checkout.session.completed', data: { object: { id: 'cs_first', mode: 'payment', payment_status: 'paid', amount_total: 1590, metadata: { orderId: id } } } }), false);
  // Paying the new link does.
  await payments.handleStripeEvent({ type: 'checkout.session.completed', data: { object: { id: 'cs_rest', mode: 'payment', payment_status: 'paid', amount_total: 795, metadata: { orderId: id } } } });
  const paid = await orders.get(id);
  assert.equal(paid.paymentStatus, 'paid');
  assert.equal(paid.status, 'Paid');
  assert.equal(paid.amountPaid, 23.85);
});

test('taking something off a card order refunds the card when they pick it', async () => {
  const order = paidOrder({ paymentIntentId: 'pi_edit' });
  const made = [];
  setStripeClientForTests({ refunds: { create: async (args) => { made.push(args); return { id: 're_1', status: 'succeeded' }; } } });
  try {
    const { order: edited } = await edits.applyEdit(order, { items: [pint()], refundMethod: 'card' }, { by: 'customer', customerKey: order.customer.email });
    assert.equal(made.length, 1);
    assert.equal(made[0].amount, 795);
    assert.equal(made[0].payment_intent, 'pi_edit');
    assert.equal(edited.total, 7.95);
    assert.equal(edited.refundedAmount, 7.95);
    assert.equal(edited.paymentStatus, 'paid');
    assert.equal(payments.amountDueCents(edited), 0);
    // Adding it back later asks for the 7.95 again (what they paid less the refund).
    const again = edits.summarize(edited, (await edits.priceEdit(edited, { items: [pint(), pint()] })).priced);
    assert.equal(again.amountDue, 7.95);
  } finally {
    setStripeClientForTests(null);
  }
});

test('store credit when they choose it; under $2 is always store credit', async () => {
  const order = paidOrder();
  const key = order.customer.email;
  await edits.applyEdit(order, { items: [pint()], refundMethod: 'store-credit' }, { by: 'customer', customerKey: key });
  assert.equal(await storeCredit.balanceCents(key), 795);

  // Charged $9 for a pint that is $7.95 now: the $1.05 back is store credit, even if they asked for the card.
  const small = paidOrder({ items: [{ ...pint(), price: 9 }], subtotal: 9, total: 9, amountPaid: 9, paymentIntentId: 'pi_small' });
  const quote = edits.summarize(small, (await edits.priceEdit(small, { items: [pint()] })).priced);
  assert.equal(quote.refundDue, 1.05);
  assert.equal(quote.cardRefundAllowed, false);
  const { refundMethod } = await edits.applyEdit(small, { items: [pint()], refundMethod: 'card' }, { by: 'customer', customerKey: small.customer.email });
  assert.equal(refundMethod, 'store-credit');
  assert.equal(await storeCredit.balanceCents(small.customer.email), 105);
});

test('a card refund needs a card payment; customers must choose', async () => {
  const cash = paidOrder();
  await assert.rejects(edits.applyEdit(cash, { items: [pint()], refundMethod: 'card' }, { by: 'customer', customerKey: cash.customer.email }), /wasn't paid by card/);
  await assert.rejects(edits.applyEdit(cash, { items: [pint()] }, { by: 'customer', customerKey: cash.customer.email }), /Choose store credit or a refund/);
  assert.equal((await orders.get(String(cash._id))).total, 15.9);
});

test('customers can change it until it is being made; staff need a reason and how they asked', async () => {
  const making = paidOrder({ status: 'In Progress' });
  await assert.rejects(edits.applyEdit(making, { items: [pint()] }, { by: 'customer' }), /already started making/);
  await assert.rejects(edits.applyEdit(making, { items: [pint(), pint('Vanilla Sweet Cream')] }, { by: 'staff' }), /how the customer asked/);
  await assert.rejects(edits.applyEdit(making, { items: [pint(), pint('Vanilla Sweet Cream')], channel: 'phone' }, { by: 'staff' }), /why the order changed/);
  const { order: edited } = await edits.applyEdit(making, { items: [pint(), pint('Vanilla Sweet Cream')], channel: 'phone', reason: 'Wants it for 6 people', notes: 'Candles please', pickupTime: '2027-01-02T14:00' }, { by: 'staff', actor: 'Sam' });
  assert.equal(edited.status, 'In Progress');
  assert.equal(edited.notes, 'Candles please');
  assert.equal(edited.pickupTime, '2027-01-02T14:00');
  assert.match(edited.statusHistory.at(-1).text, /Phone call\): Wants it for 6 people/);
  assert.equal(edited.edits.at(-1).by, 'Sam');

  const cancelled = paidOrder({ status: 'Cancelled' });
  await assert.rejects(edits.applyEdit(cancelled, { items: [pint()], channel: 'phone', reason: 'x' }, { by: 'staff' }), /cancelled/);
});

test('staff may settle the difference later; nothing is refunded', async () => {
  const order = paidOrder({ paymentIntentId: 'pi_later' });
  const { order: edited } = await edits.applyEdit(order, { items: [pint()], channel: 'email', reason: 'Changed their mind', refundMethod: 'later' }, { by: 'staff', customerKey: order.customer.email });
  assert.equal(edited.total, 7.95);
  assert.equal(edited.refundedAmount || 0, 0);
  assert.equal(edited.edits.at(-1).money.refundDue, 7.95);
});

test('customers cannot add custom lines, but keep the ones staff added', async () => {
  const order = paidOrder({ items: [{ ...pint(), price: 7.95 }, { productId: 'custom', name: 'Candles', quantity: 1, price: 2 }], subtotal: 9.95, total: 9.95, amountPaid: 9.95 });
  await assert.rejects(edits.priceEdit(order, { items: [pint(), { productId: 'custom', name: 'Free cake', quantity: 1, price: 0 }] }), /Only the creamery/);
  const { priced } = await edits.priceEdit(order, { items: [pint(), pint('Strawberry'), { productId: 'custom', name: 'Candles', quantity: 1, price: 2 }] });
  assert.equal(priced.total, 17.9);
});

test('every customer who orders gets an account, and can sign in with an emailed link', async () => {
  const order = await orders.create({
    customer: { firstName: 'Nora', lastName: 'Link', fullName: 'Nora Link', email: 'Nora.Link@Example.invalid', phone: '555-010-2000' },
    items: [{ ...pint(), price: 7.95 }], total: 7.95, status: 'Pending'
  });
  const record = await customers.findByEmail('nora.link@example.invalid');
  assert.ok(record, 'account made');
  assert.equal(record.firstName, 'Nora');
  assert.equal(record.passwordHash, undefined);
  assert.equal(record.source, 'Order');

  // Backfill is safe to run again and skips people who already have one.
  assert.equal(await customers.syncFromOrders([order, order]), 0);
  assert.equal(await customers.syncFromOrders([{ customer: { firstName: 'Old', email: 'old.timer@example.invalid' }, createdAt: '2025-01-01' }]), 1);

  const session = await customers.signInWithLink(customers.emailLinkToken(record));
  assert.ok(session.token);
  assert.equal(session.customer.email, 'nora.link@example.invalid');
  const fromToken = await customers.fromToken(session.token);
  assert.equal(String(fromToken._id), String(record._id));

  await assert.rejects(customers.signInWithLink(customers.emailLinkToken(record, { hours: -1 })), /expired/);
  await assert.rejects(customers.signInWithLink('nonsense'), /expired/);
});

test('"Send me an account link": an email or phone finds the account, or makes one', async () => {
  const byEmail = await customers.accountForContact({ email: 'New.Person@Example.invalid' });
  assert.equal(byEmail.email, 'new.person@example.invalid');
  assert.equal(byEmail.source, 'Account link');
  assert.equal(String((await customers.accountForContact({ email: 'new.person@example.invalid' }))._id), String(byEmail._id));

  // A phone on an account that has an email finds that account.
  const withPhone = await orders.create({ customer: { firstName: 'Pat', lastName: 'Phone', email: 'pat.phone@example.invalid', phone: '(406) 555-0199' }, items: [{ ...pint(), price: 7.95 }], total: 7.95 });
  const found = await customers.accountForContact({ phone: '406-555-0199' });
  assert.equal(found.email, 'pat.phone@example.invalid');

  // A new number makes a phone-only account; a texted link proves the phone.
  const fresh = await customers.accountForContact({ phone: '406 555 0177' });
  assert.equal(fresh.email, '');
  assert.equal(fresh.phone, '4065550177');
  const session = await customers.signInWithLink(customers.linkToken(fresh, { via: 'sms' }));
  const signedIn = await customers.fromToken(session.token);
  assert.equal(signedIn.verifiedPhone, '4065550177');
  // A text link stops working if the account's phone changes.
  const other = await customers.accountForContact({ phone: '406 555 0166' });
  const link = customers.linkToken(other, { via: 'sms' });
  await customers.customers.update(other._id, { phone: '4065550155' });
  await assert.rejects(customers.signInWithLink(link), /no longer valid/);

  await assert.rejects(customers.accountForContact({ phone: '12345' }), /10-digit/);
  await assert.rejects(customers.accountForContact({ email: 'not-an-email' }), /valid email/);
  assert.ok(withPhone);
});
