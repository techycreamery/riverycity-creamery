const express = require('express');
const auth = require('../lib/auth');
const orders = require('../lib/orders');
const payments = require('../lib/orderPayments');
const customers = require('../lib/customers');
const google = require('../lib/googleSignIn');
const communications = require('../lib/communications');
const launch = require('../lib/launch');
const orderEdits = require('../lib/orderEdits');
const ratings = require('../lib/ratings');
const store = require('../lib/communicationStore');
const { phoneNumber } = require('../lib/communicationSecurity');
const customerCredit = require('../lib/customerCredit');
const storeCredit = require('../lib/storeCredit');
const discounts = require('../lib/discounts');
const customerPhotos = require('../lib/customerPhotos');
const { buildWindows, buildPickupTimes, resolveDeliveryWindow } = require('./deliveryWindowsRoutes');

// Pages customers reach from links: paying for an order, choosing a pickup or
// delivery time, and their Rewards account. Mounted at /api.
const messageTemplates = require('../lib/messageTemplates');
const { renderMessageEmail } = require('../lib/orderEmail');

// Account emails, in the words set under Marketing → Message builder (or pasted HTML).
async function sendWords(id, email, vars) {
  try {
    const words = await messageTemplates.wordsFor(id, vars);
    await communications.sendEmail(email, words.subject, words.text, 'support', null,
      () => (words.html ? { html: words.html, attachments: [] }
        : renderMessageEmail({ subject: words.subject, headline: words.headline || words.subject, text: words.text, button: vars.link ? { label: id === 'password-reset' ? 'Set a new password' : 'Open my account', link: vars.link } : null })));
  } catch {
    // Sign-in emails never block the request; the person can ask again.
  }
}

const router = express.Router();
// Website traffic and A/B tests (the site sends events here).
router.use(require('./siteAnalyticsRoutes').publicRoutes);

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

// Their orders: placed with the account's email, or with a phone number they
// proved is theirs by signing in with a texted link.
const ownsOrder = (customer, order) =>
  (Boolean(customer.email) && auth.normalizeEmail(order?.customer?.email) === auth.normalizeEmail(customer.email)) ||
  (String(customer.verifiedPhone || '').length === 10 && customers.phoneDigits(order?.customer?.phone) === customer.verifiedPhone);
const creditKey = (customer) => (customer.email ? auth.normalizeEmail(customer.email) : customer.verifiedPhone ? `phone:${customer.verifiedPhone}` : '');

// An order as its owner sees it in their account, with what they need to change it.
function accountOrder(order, base, stars = {}) {
  const view = publicOrder(order);
  const rateable = ratings.canRate(order);
  return {
    ...view,
    id: String(order._id),
    createdAt: order.createdAt,
    notes: order.notes || '',
    discountCode: order.discountCode || '',
    items: (order.items || []).map((item) => ({
      productId: item.productId,
      name: item.name,
      flavor: item.flavor,
      size: item.size,
      cakeBuild: item.cakeBuild,
      customizations: item.customizations,
      quantity: item.quantity,
      price: item.price
    })),
    canEdit: orderEdits.customerCanEdit(order),
    payLink: view.amountDue > 0 && order.paymentToken && !view.cancelled ? `${base}/pay/${order.paymentToken}` : '',
    refunded: Number(order.refundedAmount || 0),
    // Once completed, each flavor or product in it can get 1 to 5 stars.
    canRate: rateable,
    ratings: rateable ? ratings.rateableProducts(order).map((product) => ({ ...product, stars: stars[product.key] || 0 })) : []
  };
}

router.get('/account/me', handle(async (req, res) => {
  const customer = await requireCustomer(req);
  const mine = (await orders.list())
    .filter((order) => ownsOrder(customer, order))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  // An account made from a texted link has no name yet: use the one on their latest order.
  const stars = await ratings.forOrders(mine.filter(ratings.canRate).map((order) => order._id));
  const shown = customers.publicCustomer(customer);
  if (!shown.firstName && mine[0]?.customer?.firstName) Object.assign(shown, { firstName: mine[0].customer.firstName, lastName: mine[0].customer.lastName || '' });
  res.json({
    customer: shown,
    orders: mine.map((order) => accountOrder(order, auth.siteBase(req), stars[String(order._id)])),
    storeCredit: await accountCredit(customer),
    discountCodes: await accountCodes(customer),
    rewards: await require('../lib/rewards').summaryFor(require('../lib/rewards').keysForCustomer(customer)),
    referral: await require('../lib/referrals').summaryFor(require('../lib/rewards').keysForCustomer(customer), { firstName: shown.firstName })
  });
}));

