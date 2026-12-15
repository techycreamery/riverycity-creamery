const express = require('express');
const auth = require('../lib/auth');
const orders = require('../lib/orders');
const payments = require('../lib/orderPayments');
const customers = require('../lib/customers');
const google = require('../lib/googleSignIn');
const communications = require('../lib/communications');
const launch = require('../lib/launch');
const { buildWindows, buildPickupTimes, resolveDeliveryWindow } = require('./deliveryWindowsRoutes');

// Pages customers reach from links: paying for an order, choosing a pickup or
// delivery time, and their Rewards account. Mounted at /api.
const router = express.Router();

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
};
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

function publicOrder(order) {
  return {
    reference: orders.reference(order),
    firstName: order.customer?.firstName || '',
    fulfillmentMethod: order.fulfillmentMethod,
    pickupTime: order.pickupTime || '',
    storeName: order.storeName || '',
    deliveryWindow: order.deliveryWindow || '',
    items: (order.items || []).map((item) => ({ name: item.name, flavor: item.flavor, size: item.size, quantity: item.quantity, price: item.price })),
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee || 0,
    discounts: order.discounts || [],
    total: order.total,
    amountDue: payments.amountDueCents(order) / 100,
    paid: order.paymentStatus === 'paid',
    status: orders.STATUS_LABELS[order.status || 'Pending'],
    cancelled: order.status === 'Cancelled'
  };
}

async function orderByToken(field, token) {
  const order = token && token.length >= 20 ? await orders.findOne(field, token) : null;
  if (!order) throw fail('This link is no longer valid. Please contact the creamery.', 404);
  return order;
}

// ---- Pay for an order ----
router.get('/pay/:token', handle(async (req, res) => {
  let order = await orderByToken('paymentToken', req.params.token);
  if (req.query.session_id) order = (await payments.confirmCheckout(order, String(req.query.session_id))).order;
  res.json({ order: publicOrder(order) });
}));

router.post('/pay/:token/checkout', handle(async (req, res) => {
  const order = await orderByToken('paymentToken', req.params.token);
  if (order.status === 'Cancelled') throw fail('This order was cancelled.');
  res.json({ url: await payments.createCheckout(order, auth.siteBase(req)) });
}));

// ---- Choose or change the pickup/delivery time ----
async function slotsFor(order) {
  if (order.fulfillmentMethod === 'delivery') {
    return buildWindows().map((window) => ({ id: window.id, day: window.day, date: window.date, time: window.time, value: window.label }));
  }
  // Pickup times at the order's own store; older orders without one use the only pickup store.
  return buildPickupTimes(new Date(), order.storeId || undefined).catch(() => buildPickupTimes(new Date()));
}

router.get('/schedule/:token', handle(async (req, res) => {
  const order = await orderByToken('scheduleToken', req.params.token);
  res.json({ order: publicOrder(order), slots: order.status === 'Cancelled' ? [] : await slotsFor(order) });
}));

router.post('/schedule/:token', handle(async (req, res) => {
  const order = await orderByToken('scheduleToken', req.params.token);
  if (['Completed', 'Cancelled'].includes(order.status)) throw fail('This order can no longer be rescheduled. Please contact the creamery.');
  const value = String(req.body?.value || '');
  const allowed = (await slotsFor(order)).some((slot) => slot.value === value);
  if (!allowed) throw fail('That time is no longer available. Please choose another.');
  let changes;
  let text;
  if (order.fulfillmentMethod === 'delivery') {
    if (!resolveDeliveryWindow(value)) throw fail('That delivery time is no longer available.');
    changes = { deliveryWindow: value };
    text = `Customer chose delivery ${value}`;
  } else {
    if (new Date(`${value}:00-07:00`) < new Date(launch.PICKUP_STARTS_AT)) throw fail(`Pickup starts ${launch.PICKUP_STARTS_LABEL}.`);
    changes = { pickupTime: value };
    text = `Customer chose pickup ${value.replace('T', ' ')}`;
  }
  const updated = await orders.updateWithHistory(order._id, changes, { type: 'schedule', by: 'Customer', text });
  res.json({ order: publicOrder(updated) });
}));

// ---- Customer accounts (Rewards) ----
async function requireCustomer(req) {
  const customer = await customers.fromToken(auth.bearer(req));
  if (!customer) throw fail('Please log in again.', 401);
  return customer;
}

router.post('/account/signup', handle(async (req, res) => {
  try {
    res.status(201).json(await customers.signup(req.body || {}));
  } catch (error) {
    throw fail(error.message);
  }
}));

router.post('/account/login', handle(async (req, res) => {
  const session = await customers.login(req.body?.email, req.body?.password);
  if (!session) throw fail('We could not match that email and password.', 401);
  res.json(session);
}));

router.get('/auth/google-config', (req, res) => {
  res.json(google.publicConfig());
});

router.post('/account/google', handle(async (req, res) => {
  let profile;
  try {
    profile = await google.verify(req.body?.credential);
  } catch (error) {
    throw fail(error.message, error.status || 401);
  }
  try {
    res.json(await customers.googleLogin(profile));
  } catch (error) {
    throw fail(error.message, 403);
  }
}));

router.get('/account/me', handle(async (req, res) => {
  const customer = await requireCustomer(req);
  const mine = (await orders.list()).filter((order) => auth.normalizeEmail(order.customer?.email) === customer.email);
  res.json({ customer: customers.publicCustomer(customer), orders: mine.map(publicOrder) });
}));

router.patch('/account/me', handle(async (req, res) => {
  const customer = await requireCustomer(req);
  res.json({ customer: await customers.updateProfile(customer._id, req.body || {}) });
}));

// Always answers the same way, so it can't be used to find out who has an account.
router.post('/account/reset-request', handle(async (req, res) => {
  const record = await customers.findByEmail(req.body?.email);
  if (record && record.passwordHash && record.active !== false && communications.enabled() && communications.emailConfigured('support')) {
    const { token } = await customers.newResetLink(record._id);
    const link = `${auth.siteBase(req)}/reset-password?token=${token}`;
    await communications.sendEmail(record.email, 'Reset your Steel Barrel Creamery password', `Here's a link to set a new password. It works once, for 48 hours: ${link}`, 'support').catch(() => {});
  }
  res.json({ ok: true });
}));

router.post('/account/reset', handle(async (req, res) => {
  try {
    res.json(await customers.resetPassword(req.body?.token, req.body?.password));
  } catch (error) {
    throw fail(error.message);
  }
}));

module.exports = router;