// ---- Saved delivery addresses, to pick from at checkout ----
// Their delivery orders fill these in; staff can edit them (Customers > Addresses).
router.get('/account/addresses', handle(async (req, res) => {
  const customer = await requireCustomer(req);
  const customerAddresses = require('../lib/customerAddresses');
  const key = require('../lib/rewards').keysForCustomer(customer)[0];
  if (!key) return res.json({ addresses: [] });
  const mine = (await orders.list()).filter((order) => ownsOrder(customer, order));
  await customerAddresses.syncFromOrders(key, mine);
  res.json({ addresses: await customerAddresses.forCheckout(key) });
}));

// ---- Rewards: choosing a reward from the account ----
router.post('/account/rewards/:planId/redeem', handle(async (req, res) => {
  const customer = await requireCustomer(req);
  const rewards = require('../lib/rewards');
  const given = await rewards.redeem(req.params.planId, String(req.body?.levelId || ''), customer);
  res.json({ reward: { title: given.title, code: given.code || '', kind: given.kind }, rewards: await rewards.summaryFor(rewards.keysForCustomer(customer)), storeCredit: await accountCredit(customer), discountCodes: await accountCodes(customer) });
}));

// ---- Rating an order from a "How was your order?" link (no sign-in) ----
async function orderFromRatingLink(req) {
  const order = await require('../lib/ratingRequests').orderForToken(req.params.token);
  if (!order) throw fail('This rating link has expired. Sign in to your account to rate your order.', 404);
  return order;
}
async function ratingPage(order) {
  const given = await ratings.forOrder(order._id);
  return {
    orderRef: String(order._id).slice(-6).toUpperCase(),
    firstName: String(order.customer?.firstName || '').trim(),
    placedAt: order.createdAt,
    canRate: ratings.canRate(order),
    products: ratings.rateableProducts(order).map((product) => ({ ...product, stars: given[product.key] || 0 })),
    offers: await require('../lib/rewards').ratingOffer(order)
  };
}
router.get('/rate/:token', handle(async (req, res) => {
  res.json(await ratingPage(await orderFromRatingLink(req)));
}));
router.post('/rate/:token', handle(async (req, res) => {
  const order = await orderFromRatingLink(req);
  await ratings.rate(order, String(req.body?.productKey || ''), req.body?.stars, 'link');
  require('../lib/orderStats').forget();
  res.json(await ratingPage(order));
}));

// Profile photo: the browser sends it already shrunk to a small square.
router.post(
  '/account/photo',
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: `${customerPhotos.MAX_BYTES + 1024}b` }),
  handle(async (req, res) => {
    const customer = await requireCustomer(req);
    const updated = await customerPhotos.save(customer, req.body, req.headers['content-type']);
    res.json({ customer: customers.publicCustomer(updated) });
  })
);

router.delete('/account/photo', handle(async (req, res) => {
  const customer = await requireCustomer(req);
  res.json({ customer: customers.publicCustomer(await customerPhotos.remove(customer)) });
}));

router.get('/account/photos/:id', async (req, res) => {
  try {
    const photo = await customerPhotos.get(req.params.id);
    if (!photo) return res.status(404).end();
    res.set({ 'Content-Type': photo.mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
    return res.send(photo.buffer);
  } catch {
    return res.status(500).end();
  }
});

// Their store credit: the balance and the latest changes to it.
async function accountCredit(customer) {
  const entries = [];
  for (const key of customerCredit.keysFor(customer)) entries.push(...(await storeCredit.entriesFor(key)));
  entries.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return {
    balance: (await customerCredit.balanceCents(customer)) / 100,
    history: entries.slice(0, 8).map((entry) => ({ at: entry.at, amount: Number(entry.amountCents || 0) / 100, reason: entry.reason || '' }))
  };
}

// Discount codes set aside for their email or phone that still work.
async function accountCodes(customer) {
  const phone = customer.verifiedPhone || '';
  const codes = await discounts.codesFor({ email: customer.email, phone });
  return codes.map((code) => ({
    code: code.code,
    description: code.description || '',
    offers: (code.benefits || []).map((benefit) => discounts.benefitLabel(benefit)),
    endsAt: code.endsAt || null,
    minSubtotal: code.minSubtotal || 0,
    usesLeft: code.maxUses ? Math.max(0, code.maxUses - (code.timesUsed || 0)) : null
  }));
}

async function ownOrder(req) {
  const customer = await requireCustomer(req);
  const order = await orders.get(req.params.id);
  if (!order || !ownsOrder(customer, order)) throw fail('Order not found.', 404);
  return { customer, order };
}

// ---- Rating a completed order ----
router.post('/account/orders/:id/rating', handle(async (req, res) => {
  const { customer, order } = await ownOrder(req);
  await ratings.rate(order, String(req.body?.productKey || ''), req.body?.stars, customer._id ? String(customer._id) : '');
  require('../lib/orderStats').forget();
  res.json({ order: accountOrder(order, auth.siteBase(req), await ratings.forOrder(order._id)) });
}));

// ---- Changing an order from the account ----
// Prices the changed order and says what it means for payment.
router.post('/account/orders/:id/edit/quote', handle(async (req, res) => {
  const { order } = await ownOrder(req);
  if (!orderEdits.customerCanEdit(order)) throw fail("We've already started making this order, so it can't be changed online. Please call the creamery.");
  try {
    const { priced } = await orderEdits.priceEdit(order, { items: req.body?.items }, { by: 'customer' });
    res.json({ quote: orderEdits.quoteFor(order, priced), order: accountOrder(order, auth.siteBase(req)) });
  } catch (error) {
    throw fail(error.message, error.statusCode || error.status || 400);
  }
}));

// Saves the change. pay: 'now' (go to card payment) or 'link' (email a link) when
// it costs more; refundMethod: 'card' or 'store-credit' when it costs less.
router.post('/account/orders/:id/edit', handle(async (req, res) => {
  const { customer, order } = await ownOrder(req);
  const body = req.body || {};
  let result;
  try {
    result = await orderEdits.applyEdit(order, {
      items: body.items,
      notes: body.notes,
      reason: body.reason,
      refundMethod: body.refundMethod,
      expectedTotal: body.expectedTotal
    }, { by: 'customer', actor: `${customer.firstName || order.customer?.firstName || 'Customer'} (online)`, customerKey: creditKey(customer) });
  } catch (error) {
    if (error.type && String(error.type).startsWith('Stripe')) throw fail(`The card refund didn't go through: ${error.message}. Please contact the creamery.`, 502);
    throw fail(error.message, error.statusCode || error.status || 400);
  }
  let updated = result.order;
  let payUrl = '';
  let linkSent = false;
  if (payments.amountDueCents(updated) > 0) {
    updated = await payments.ensurePaymentLink(updated, 'Customer');
    const link = `${auth.siteBase(req)}/pay/${updated.paymentToken}`;
    if (body.pay === 'now') {
      try {
        payUrl = await payments.createCheckout(updated, auth.siteBase(req));
      } catch {
        payUrl = link;
      }
    } else if (updated.customer?.email && communications.enabled() && communications.emailConfigured('orders') && (await messageTemplates.builtInOn('pay-rest'))) {
      // Words from Marketing → Message builder ("Pay the rest").
      const words = await messageTemplates.wordsFor('pay-rest', { ...(await messageTemplates.orderVars(updated)), payLink: link });
      const text = words.text;
      linkSent = await communications.sendEmail(updated.customer.email, words.subject, text, 'orders', null,
        (links) => communications.linkEmail('payment-link', updated, link, text, links))
        .then(() => true, () => false);
    }
  }
  res.json({ order: accountOrder(updated, auth.siteBase(req)), money: result.money, refundMethod: result.refundMethod, payUrl, linkSent });
}));

// ---- Push notifications (the phone app) ----
// The app sends its push token once the customer allows notifications.
const push = require('../lib/push');
router.post('/account/push-device', handle(async (req, res) => {
  const customer = await requireCustomer(req);
  try {
    const device = await push.register(customer, { token: req.body?.token, platform: req.body?.platform, orderUpdates: req.body?.orderUpdates });
    res.json({ device: { orderUpdates: device.orderUpdates !== false } });
  } catch (error) {
    throw fail(error.message);
  }
}));

router.get('/account/push-device', handle(async (req, res) => {
  const customer = await requireCustomer(req);
  const device = await push.forCustomer(customer, req.query.token);
  res.json({ device: device ? { orderUpdates: device.orderUpdates !== false } : null });
}));

router.delete('/account/push-device', handle(async (req, res) => {
  const customer = await requireCustomer(req);
  await push.unregister(customer, req.body?.token || req.query.token);
  res.json({ ok: true });
}));

// ---- "Send me an account link" (email or text) ----
// Everyone who has ordered has an account; this is how they get in without a
// password. Asking with an email or phone that has no account makes one. The
// answer is always the same, so it can't reveal who has an account.
// Throttled, so nobody can use it to flood someone's inbox or phone.
const linkRequests = new Map();
function tooMany(key, limit, minutes) {
  const now = Date.now();
  const recent = (linkRequests.get(key) || []).filter((at) => now - at < minutes * 60000);
  if (recent.length >= limit) return true;
  recent.push(now);
  linkRequests.set(key, recent);
  if (linkRequests.size > 5000) linkRequests.clear();
  return false;
}

async function sendAccountLink(req, { email, phone, app = false }) {
  const viaText = !email && Boolean(phone);
  const where = viaText ? `phone:${customers.phoneDigits(phone)}` : `email:${auth.normalizeEmail(email)}`;
  // Behind Render's proxy the client is the last address the proxy added.
  const ip = String(req.headers['x-forwarded-for'] || '').split(',').map((part) => part.trim()).filter(Boolean).pop() || req.ip;
  if (tooMany(`ip:${ip}`, 10, 60)) throw fail('Too many requests. Please wait a few minutes and try again.', 429);
  if (tooMany(where, 3, 15)) return;
  const record = await customers.accountForContact({ email, phone });
  if (!record || record.active === false || !communications.enabled()) return;
  const link = `${auth.siteBase(req)}/account/signin?token=${encodeURIComponent(customers.linkToken(record, { hours: 1, via: viaText ? 'sms' : 'email' }))}`;
  if (viaText) {
    const to = phoneNumber(record.phone);
    const blocked = to && (await store.current().suppressions.get(to))?.blocked;
    if (!to || blocked) return;
    // From the app: a code to type in (the app can't open the link).
    const text = app
      ? (await messageTemplates.wordsFor('signin-code', { code: await customers.newSignInCode(record, { via: 'sms' }), link })).sms
      : (await messageTemplates.wordsFor('signin-link', { link })).sms;
    await communications.sendSms(to, text).catch(() => {});
  } else if (communications.emailConfigured('support')) {
    if (app) {
      const code = await customers.newSignInCode(record, { via: 'email' });
      await sendWords('signin-code', record.email, { code, link });
    } else {
      await sendWords('signin-link', record.email, { link });
    }
  }
}

router.post('/account/link', handle(async (req, res) => {
  const email = String(req.body?.email || '').trim();
  const phone = String(req.body?.phone || '').trim();
  if (!email && !phone) throw fail('Enter your email or phone number.');
  try {
    await sendAccountLink(req, { email, phone: email ? '' : phone, app: req.body?.app === true });
  } catch (error) {
    throw fail(error.message, error.status || 400);
  }
  res.json({ ok: true });
}));

// The app's half: the code from that email or text signs them in.
router.post('/account/code/verify', handle(async (req, res) => {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',').map((part) => part.trim()).filter(Boolean).pop() || req.ip;
  if (tooMany(`code-ip:${ip}`, 20, 15)) throw fail('Too many tries. Please wait a few minutes and try again.', 429);
  try {
    res.json(await customers.signInWithCode({ email: req.body?.email, phone: req.body?.email ? '' : req.body?.phone, code: req.body?.code }));
  } catch (error) {
    throw fail(error.message, 401);
  }
}));

// Older name for the email version.
router.post('/account/email-link', handle(async (req, res) => {
  try {
    await sendAccountLink(req, { email: String(req.body?.email || '').trim() });
  } catch (error) {
    throw fail(error.message, error.status || 400);
  }
  res.json({ ok: true });
}));

router.post('/account/email-link/verify', handle(async (req, res) => {
  try {
    res.json(await customers.signInWithLink(req.body?.token));
  } catch (error) {
    throw fail(error.message, 401);
  }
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
    await sendWords('password-reset', record.email, { link });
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
