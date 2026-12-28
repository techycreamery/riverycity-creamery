const express = require('express');
const { formatName, formatFullName } = require('../lib/names');
const auth = require('../lib/auth');
const store = require('../lib/store');
const orders = require('../lib/orders');
const customers = require('../lib/customers');
const staffUsers = require('../lib/staffUsers');
const communications = require('../lib/communications');
const communicationStore = require('../lib/communicationStore');
const { withFooter, unsubscribeUrl } = require('../lib/emailFooter');
const { can, allows, inScope, companyView, actorName, rolesChanged } = require('../lib/adminAuth');
const places = require('../lib/places');
const access = require('../lib/access');
const permissions = require('../lib/permissions');
const staffPhotos = require('../lib/staffPhotos');
const payments = require('../lib/orderPayments');

// Back office: orders and their workflow, messages, payment and scheduling links,
// customers, mailing list, online chats, tasks and users. Mounted at /api/admin.
const router = express.Router();
// Website traffic and A/B tests (Reports → Traffic and A/B tests).
router.use(require('./siteAnalyticsRoutes').admin);
// The home page's banners (Website → Banners).
router.use(require('./homeBannerRoutes'));

const stores = require('../lib/stores');
const smsDelivery = require('../lib/smsDelivery');

const messages = store.collection('messages');
const tasks = store.collection('tasks');
const automation = require('../lib/automation');
const chats = store.collection('support_chats');
const mailingList = store.collection('mailing_list');

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    const status = error.status || (error.userFacing ? 400 : 500);
    res.status(status).json({ error: error.message });
  }
};

function userError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

const byNewest = (a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
const money = (value) => `$${Number(value || 0).toFixed(2)}`;

function phoneDigits(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  return digits ? `+${digits}` : '';
}

// Opens a ready-written email or text in the staff member's own Mail or Messages app.
function composeUrl(channel, to, subject, body, purpose) {
  if (channel === 'Text') {
    const phone = phoneDigits(to.phone);
    return phone ? `sms:${phone}?&body=${encodeURIComponent(body)}` : '';
  }
  if (!to.email) return '';
  const emailBody = withFooter(String(body), purpose, unsubscribeUrl(to.email, purpose));
  return `mailto:${encodeURIComponent(to.email)}?subject=${encodeURIComponent(subject || '')}&body=${encodeURIComponent(emailBody)}`;
}

function liveSendingOn(channel) {
  if (process.env.NOTIFICATIONS_ENABLED !== 'true') return false;
  if (channel === 'Text') return Boolean(process.env.TWILIO_ACCOUNT_SID && (process.env.TWILIO_MESSAGING_SERVICE_SID || process.env.TWILIO_FROM_NUMBER));
  return communications.emailConfigured('support');
}

function orderSummary(order) {
  const items = (order.items || []).map((item) => `${item.quantity} x ${[item.flavor, item.size].filter(Boolean).join(' ') || item.name}`);
  return items.join(', ');
}

function withLabels(order) {
  return {
    ...order,
    reference: order.reference || orders.reference(order),
    statusLabel: orders.STATUS_LABELS[order.status || 'Pending'] || order.status,
    amountDue: payments.amountDueCents(order) / 100,
    refundable: refunds.refundableCents(order) / 100,
    refundedAmount: refunds.refundedCents(order) / 100,
    canRefundToCard: refunds.paidByCard(order)
  };
}

// ---- Places (stores and groups) ----
// The order in the URL must belong to a store in the place being looked at.
async function orderHere(req, res, next) {
  try {
    const order = await orders.get(req.params.id);
    if (order && !inScope(req, order)) return res.status(404).json({ error: "That order isn't in the store you're looking at. Switch stores at the top." });
    return next();
  } catch (error) {
    return next(error);
  }
}

async function storeNamesById() {
  return Object.fromEntries((await stores.list()).map((entry) => [entry._id, entry.name]));
}

// The store an order taken here is priced at: its pickup store, else the store being looked at.
function staffOrderStore(req, body) {
  const pickup = body.fulfillmentMethod === 'pickup' && req.scope.storeIds.includes(String(body.storeId || '')) ? String(body.storeId) : '';
  return pickup || hereStoreId(req);
}

// The store a new record made here belongs to: the one being looked at, or the first store.
const hereStoreId = (req) => (req.scope.storeIds.length === 1 ? req.scope.storeIds[0] : req.scope.defaultStoreId);

// ---- Who am I ----
router.get('/me', can(), handle(async (req, res) => {
  const photoUrl = staffPhotos.urlFor(await staffPhotos.photoIdFor(req.admin.id));
  // The places this person can switch between (for the switcher at the top).
  const { nodes } = await places.load();
  const visible = access.visibleKeys(req.staffUser, nodes);
  res.json({
    admin: { ...req.admin, photoUrl, hasPin: Boolean(req.staffUser?.pinHash) },
    roles: staffUsers.ROLES,
    place: { key: req.scope.place, name: req.scope.name, all: req.scope.all, storeCount: req.scope.storeIds.length },
    // The stores in it, for "Counting at" on the stock screens.
    stores: await (async () => { const names = await storeNamesById(); return req.scope.storeIds.map((id) => ({ id, name: names[id] || '' })).sort((a, b) => a.name.localeCompare(b.name)); })(),
    homeStoreId: await require('../lib/storeStock').homeStoreId(),
    stockStoreId: await stockStore(req),
    places: places.flatten(nodes, visible)
  });
}));

// ---- My profile photo ----
router.put('/me/photo', can(), express.raw({ type: ['image/*'], limit: `${staffPhotos.MAX_BYTES}b` }), handle(async (req, res) => {
  res.json({ photoUrl: await staffPhotos.save(req.admin.id, req.body, req.get('content-type')) });
}));

router.delete('/me/photo', can(), handle(async (req, res) => {
  await staffPhotos.remove(req.admin.id);
  res.json({ photoUrl: '' });
}));

// ---- My PIN for the kitchen tablet ----
router.put('/me/pin', can(), handle(async (req, res) => {
  if (req.admin.id === staffUsers.ENV_OWNER_ID) throw userError('The server login can’t have a PIN. Sign in with your own account to set one.');
  try {
    res.json(await require('../lib/devices').setPin(req.admin.id, req.body?.pin ?? null));
  } catch (error) {
    throw userError(error.message, error.status || 400);
  }
}));

// ---- Store devices: kitchen tablets and order kiosks (lib/devices.js) ----
const devices = require('../lib/devices');
const deviceHere = async (req) => {
  const device = await devices.get(req.params.id);
  if (!device || !req.scope.storeIds.includes(device.storeId)) throw userError('Device not found.', 404);
  return device;
};

router.get('/devices', can('devices.manage'), handle(async (req, res) => {
  const names = await storeNamesById();
  res.json({
    devices: await devices.list(req.scope.storeIds),
    stores: req.scope.storeIds.map((id) => ({ id, name: names[id] || '' })).sort((a, b) => a.name.localeCompare(b.name)),
    kinds: devices.KINDS,
    sharedPinAllowed: await devices.sharedPinAllowed(),
    canChangeSharedPin: access.isCompanyOwner(req.staffUser)
  });
}));

router.post('/devices/pairing', can('devices.manage'), handle(async (req, res) => {
  const storeId = String(req.body?.storeId || '');
  if (!req.scope.storeIds.includes(storeId)) throw userError('Choose one of your stores.');
  try {
    res.json(await devices.startPairing({ storeId, kind: req.body?.kind, name: req.body?.name }, actorName(req)));
  } catch (error) {
    throw userError(error.message, error.status || 400);
  }
}));

router.patch('/devices/:id', can('devices.manage'), handle(async (req, res) => {
  await deviceHere(req);
  try {
    res.json({ device: await devices.rename(req.params.id, req.body?.name) });
  } catch (error) {
    throw userError(error.message, error.status || 400);
  }
}));

router.delete('/devices/:id', can('devices.manage'), handle(async (req, res) => {
  await deviceHere(req);
  await devices.remove(req.params.id);
  res.json({ ok: true });
}));

router.put('/devices/shared-pin', can('devices.manage'), handle(async (req, res) => {
  if (!access.isCompanyOwner(req.staffUser)) throw userError('Only an owner of the whole company can change this.', 403);
  res.json({ sharedPinAllowed: await devices.setSharedPin(req.body?.allowed === true, actorName(req)) });
}));

// A person's tablet PIN, set or cleared by someone who manages them.
router.put('/users/:id/pin', can('devices.manage'), handle(async (req, res) => {
  const user = await staffUsers.users.get(req.params.id);
  if (!user) throw userError('User not found.', 404);
  try {
    await staffUsers.checkManages(req.staffUser, user);
    const { nodes } = await places.load();
    const visible = access.visibleKeys(req.staffUser, nodes);
    if (!access.liveAssignments(user, nodes).some((entry) => visible.has(entry.place)) && !access.isCompanyOwner(req.staffUser)) throw userError('User not found.', 404);
    res.json(await devices.setPin(user._id, req.body?.pin ?? null));
  } catch (error) {
    throw userError(error.message, error.status || 400);
  }
}));

// ---- Overview ----
router.get('/overview', can(), handle(async (req, res) => {
  await syncFromOrders();
  const [everyOrder, everyTask, everyChat, list] = await Promise.all([orders.list(), tasks.list(), chats.list(), mailingList.list()]);
  const allOrders = everyOrder.filter((order) => inScope(req, order));
  const allChats = everyChat.filter((chat) => inScope(req, chat));
  const allTasks = await tasksHere(req, everyTask);
  const open = allOrders.filter((order) => orders.OPEN_STATUSES.includes(order.status || 'Pending'));
  const due = allOrders.map(withLabels).filter((order) => order.status !== 'Cancelled').reduce((sum, order) => sum + order.amountDue, 0);
  const myGroupIds = (await automation.groupsFor(req.admin.id)).map((group) => group._id);
  res.json({
    totals: {
      orders: allOrders.length,
      openOrders: open.length,
      amountDue: Number(due.toFixed(2)),
      openTasks: allTasks.filter(automation.taskIsOpen).length,
      myOpenTasks: allTasks.filter((task) => automation.taskIsOpen(task) && (task.assigneeId === req.admin.id || (!task.assigneeId && task.groupId && myGroupIds.includes(task.groupId)))).length,
      openChats: allChats.filter((chat) => chat.status !== 'Resolved').length,
      subscribers: list.filter((entry) => entry.status !== 'Unsubscribed').length
    }
  });
}));

// ---- Orders and workflow ----
router.get('/orders', can('orders.view'), handle(async (req, res) => {
  const list = (await orders.list()).filter((order) => inScope(req, order));
  const storeNames = await storeNamesById();
  res.json({ orders: list.map((order) => ({ ...withLabels(order), storeId: places.storeOfRecord(order, req.scope.defaultStoreId), storeLabel: storeNames[places.storeOfRecord(order, req.scope.defaultStoreId)] || order.storeName || '' })), multiStore: req.scope.storeIds.length > 1, statuses: orders.STATUSES.map((value) => ({ value, label: orders.STATUS_LABELS[value] })) });
}));

const { cleanTags } = require('../lib/tags');
const refunds = require('../lib/refunds');
const storeCredit = require('../lib/storeCredit');

// "12.50" or 12.5 -> 1250. Returns NaN for anything that isn't a number.
const toCents = (value) => {
  const number = Number(String(value ?? '').replace(/[$,\s]/g, ''));
  return Number.isFinite(number) ? Math.round(number * 100) : NaN;
};

async function customerKeyForOrder(order) {
  const [records, allOrders] = await Promise.all([customers.customers.list(), orders.list()]);
  return customerIndex(records, allOrders).orderKey(order);
}

// Refund a paid order: back to the card (Stripe), paid back by hand, or as store credit.
router.post('/orders/:id/refund', can('orders.refund'), orderHere, handle(async (req, res) => {
  const order = await orders.get(req.params.id);
  if (!order) throw userError('Order not found.', 404);
  const body = req.body || {};
  const customerKey = body.method === 'store-credit' ? await customerKeyForOrder(order) : '';
  try {
    const updated = await refunds.refund(order, { amountCents: toCents(body.amount), method: body.method, reason: body.reason, by: actorName(req), customerKey });
    res.json({ order: withLabels(updated) });
  } catch (error) {
    if (error.type && String(error.type).startsWith('Stripe')) throw userError(`Stripe refused the refund: ${error.message}`, 502);
    throw error;
  }
}));

// The customer's store credit balance, shown on the order.
router.get('/orders/:id/store-credit', can('orders.view'), orderHere, handle(async (req, res) => {
  const order = await orders.get(req.params.id);
  if (!order) throw userError('Order not found.', 404);
  const key = await customerKeyForOrder(order);
  res.json({ balance: key ? (await storeCredit.balanceCents(key)) / 100 : 0 });
}));

// Pay all or part of an order with the customer's store credit.
router.post('/orders/:id/store-credit', can('orders.manage'), orderHere, handle(async (req, res) => {
  const order = await orders.get(req.params.id);
  if (!order) throw userError('Order not found.', 404);
  const due = payments.amountDueCents(order);
  if (!due) throw userError('This order is already paid.');
  const key = await customerKeyForOrder(order);
  const balance = await storeCredit.balanceCents(key);
  const amount = req.body?.amount === undefined || req.body?.amount === '' ? Math.min(due, balance) : toCents(req.body.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw userError('Enter the amount of store credit to use.');
  if (amount > due) throw userError(`This order only has $${(due / 100).toFixed(2)} left to pay.`);
  if (amount > balance) throw userError(`They only have $${(balance / 100).toFixed(2)} in store credit.`);
  const reference = orders.reference(order);
  await storeCredit.add(key, { amountCents: -amount, reason: `Used on order #${reference}`, by: actorName(req), orderId: order._id, reference });
  const used = Math.round(Number(order.storeCreditUsed || 0) * 100) + amount;
  let updated;
  if (amount === due) {
    await orders.update(order._id, { storeCreditUsed: used / 100 });
    updated = await payments.markPaid({ ...order, storeCreditUsed: used / 100 }, { method: 'store credit', by: actorName(req), amountCents: amount });
  } else {
    const paid = Math.round(Number(order.amountPaid || 0) * 100) + amount;
    updated = await orders.updateWithHistory(order._id, { amountPaid: paid / 100, storeCreditUsed: used / 100 }, { type: 'payment', by: actorName(req), text: `Paid $${(amount / 100).toFixed(2)} with store credit` });
  }
  res.json({ order: withLabels(updated) });
}));

router.patch('/orders/:id', can('orders.manage'), orderHere, handle(async (req, res) => {
  const { status, adminNotes, tags } = req.body || {};
  let order = await orders.get(req.params.id);
  if (!order) throw userError('Order not found.', 404);
  if (status !== undefined) order = await orders.setStatus(order._id, status, actorName(req));
  if (adminNotes !== undefined) {
    order = await orders.updateWithHistory(order._id, { adminNotes: String(adminNotes).slice(0, 4000) }, { type: 'note', by: actorName(req), byId: req.admin?.id || '', text: 'Updated staff notes' });
  }
  if (tags !== undefined) {
    const next = cleanTags(tags);
    const text = next.length ? `Tags: ${next.join(', ')}` : 'Removed all tags';
    order = await orders.updateWithHistory(order._id, { tags: next }, { type: 'tags', by: actorName(req), text });
  }
  res.json({ order: withLabels(order) });
}));

// ---- Changing an order ----
// Staff can change anything the new-order form has. A note saying why, and how
// the customer asked, are required; both go in the order's history.
const orderEdits = require('../lib/orderEdits');

router.post('/orders/:id/edit/quote', can('orders.manage'), orderHere, handle(async (req, res) => {
  const order = await orders.get(req.params.id);
  if (!order) throw userError('Order not found.', 404);
  try {
    const { priced } = await orderEdits.priceEdit(order, req.body || {}, { by: 'staff' });
    res.json(orderEdits.quoteFor(order, priced));
  } catch (error) {
    throw userError(error.message, error.statusCode || error.status || 400);
  }
}));

router.post('/orders/:id/edit', can('orders.manage'), orderHere, handle(async (req, res) => {
  const order = await orders.get(req.params.id);
  if (!order) throw userError('Order not found.', 404);
  const body = req.body || {};
  // Giving money back is a manager's call, as with refunds.
  if (body.refundMethod && !['later', 'store-credit'].includes(body.refundMethod) && !allows(req, 'orders.refund')) {
    throw userError('Refunding money needs the "Refund orders" permission. Choose store credit or "Settle later".', 403);
  }
  if (body.storeId && (body.fulfillmentMethod || order.fulfillmentMethod) === 'pickup') {
    try {
      const pickupStore = await stores.forPickup(body.storeId);
      if (body.pickupTime && body.pickupTime !== order.pickupTime && body.outsideHours !== true) stores.checkPickupTime(pickupStore, body.pickupTime, { staff: true });
      body.storeId = pickupStore._id;
      body.storeName = pickupStore.name;
    } catch (error) {
      throw userError(error.message);
    }
  }
  const customerKey = await customerKeyForOrder({ ...order, customer: { ...order.customer, ...(body.customer || {}) } });
  try {
    const result = await orderEdits.applyEdit(order, body, { by: 'staff', actor: actorName(req), customerKey });
    let updated = result.order;
    if (body.payment?.when === 'now' && payments.amountDueCents(updated) > 0) {
      updated = await payments.markPaid(updated, { method: String(body.payment.method || 'In person').slice(0, 60), by: actorName(req) });
    }
    res.json({ order: withLabels(updated), money: result.money });
  } catch (error) {
    if (error.type && String(error.type).startsWith('Stripe')) throw userError(`Stripe refused the refund: ${error.message}`, 502);
    throw userError(error.message, error.statusCode || error.status || 400);
  }
}));

// Every tag in use on orders and customers, most used first, for suggestions.
router.get('/tags', can('orders.view'), handle(async (req, res) => {
  const [allOrders, records] = await Promise.all([orders.list(), customers.customers.list()]);
  const counts = new Map();
  const count = (tag, kind) => {
    const key = tag.toLowerCase();
    const entry = counts.get(key) || { tag, orders: 0, customers: 0 };
    entry[kind] += 1;
    counts.set(key, entry);
  };
  allOrders.forEach((order) => (order.tags || []).forEach((tag) => count(tag, 'orders')));
  records.forEach((record) => (record.tags || []).forEach((tag) => count(tag, 'customers')));
  const tags = [...counts.values()].sort((a, b) => b.orders + b.customers - (a.orders + a.customers) || a.tag.localeCompare(b.tag));
  res.json({ tags });
}));

// ---- Taking an order by phone or in person ----
// Priced by the same server price list as the website. Staff may add custom
// lines, a discount with a reason, or waive the delivery fee.
const { priceOrder } = require('../lib/orderPayload');
const { choices: consentChoices } = require('../lib/communicationSecurity');
const ORDER_SOURCES = { phone: 'Phone call', 'in-person': 'In person' };

function staffPricingBody(body) {
  return {
    items: body.items,
    fulfillmentMethod: body.fulfillmentMethod === 'delivery' ? 'delivery' : 'pickup',
    deliveryZip: body.deliveryZip,
    discountCode: body.discountCode,
    staffDiscount: body.staffDiscount,
    waiveDeliveryFee: body.waiveDeliveryFee === true,
    customer: { email: body.customer?.email, phone: body.customer?.phone }
  };
}

// Finding a returning customer while taking an order. Matches name, phone or email
// across past orders, customer accounts and the mailing list. Open to all staff,
// since anyone at the counter may take an order; returns contact details only.
router.get('/orders/customer-search', can('orders.view'), handle(async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase().slice(0, 80);
  const digits = q.replace(/\D/g, '');
  if (q.length < 2) return res.json({ customers: [] });
  const [records, allOrders, list] = await Promise.all([customers.customers.list(), orders.list(), mailingList.list()]);
  const people = new Map();
  const keyOf = (email, phone, name) => auth.normalizeEmail(email) || (String(phone || '').replace(/\D/g, '').slice(-10) ? `phone:${String(phone).replace(/\D/g, '').slice(-10)}` : name ? `name:${name.toLowerCase()}` : '');
  const add = (data, when) => {
    const key = keyOf(data.email, data.phone, `${data.firstName || ''} ${data.lastName || ''}`.trim());
    if (!key) return null;
    const item = people.get(key) || { key, firstName: '', lastName: '', email: '', phone: '', address: '', deliveryZip: '', orderCount: 0, lastOrderAt: '', hasAccount: false };
    for (const field of ['firstName', 'lastName', 'email', 'phone']) {
      if (!item[field] && data[field]) item[field] = String(data[field]);
    }
    if (when && String(when) > String(item.lastOrderAt)) item.lastOrderAt = when;
    people.set(key, item);
    return item;
  };
  for (const record of records) {
    const item = add(customers.publicCustomer(record));
    if (item) item.hasAccount = true;
  }
  // Newest orders first, so the latest address wins.
  const sorted = [...allOrders].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  for (const order of sorted) {
    const item = add(order.customer || {}, order.createdAt);
    if (!item) continue;
    item.orderCount += 1;
    if (!item.address && order.customer?.address) {
      item.address = order.customer.address;
      item.deliveryZip = order.deliveryZip || '';
    }
  }
  for (const subscriber of list) {
    const [firstName, ...rest] = String(subscriber.name || '').split(' ');
    add({ firstName, lastName: rest.join(' '), email: subscriber.email, phone: subscriber.phone });
  }
  const matches = [...people.values()].filter((item) => {
    const name = `${item.firstName} ${item.lastName}`.toLowerCase();
    return name.includes(q) || item.email.toLowerCase().includes(q) || (digits.length >= 3 && item.phone.replace(/\D/g, '').includes(digits));
  });
  matches.sort((a, b) => b.orderCount - a.orderCount || String(b.lastOrderAt).localeCompare(String(a.lastOrderAt)));
  res.json({ customers: matches.slice(0, 8) });
}));

router.post('/orders/quote', can('orders.manage'), handle(async (req, res) => {
  try {
    const body = req.body || {};
    const priced = await priceOrder(staffPricingBody(body), { staff: true, requireDeliveryZip: false, storeId: staffOrderStore(req, body) });
    res.json(priced);
  } catch (error) {
    throw userError(error.message, error.statusCode || error.status || 400);
  }
}));

router.post('/orders', can('orders.manage'), handle(async (req, res) => {
  const body = req.body || {};
  const source = ORDER_SOURCES[body.source] ? body.source : '';
  if (!source) throw userError('Say whether the order came by phone or in person.');
  const clean = (value, max = 120) => String(value || '').trim().slice(0, max);
  const customer = {
    firstName: formatName(clean(body.customer?.firstName, 60)),
    lastName: formatName(clean(body.customer?.lastName, 60), { lastName: true }),
    email: clean(body.customer?.email, 160).toLowerCase(),
    phone: clean(body.customer?.phone, 30),
    address: clean(body.customer?.address, 200)
  };
  customer.fullName = `${customer.firstName} ${customer.lastName}`.trim();
  if (!customer.firstName) throw userError("Enter the customer's first name.");
  if (customer.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) throw userError('That email address looks wrong.');
  const payNow = body.payment?.when === 'now';
  if (!payNow && !customer.phone && !customer.email) throw userError('Add a phone number or email so you can send a payment link.');

  const fulfillmentMethod = body.fulfillmentMethod === 'delivery' ? 'delivery' : 'pickup';
  const pickupTime = clean(body.pickupTime, 16);
  const deliveryWindow = clean(body.deliveryWindow, 80);
  if (fulfillmentMethod === 'pickup' && pickupTime && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(pickupTime)) throw userError('Pick a pickup date and time.');
  // Staff can book any time the store is open (past times too); "outside store hours" is an explicit choice.
  let pickupStore = null;
  if (fulfillmentMethod === 'pickup') {
    pickupStore = await stores.forPickup(body.storeId || (req.scope.storeIds.length === 1 ? req.scope.storeIds[0] : ''));
    if (!req.scope.storeIds.includes(pickupStore._id)) throw userError(`${pickupStore.name} isn't one of the stores you're looking at.`, 403);
    if (pickupTime && body.outsideHours !== true) stores.checkPickupTime(pickupStore, pickupTime, { staff: true });
  }
  // Delivery orders belong to the store being looked at (delivery zones come later).
  const orderStore = pickupStore || (await stores.get(hereStoreId(req)));
  if (fulfillmentMethod === 'delivery') {
    if (!customer.address) throw userError('Delivery orders need an address.');
    if (!deliveryWindow) throw userError('Pick a delivery window.');
  }

  let priced;
  try {
    priced = await priceOrder(staffPricingBody(body), { staff: true, paid: payNow, storeId: staffOrderStore(req, body) });
  } catch (error) {
    throw userError(error.message, error.statusCode || error.status || 400);
  }

  const method = clean(body.payment?.method, 40) || 'Cash';
  const takenBy = actorName(req);
  const saved = await orders.create({
    customer,
    fulfillmentMethod,
    pickupTime: fulfillmentMethod === 'pickup' ? pickupTime : undefined,
    storeId: orderStore?._id,
    storeName: orderStore?.name,
    deliveryWindow: fulfillmentMethod === 'delivery' ? deliveryWindow : undefined,
    deliveryZip: priced.deliveryZip || undefined,
    notes: clean(body.notes, 500),
    items: priced.items,
    subtotal: priced.subtotal,
    deliveryFee: priced.deliveryFee,
    discountCode: priced.discountCode || undefined,
    referral: priced.referral || undefined,
    discounts: priced.discounts,
    discountTotal: priced.discountTotal,
    total: priced.total,
    source,
    takenBy,
    paymentStatus: 'unpaid',
    amountPaid: 0,
    communicationConsent: { ...consentChoices(body.communicationPreferences), recordedAt: new Date().toISOString(), recordedBy: takenBy },
    status: 'Pending',
    statusHistory: [{ at: new Date().toISOString(), type: 'created', by: takenBy, status: 'Pending', text: `Order taken ${source === 'phone' ? 'by phone' : 'in person'}` }]
  });
  let order = saved;
  if (payNow && priced.total > 0) order = await payments.markPaid(saved, { method, by: takenBy });
  if (body.discountCode && priced.discountCode) {
    try {
      await require('../lib/discounts').recordUse(priced.discountCode);
    } catch {
      // usage counts are best effort for staff orders
    }
  }
  await automation.fire('order.created', { order });
  res.status(201).json({ order: withLabels(order) });
}));

router.post('/orders/:id/payment-link', can('orders.manage'), orderHere, handle(async (req, res) => {
  const order = await orders.get(req.params.id);
  if (!order) throw userError('Order not found.', 404);
  if (order.paymentStatus === 'paid') throw userError('This order is already paid.');
  const updated = await payments.ensurePaymentLink(order, actorName(req));
  const link = `${auth.siteBase(req)}/pay/${updated.paymentToken}`;
  const due = withLabels(updated).amountDue;
  res.json({
    order: withLabels(updated),
    link,
    message: {
      subject: `Payment for your Steel Barrel Creamery order #${withLabels(updated).reference}`,
      body: `Hi ${order.customer?.firstName || 'there'}, thanks for your Steel Barrel Creamery order (#${withLabels(updated).reference}: ${orderSummary(order)}). The total is ${money(due)}. You can pay securely here: ${link}`
    }
  });
}));

router.post('/orders/:id/check-payment', can('orders.manage'), orderHere, handle(async (req, res) => {
  const order = await orders.get(req.params.id);
  if (!order) throw userError('Order not found.', 404);
  const result = await payments.checkPayment(order);
  res.json({ order: withLabels(result.order), paid: result.paid, note: result.note });
}));

router.post('/orders/:id/mark-paid', can('orders.manage'), orderHere, handle(async (req, res) => {
  const order = await orders.get(req.params.id);
  if (!order) throw userError('Order not found.', 404);
  const method = String(req.body?.method || 'In person').slice(0, 60);
  const updated = await payments.markPaid(order, { method, by: actorName(req) });
  res.json({ order: withLabels(updated) });
}));

router.post('/orders/:id/schedule-link', can('orders.manage'), orderHere, handle(async (req, res) => {
  const order = await orders.get(req.params.id);
  if (!order) throw userError('Order not found.', 404);
  const updated = await payments.ensureScheduleLink(order, actorName(req));
  const link = `${auth.siteBase(req)}/schedule/${updated.scheduleToken}`;
  const kind = order.fulfillmentMethod === 'delivery' ? 'delivery' : 'pickup';
  res.json({
    order: withLabels(updated),
    link,
    message: {
      subject: `Choose a ${kind} time for order #${withLabels(updated).reference}`,
      body: `Hi ${order.customer?.firstName || 'there'}, you can choose or change the ${kind} time for your Steel Barrel Creamery order #${withLabels(updated).reference} here: ${link}`
    }
  });
}));

// ---- Messages to customers ----
router.get('/messages', can('chats.use'), handle(async (req, res) => {
  res.json({
    messages: (await messages.list()).sort(byNewest).map((message) => ({
      ...message,
      status: smsDelivery.deliveryLabel(message) || message.status,
      failed: ['undelivered', 'failed'].includes(message.deliveryStatus)
    }))
  });
}));

// Payment links, scheduling links and order confirmations go out as branded HTML
// alongside the staff-written text. Anything else stays plain text.
async function brandedEmail(kind, orderId, body) {
  if (!orderId || !['payment-link', 'schedule-link', 'confirmation'].includes(kind)) return null;
  const order = await orders.get(String(orderId));
  if (!order) return null;
  if (kind === 'confirmation') return (links) => communications.orderConfirmation(withLabels(order), links);
  const pattern = kind === 'payment-link' ? /https?:\/\/\S+\/pay\/[\w-]+/ : /https?:\/\/\S+\/schedule\/[\w-]+/;
  const link = (body.match(pattern) || [])[0];
  if (!link) return null;
  return (links) => communications.linkEmail(kind, withLabels(order), link, body, links);
}

router.post('/messages', can('chats.use'), handle(async (req, res) => {
  const { to = {}, channel = 'Email', subject = '', body = '', orderId = '', kind = 'message' } = req.body || {};
  if (!['Email', 'Text'].includes(channel)) throw userError('Choose Email or Text.');
  if (!String(body).trim()) throw userError('Write a message.');
  const recipient = { name: String(to.name || '').trim(), email: auth.normalizeEmail(to.email), phone: String(to.phone || '').trim() };
  if (channel === 'Email' && !auth.looksLikeEmail(recipient.email)) throw userError('This customer has no email address.');
  if (channel === 'Text' && !phoneDigits(recipient.phone)) throw userError('This customer has no phone number.');
  const purpose = kind === 'confirmation' ? 'orders' : 'support';
  if (channel === 'Email') {
    const profile = await communicationStore.current().prefs.get(recipient.email);
    if (profile?.emailBlocked || (purpose === 'orders' && profile?.orderEmail === false)) {
      throw userError('This customer has opted out of these emails.');
    }
  }

  let status = 'Ready to send from your app';
  let error = '';
  let providerId = '';
  if (liveSendingOn(channel)) {
    try {
      if (channel === 'Text') providerId = (await communications.sendSms(phoneDigits(recipient.phone), String(body))) || '';
      else await communications.sendEmail(recipient.email, String(subject || 'Steel Barrel Creamery'), String(body), purpose, null, await brandedEmail(kind, orderId, String(body)));
      status = 'Sent';
    } catch (sendError) {
      error = sendError.message;
      status = 'Ready to send from your app';
    }
  }

  const saved = await messages.insert({
    to: recipient,
    channel,
    subject: channel === 'Email' ? String(subject).slice(0, 200) : '',
    body: String(body).slice(0, 2000),
    orderId: String(orderId || ''),
    kind,
    status,
    error,
    providerId,
    sentBy: actorName(req)
  });

  if (orderId) {
    const order = await orders.get(orderId);
    if (order) {
      const what = { 'payment-link': 'Payment link', 'schedule-link': 'Scheduling link' }[kind] || 'Message';
      await orders.updateWithHistory(orderId, {}, { type: 'message', by: actorName(req), text: `${what} ${status === 'Sent' ? 'sent' : 'prepared'} by ${channel.toLowerCase()}` });
    }
  }

  res.status(201).json({ message: saved, composeUrl: status === 'Sent' ? '' : composeUrl(channel, recipient, subject, body, purpose) });
}));

// ---- Customers ----
// Customers are known by email, or by phone number when they never gave an email
// (phone and walk-in orders). A phone-only order whose number matches a customer
// with an email belongs to that customer. Keys: the email, or "phone:4065550101".
const phoneKeyOf = (phone) => String(phone || '').replace(/\D/g, '').slice(-10);
function customerIndex(records, allOrders) {
  const emailByPhone = new Map();
  const note = (email, phone) => {
    const digits = phoneKeyOf(phone);
    if (email && digits.length === 10 && !emailByPhone.has(digits)) emailByPhone.set(digits, email);
  };
  records.forEach((record) => note(auth.normalizeEmail(record.email), record.phone));
  allOrders.forEach((order) => note(auth.normalizeEmail(order.customer?.email), order.customer?.phone));
  const keyFor = (email, phone) => {
    const normalized = auth.normalizeEmail(email);
    if (normalized) return normalized;
    const digits = phoneKeyOf(phone);
    if (digits.length !== 10) return '';
    return emailByPhone.get(digits) || `phone:${digits}`;
  };
  return { keyFor, orderKey: (order) => keyFor(order.customer?.email, order.customer?.phone) };
}

router.get('/customers', can('customers.manage'), handle(async (req, res) => {
  const [records, allOrders, list, credit] = await Promise.all([customers.customers.list(), orders.list(), mailingList.list(), storeCredit.balances()]);
  const index = customerIndex(records, allOrders);
  const byKey = new Map();
  const entry = (key) => {
    if (!key) return null;
    if (!byKey.has(key)) {
      byKey.set(key, { key, email: key.startsWith('phone:') ? '' : key, firstName: '', lastName: '', phone: '', orderCount: 0, totalSpend: 0, lastOrderAt: null, hasAccount: false, active: true, notes: '', subscribed: false, tags: [] });
    }
    return byKey.get(key);
  };
  for (const record of records) {
    const item = entry(index.keyFor(record.email, record.phone));
    if (!item) continue;
    Object.assign(item, customers.publicCustomer(record), { key: item.key, email: item.email });
  }
  for (const order of allOrders) {
    const item = entry(index.orderKey(order));
    if (!item) continue;
    item.firstName = item.firstName || order.customer?.firstName || '';
    item.lastName = item.lastName || order.customer?.lastName || '';
    item.phone = item.phone || order.customer?.phone || '';
    item.orderCount += 1;
    if (order.status !== 'Cancelled') item.totalSpend += Number(order.total || 0) - Number(order.refundedAmount || 0);
    if (!item.lastOrderAt || String(order.createdAt) > String(item.lastOrderAt)) item.lastOrderAt = order.createdAt;
  }
  for (const subscriber of list) {
    const item = byKey.get(index.keyFor(subscriber.email, subscriber.phone));
    if (item && subscriber.status !== 'Unsubscribed') item.subscribed = true;
  }
  for (const [key, amountCents] of credit) {
    const item = byKey.get(key);
    if (item) item.storeCredit = amountCents / 100;
  }
  const result = [...byKey.values()].map((item) => ({ ...item, totalSpend: Number(item.totalSpend.toFixed(2)), storeCredit: item.storeCredit || 0 }));
  result.sort((a, b) => String(b.lastOrderAt || b.createdAt || '').localeCompare(String(a.lastOrderAt || a.createdAt || '')));
  res.json({ customers: result });
}));

const last10 = (phone) => String(phone || '').replace(/\D/g, '').slice(-10);

const AUTOMATIC_STATUS = { sent: 'Sent', accepted: 'Sent', queued: 'Waiting to send', sending: 'Sending', 'dry-run': 'Not sent (sending is off)', suppressed: 'Not sent', failed: 'Failed' };
const AUTOMATIC_KIND = { email: 'Order confirmation', sms: 'Order confirmation', 'sms-reminder': 'Pickup/delivery reminder', 'sms-welcome': 'Text signup welcome', access: 'Preferences link', marketing: 'Marketing email', 'sms-marketing': 'Marketing text' };

// Everything sent to a customer (by email/phone) or about an order: messages staff
// sent from the back office, and automatic emails and texts.
async function messageHistory({ email = '', phoneKey = '', orderId = '', sent = null }) {
  const commStore = require('../lib/communicationStore').current();
  const history = [];
  for (const message of sent || (await messages.list())) {
    const toEmail = auth.normalizeEmail(message.to?.email);
    const toPhone = last10(message.to?.phone);
    const forOrder = orderId && message.orderId === orderId;
    const forPerson = !orderId && ((email && toEmail === email) || (phoneKey && toPhone === phoneKey && message.channel === 'Text'));
    if (!forOrder && !forPerson) continue;
    history.push({
      id: message._id,
      source: 'office',
      at: message.createdAt,
      channel: message.channel,
      kind: message.kind,
      label: { 'payment-link': 'Payment link', 'schedule-link': 'Scheduling link', 'reset-link': 'Account link', 'subscription-link': 'Subscription link', confirmation: 'Order confirmation' }[message.kind] || 'Message',
      to: message.channel === 'Text' ? message.to?.phone : message.to?.email,
      subject: message.subject,
      body: message.body,
      status: smsDelivery.deliveryLabel(message) || message.status,
      failed: ['undelivered', 'failed'].includes(message.deliveryStatus),
      by: message.sentBy,
      orderId: message.orderId || '',
      resendable: true
    });
  }
  const automatic = orderId
    ? await commStore.messages.list({ orderId }, 200).catch(() => [])
    : [
        ...(email ? await commStore.messages.list({ email }, 200).catch(() => []) : []),
        ...(phoneKey ? await commStore.messages.list({ phone: `+1${phoneKey}` }, 200).catch(() => []) : [])
      ];
  const seen = new Set();
  for (const message of automatic) {
    const id = String(message._id || message.key);
    if (seen.has(id)) continue;
    seen.add(id);
    const isText = String(message.kind || '').startsWith('sms');
    history.push({
      id,
      source: 'automatic',
      at: message.sentAt || message.createdAt,
      channel: isText ? 'Text' : 'Email',
      kind: message.kind,
      label: AUTOMATIC_KIND[message.kind] || 'Automatic message',
      to: isText ? message.phone : message.email,
      subject: message.subject || '',
      body: message.body || message.text || '',
      status: smsDelivery.deliveryLabel(message) || (AUTOMATIC_STATUS[message.status] || message.status) + (message.status === 'suppressed' && message.reason ? ` (${String(message.reason).replace(/-/g, ' ')})` : ''),
      failed: ['undelivered', 'failed', 'bounce', 'dropped'].includes(message.deliveryStatus),
      by: 'Automatic',
      orderId: message.orderId || '',
      resendable: ['email', 'sms', 'sms-reminder'].includes(message.kind) && Boolean(message.orderId)
    });
  }
  history.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  return history;
}

// The order confirmation, written out for an email or a text.
function confirmationDraft(order, channel) {
  const ref = orders.reference(order);
  const total = `Total $${Number(order.total || 0).toFixed(2)}`;
  const due = payments.amountDueCents(order) / 100;
  if (channel === 'Text') {
    const when = order.fulfillmentMethod === 'delivery'
      ? `Delivery: ${order.deliveryWindow || 'time to be arranged'}${order.customer?.address ? ` to ${order.customer.address}` : ''}`
      : `Pickup: ${order.pickupTime ? new Date(order.pickupTime).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Denver' }) : 'time to be arranged'}`;
    return { subject: '', body: `Steel Barrel Creamery: Order #${ref} is confirmed. ${total}. ${when}.${due > 0 ? ` $${due.toFixed(2)} still due.` : ''} Reply STOP to opt out.` };
  }
  // Pints and quarts read as "Honeycomb Quart"; everything else keeps its name, e.g. "Ice Cream Sandwiches (Vanilla), Pack of 6".
  const lines = (order.items || []).map((item) =>
    /^prepacked$/i.test(item.name || '') && item.flavor
      ? `${item.quantity} × ${[item.flavor, item.size].filter(Boolean).join(' ')}`
      : `${item.quantity} × ${item.name}${item.flavor ? ` (${item.flavor})` : ''}${item.size ? `, ${item.size}` : ''}`
  );
  return {
    subject: `Your Steel Barrel Creamery order #${ref} is confirmed`,
    body: [`Hi ${order.customer?.firstName || 'there'},`, '', `Thanks for your order! Order #${ref} is confirmed.`, '', ...lines, '',
      total + (due > 0 ? ` ($${due.toFixed(2)} still due)` : ' (paid)'), '', communications.orderEmailDetailsText(order), '',
      'Questions? Reply to this email or call (406) 218-6410.', 'Steel Barrel Creamery'].join('\n')
  };
}

const customerTo = (order) => ({ name: order.customer?.fullName || [order.customer?.firstName, order.customer?.lastName].filter(Boolean).join(' '), email: order.customer?.email || '', phone: order.customer?.phone || '' });

router.get('/orders/:id/messages', can('orders.view'), orderHere, handle(async (req, res) => {
  const order = await orders.get(req.params.id);
  if (!order) throw userError('Order not found.', 404);
  res.json({ messages: await messageHistory({ orderId: String(order._id) }), sendingOn: communications.enabled() });
}));

// Resend the order confirmation. With email/text sending on, it goes out now;
// otherwise you get it written out to send from your own Mail or Messages app.
router.post('/orders/:id/confirmation', can('orders.manage'), orderHere, handle(async (req, res) => {
  const order = await orders.get(req.params.id);
  if (!order) throw userError('Order not found.', 404);
  const channel = req.body?.channel === 'Text' ? 'Text' : 'Email';
  const to = customerTo(order);
  if (channel === 'Email' && !auth.looksLikeEmail(to.email)) throw userError('This order has no email address.');
  if (channel === 'Text' && !last10(to.phone)) throw userError('This order has no phone number.');
  if (communications.enabled()) {
    const queued = await queueResend({ kind: channel === 'Text' ? 'sms' : 'email', orderId: String(order._id), email: to.email, phone: to.phone });
    return res.json({ sent: true, status: queued.status });
  }
  res.json({ sent: false, draft: { to, channel, kind: 'confirmation', orderId: String(order._id), ...confirmationDraft(order, channel) } });
}));

async function queueResend({ kind, orderId, email, phone }) {
  const commStore = require('../lib/communicationStore').current();
  const { emailAddress, phoneNumber } = require('../lib/communicationSecurity');
  const isText = kind.startsWith('sms');
  const message = await communications.queue({
    key: `resend:${orderId}:${kind}:${Date.now()}`,
    orderId,
    email: emailAddress(email),
    phone: isText ? phoneNumber(phone) : undefined,
    kind,
    category: 'transactional'
  });
  await communications.tick();
  const latest = (await commStore.messages.list({ orderId }, 50)).find((entry) => entry.key === message.key) || message;
  return { status: AUTOMATIC_STATUS[latest.status] || latest.status };
}

// Resend something from a customer's or order's history.
router.post('/messages/resend', can('chats.use'), handle(async (req, res) => {
  const { source, id } = req.body || {};
  if (source === 'office') {
    const original = await messages.get(String(id || ''));
    if (!original) throw userError('Message not found.', 404);
    return res.json({ sent: false, draft: { to: original.to, channel: original.channel, kind: original.kind || 'message', orderId: original.orderId || '', subject: original.subject, body: original.body } });
  }
  if (source !== 'automatic') throw userError('Unknown message.');
  const commStore = require('../lib/communicationStore').current();
  const all = await commStore.messages.list({}, 2000).catch(() => []);
  const original = all.find((entry) => String(entry._id || entry.key) === String(id));
  if (!original || !original.orderId) throw userError('That message can no longer be resent.', 404);
  const order = await orders.get(original.orderId);
  if (!order) throw userError('Its order no longer exists.', 404);
  const channel = String(original.kind).startsWith('sms') ? 'Text' : 'Email';
  if (communications.enabled()) {
    const queued = await queueResend({ kind: original.kind, orderId: original.orderId, email: original.email, phone: original.phone });
    return res.json({ sent: true, status: queued.status });
  }
  const draft = original.body ? { subject: original.subject || '', body: original.body } : confirmationDraft(order, channel);
  res.json({ sent: false, draft: { to: customerTo(order), channel, kind: 'confirmation', orderId: original.orderId, ...draft } });
}));

// One customer: account, orders, communication preferences and everything sent to them.
router.get('/customers/:email/detail', can('customers.manage'), handle(async (req, res) => {
  const raw = String(req.params.email || '').trim();
  const phoneOnly = raw.toLowerCase().startsWith('phone:');
  const key = phoneOnly ? `phone:${phoneKeyOf(raw.slice(6))}` : auth.normalizeEmail(raw);
  if (!key || key === 'phone:') throw userError('Customer not found.', 404);
  const commStore = require('../lib/communicationStore').current();
  const [records, allOrders, list, sent] = await Promise.all([
    customers.customers.list(),
    orders.list(),
    mailingList.list(),
    messages.list()
  ]);
  const index = customerIndex(records, allOrders);
  const record = records.find((entry) => index.keyFor(entry.email, entry.phone) === key) || null;
  const email = phoneOnly ? '' : key;
  const theirOrders = allOrders
    .filter((order) => index.orderKey(order) === key)
    .sort(byNewest)
    .map(withLabels);
  if (!record && !theirOrders.length && phoneOnly) throw userError('Customer not found.', 404);
  const latest = theirOrders[0];
  const phone = record?.phone || latest?.customer?.phone || (phoneOnly ? key.slice(6) : '');
  const phoneKey = last10(phone);

  // Saved choices from the preferences page win; otherwise the boxes ticked at their latest checkout.
  const saved = email ? await commStore.prefs.get(email).catch(() => null) : null;
  const fromCheckout = latest?.communicationConsent || null;
  const source = saved ? 'Preferences page' : fromCheckout ? `Checkout, order #${latest.reference}` : '';
  const choice = (key, fallback = false) => Boolean(saved ? saved[key] : fromCheckout ? fromCheckout[key] : fallback);
  const subscriber = list.find((entry) => (email && entry.email === email) || (phoneKey && last10(entry.phone) === phoneKey));
  const suppressed = phoneKey ? await commStore.suppressions.get(`+1${phoneKey}`).catch(() => null) : null;

  const history = await messageHistory({ email, phoneKey, sent });

  const creditEntries = await storeCredit.entriesFor(key);
  const addressLinks = await customerAddresses.syncFromOrders(key, theirOrders);
  res.json({
    key,
    email,
    phone,
    addresses: await customerAddresses.listFor(key),
    storeCredit: {
      balance: creditEntries.reduce((sum, entry) => sum + Number(entry.amountCents || 0), 0) / 100,
      entries: creditEntries.slice(0, 50).map((entry) => ({ at: entry.at, amount: entry.amountCents / 100, reason: entry.reason, by: entry.by, orderId: entry.orderId, reference: entry.reference }))
    },
    account: record?.passwordHash
      ? { active: record.active !== false, createdAt: record.createdAt, lastLoginAt: record.lastLoginAt || null }
      : null,
    preferences: {
      source,
      orderEmail: choice('orderEmail', true),
      orderSms: choice('orderSms'),
      marketingEmail: choice('marketingEmail'),
      marketingSms: choice('marketingSms'),
      textsBlocked: Boolean(suppressed?.blocked),
      mailingList: subscriber
        ? { status: subscriber.status, email: Boolean(subscriber.emailOptIn), text: Boolean(subscriber.smsOptIn), source: subscriber.source }
        : null,
      changes: (saved?.history || []).slice(-10).reverse().map((entry) => ({ at: entry.at, source: entry.source, changes: entry.changes }))
    },
    orders: theirOrders.map((order) => ({
      _id: order._id,
      reference: order.reference,
      createdAt: order.createdAt,
      status: order.status || 'Pending',
      statusLabel: order.statusLabel,
      total: order.total,
      amountDue: order.amountDue,
      refundedAmount: order.refundedAmount,
      fulfillmentMethod: order.fulfillmentMethod,
      pickupTime: order.pickupTime || '',
      deliveryWindow: order.deliveryWindow || '',
      deliveredTo: order.fulfillmentMethod === 'delivery' ? [order.customer?.address, order.deliveryZip].filter(Boolean).join(' ') : '',
      addressId: addressLinks.get(String(order._id)) || null,
      items: (order.items || []).map((item) => ({ name: item.name, flavor: item.flavor, size: item.size, quantity: item.quantity }))
    })),
    history
  });
}));

// ---- A customer's addresses (lib/customerAddresses.js) ----
const customerAddresses = require('../lib/customerAddresses');

// The customer key from the URL: their email, or "phone:<digits>".
function customerKeyOf(param) {
  const raw = String(param || '').trim();
  const key = raw.toLowerCase().startsWith('phone:') ? `phone:${phoneKeyOf(raw.slice(6))}` : auth.normalizeEmail(raw);
  if (!key || key === 'phone:') throw userError('Customer not found.', 404);
  return key;
}
const addressReply = async (res, key, status = 200) => res.status(status).json({ addresses: await customerAddresses.listFor(key) });

router.post('/customers/:email/addresses', can('customers.manage'), handle(async (req, res) => {
  const key = customerKeyOf(req.params.email);
  await customerAddresses.add(key, req.body || {}, { by: actorName(req), primary: Boolean(req.body?.current) });
  await addressReply(res, key, 201);
}));

router.patch('/customers/:email/addresses/:id', can('customers.manage'), handle(async (req, res) => {
  const key = customerKeyOf(req.params.email);
  await customerAddresses.edit(key, req.params.id, req.body || {}, { by: actorName(req) });
  await addressReply(res, key);
}));

router.post('/customers/:email/addresses/:id/current', can('customers.manage'), handle(async (req, res) => {
  const key = customerKeyOf(req.params.email);
  await customerAddresses.makeCurrent(key, req.params.id, { by: actorName(req) });
  await addressReply(res, key);
}));

router.post('/customers/:email/addresses/:id/moved-out', can('customers.manage'), handle(async (req, res) => {
  const key = customerKeyOf(req.params.email);
  await customerAddresses.moveOut(key, req.params.id, { by: actorName(req) });
  await addressReply(res, key);
}));

router.delete('/customers/:email/addresses/:id', can('customers.manage'), handle(async (req, res) => {
  const key = customerKeyOf(req.params.email);
  await customerAddresses.remove(key, req.params.id);
  await addressReply(res, key);
}));

// Adding a customer by hand (someone who called, or a regular without an account yet).
router.post('/customers', can('customers.manage'), handle(async (req, res) => {
  const body = req.body || {};
  const email = auth.normalizeEmail(body.email);
  if (!String(body.firstName || '').trim()) throw userError("Enter the customer's first name.");
  if (!email) {
    // No email: keep them by phone number.
    const digits = phoneKeyOf(body.phone);
    if (digits.length !== 10) throw userError('Enter an email address or a 10-digit phone number.');
    const [records, allOrders] = await Promise.all([customers.customers.list(), orders.list()]);
    const index = customerIndex(records, allOrders);
    if (records.some((record) => index.keyFor(record.email, record.phone) === index.keyFor('', digits)) || allOrders.some((order) => index.orderKey(order) === index.keyFor('', digits))) {
      throw userError('There is already a customer with that phone number. Search for them in the list.');
    }
    const customer = await customers.upsertByPhone(body.phone, { firstName: body.firstName, lastName: body.lastName, phone: body.phone, notes: body.notes });
    return res.status(201).json({ customer: { ...customer, key: `phone:${digits}` } });
  }
  if (!auth.looksLikeEmail(email)) throw userError('Enter a valid email address.');
  const known = (await customers.findByEmail(email)) || (await orders.list()).some((order) => auth.normalizeEmail(order.customer?.email) === email);
  if (known) throw userError('There is already a customer with that email. Search for them in the list.');
  const customer = await customers.upsertByEmail(email, { firstName: body.firstName, lastName: body.lastName, phone: body.phone, notes: body.notes });
  res.status(201).json({ customer: { ...customer, key: email } });
}));

router.patch('/customers/:email', can('customers.manage'), handle(async (req, res) => {
  const raw = String(req.params.email || '').trim();
  if (raw.toLowerCase().startsWith('phone:')) {
    const digits = phoneKeyOf(raw.slice(6));
    const body = req.body || {};
    // Keep the name from their order if staff only add notes.
    const fromOrder = (await orders.list()).find((order) => !order.customer?.email && phoneKeyOf(order.customer?.phone) === digits);
    const customer = await customers.upsertByPhone(digits, {
      firstName: body.firstName ?? fromOrder?.customer?.firstName,
      lastName: body.lastName ?? fromOrder?.customer?.lastName,
      phone: body.phone ?? fromOrder?.customer?.phone ?? digits,
      notes: body.notes,
      tags: body.tags,
      email: body.email
    });
    return res.json({ customer: { ...customer, key: customer.email || `phone:${digits}` } });
  }
  const customer = await customers.upsertByEmail(raw, req.body || {});
  res.json({ customer: { ...customer, key: customer.email } });
}));

// Give or take away store credit by hand (a goodwill credit, a correction).
router.post('/customers/:email/store-credit', can('customers.manage'), handle(async (req, res) => {
  const raw = String(req.params.email || '').trim();
  const key = raw.toLowerCase().startsWith('phone:') ? `phone:${phoneKeyOf(raw.slice(6))}` : auth.normalizeEmail(raw);
  if (!key || key === 'phone:') throw userError('Customer not found.', 404);
  const reason = String(req.body?.reason || '').trim();
  if (!reason) throw userError('Add a reason, like "Sorry about the melted pint".');
  const credit = await storeCredit.add(key, { amountCents: toCents(req.body?.amount), reason, by: actorName(req) });
  // Tells the customer about credit they were given (not corrections down).
  await require('../lib/messageTemplates').onStoreCredit(credit);
  res.json({ balance: (await storeCredit.balanceCents(key)) / 100 });
}));

router.post('/customers/:email/reset-link', can('customers.manage'), handle(async (req, res) => {
  // Customers who have only ordered get a record first, so the link can create their login.
  let record = await customers.findByEmail(req.params.email);
  if (!record) {
    const fromOrder = (await orders.list()).find((order) => auth.normalizeEmail(order.customer?.email) === auth.normalizeEmail(req.params.email));
    if (!fromOrder) throw userError('Customer not found.', 404);
    await customers.upsertByEmail(req.params.email, { firstName: fromOrder.customer.firstName, lastName: fromOrder.customer.lastName, phone: fromOrder.customer.phone });
    record = await customers.findByEmail(req.params.email);
  }
  if (record.active === false) throw userError('This account is deactivated. Activate it first.');
  const invite = !record.passwordHash;
  const { customer, token } = await customers.newResetLink(record._id);
  const link = `${auth.siteBase(req)}/reset-password?token=${token}`;
  res.json({
    customer,
    link,
    invite,
    message: invite
      ? {
          subject: 'Set up your Steel Barrel Creamery account',
          body: `Hi ${customer.firstName || 'there'}, we've set up a Steel Barrel Creamery account for you so you can order online and see your orders. Choose a password here (the link works once, for 48 hours): ${link}`
        }
      : {
          subject: 'Reset your Steel Barrel Creamery password',
          body: `Hi ${customer.firstName || 'there'}, here's a link to set a new password for your Steel Barrel Creamery account. It works once, for 48 hours: ${link}`
        }
  });
}));

// ---- Mailing list ----
function subscriberFrom(data, source) {
  return {
    name: formatFullName(data.name),
    email: auth.normalizeEmail(data.email),
    phone: String(data.phone || '').trim(),
    emailOptIn: data.emailOptIn !== false && Boolean(data.email),
    smsOptIn: Boolean(data.smsOptIn) && Boolean(data.phone),
    source: String(data.source || source || 'Added by staff').slice(0, 80),
    status: 'Subscribed'
  };
}

// Adds people who ticked a marketing box at checkout, once each (someone who
// later unsubscribed is never added back).
async function syncFromOrders() {
  const [list, allOrders] = await Promise.all([mailingList.list(), orders.list()]);
  const known = new Set(list.map((entry) => entry.email).filter(Boolean));
  let added = 0;
  for (const order of allOrders) {
    const consent = order.communicationConsent || {};
    const email = auth.normalizeEmail(order.customer?.email);
    if (!(consent.marketingEmail || consent.marketingSms) || !email || known.has(email)) continue;
    known.add(email);
    const profile = await communicationStore.current().prefs.get(email);
    const optedOut = profile?.emailBlocked || profile?.marketingBlocked ||
      (!profile?.marketingEmail && profile?.history?.some(entry => entry.changes?.marketingEmail === false &&
        /^(unsubscribe:|verified-account|sendgrid:)/.test(entry.source)));
    if (optedOut && !consent.marketingSms) continue;
    await mailingList.insert({
      name: order.customer?.fullName || [order.customer?.firstName, order.customer?.lastName].filter(Boolean).join(' '),
      email,
      phone: order.customer?.phone || '',
      emailOptIn: Boolean(consent.marketingEmail) && !optedOut,
      smsOptIn: Boolean(consent.marketingSms),
      source: `Order #${orders.reference(order)}`,
      status: 'Subscribed'
    });
    added += 1;
  }
  return added;
}

router.get('/mailing-list', can('customers.manage'), handle(async (req, res) => {
  await syncFromOrders();
  res.json({ subscribers: (await mailingList.list()).sort(byNewest) });
}));

router.post('/mailing-list', can('customers.manage'), handle(async (req, res) => {
  const entry = subscriberFrom(req.body || {}, 'Added by staff');
  if (!entry.email && !entry.phone) throw userError('Enter an email or phone number.');
  if (entry.email && !auth.looksLikeEmail(entry.email)) throw userError('Enter a valid email address.');
  if (entry.email && (await mailingList.findOne({ email: entry.email }))) throw userError('That email is already on the list.');
  res.status(201).json({ subscriber: await mailingList.insert(entry) });
}));

// Paste rows like "Jane Smith, jane@example.com, 406-555-0100" (one per line).
router.post('/mailing-list/import', can('customers.manage'), handle(async (req, res) => {
  const text = String(req.body?.text || '');
  const source = String(req.body?.source || 'Signup sheet').slice(0, 80);
  const smsOptIn = Boolean(req.body?.smsOptIn);
  const existing = new Set((await mailingList.list()).map((entry) => entry.email).filter(Boolean));
  let added = 0;
  let skipped = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split(/[,\t]/).map((part) => part.trim());
    const email = auth.normalizeEmail(parts.find((part) => auth.looksLikeEmail(part)));
    const phone = parts.find((part) => /\d{3}.*\d{4}/.test(part) && !part.includes('@')) || '';
    const name = parts.find((part) => part && !part.includes('@') && !/\d{3}.*\d{4}/.test(part)) || '';
    if ((!email && !phone) || (email && existing.has(email)) || /^name$/i.test(name)) {
      skipped += 1;
      continue;
    }
    await mailingList.insert(subscriberFrom({ name, email, phone, smsOptIn, source }, source));
    if (email) existing.add(email);
    added += 1;
  }
  res.json({ added, skipped });
}));

router.patch('/mailing-list/:id', can('customers.manage'), handle(async (req, res) => {
  const current = await mailingList.get(req.params.id);
  if (!current) throw userError('Not found.', 404);
  const patch = {};
  ['name', 'phone'].forEach((key) => {
    if (req.body[key] !== undefined) patch[key] = String(req.body[key]).trim();
  });
  if (patch.name !== undefined) patch.name = formatFullName(patch.name);
  ['emailOptIn', 'smsOptIn'].forEach((key) => {
    if (req.body[key] !== undefined) patch[key] = Boolean(req.body[key]);
  });
  if (req.body.status !== undefined) {
    if (!['Subscribed', 'Unsubscribed'].includes(req.body.status)) throw userError('Choose Subscribed or Unsubscribed.');
    patch.status = req.body.status;
    patch.unsubscribedAt = req.body.status === 'Unsubscribed' ? new Date().toISOString() : null;
  }
  res.json({ subscriber: await mailingList.update(req.params.id, patch) });
}));

router.delete('/mailing-list/:id', can('customers.manage'), handle(async (req, res) => {
  await mailingList.remove(req.params.id);
  res.json({ ok: true });
}));

// ---- Online chats (order-support widget) ----
router.get('/chats', can('chats.use'), handle(async (req, res) => {
  const list = (await chats.list()).filter((chat) => inScope(req, chat)).map((chat) => ({ ...chat, storeId: places.storeOfRecord(chat, req.scope.defaultStoreId) }));
  list.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  res.json({ chats: list });
}));

router.patch('/chats/:id', can('chats.use'), handle(async (req, res) => {
  const patch = {};
  if (req.body.status !== undefined) {
    if (!['Open', 'Resolved'].includes(req.body.status)) throw userError('Choose Open or Resolved.');
    patch.status = req.body.status;
  }
  if (req.body.adminNotes !== undefined) patch.adminNotes = String(req.body.adminNotes).slice(0, 2000);
  const current = await chats.get(req.params.id);
  if (!current || !inScope(req, current)) throw userError('Chat not found.', 404);
  // Hand the chat to another store (one this person can see).
  if (req.body.storeId !== undefined) {
    const { nodes } = await places.load();
    const target = String(req.body.storeId);
    if (!nodes.has(places.storeKey(target)) || !access.visibleKeys(req.staffUser, nodes).has(places.storeKey(target))) throw userError("You can't move chats to that store.", 403);
    patch.storeId = target;
  }
  const chat = await chats.update(req.params.id, patch);
  if (!chat) throw userError('Chat not found.', 404);
  res.json({ chat });
}));

// ---- Tasks ----
const withTaskStatus = (task) => ({ ...task, status: automation.normalizeTaskStatus(task.status) });
const TASK_ORDER = { Open: 0, 'In Progress': 1, Complete: 2 };

// Tasks belong to a place (`place`: a store, a group or the company). Older tasks,
// and tasks about an order, belong to the order's store or the first store.
// You see tasks for the place you're looking at and everything inside it, and
// any task given to you.
async function taskPlace(task) {
  if (task.place) return task.place;
  if (task.storeId) return places.storeKey(task.storeId);
  if (task.orderId) {
    const order = await orders.get(task.orderId);
    if (order) return places.storeKey(places.storeOfRecord(order, await places.defaultStoreId()));
  }
  return places.storeKey(await places.defaultStoreId());
}
async function tasksHere(req, list) {
  const { nodes } = await places.load();
  const mine = new Set([req.admin.id]);
  const out = [];
  for (const task of list) {
    const place = await taskPlace(task);
    if (mine.has(task.assigneeId) || places.coversIn(nodes, req.scope.place, place) || (!nodes.has(place) && req.scope.all)) out.push({ ...task, place, placeName: nodes.get(place)?.name || '' });
  }
  return out;
}

router.get('/tasks', can('tasks.use'), handle(async (req, res) => {
  const list = (await tasksHere(req, await tasks.list())).map(withTaskStatus);
  list.sort((a, b) => TASK_ORDER[a.status] - TASK_ORDER[b.status] || String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999')) || byNewest(a, b));
  res.json({ tasks: list, statuses: automation.TASK_STATUSES });
}));

async function taskFields(body) {
  const patch = {};
  if (body.title !== undefined) patch.title = String(body.title).trim().slice(0, 200);
  if (body.notes !== undefined) patch.notes = String(body.notes).slice(0, 2000);
  if (body.dueDate !== undefined) patch.dueDate = /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate) ? body.dueDate : '';
  if (body.assigneeId !== undefined) {
    // A person's id, "group:<id>" for a group, or "" for anyone.
    const assignee = await automation.resolveAssignee(body.assigneeId);
    if (!assignee) throw userError('That team member or group was not found.');
    Object.assign(patch, assignee);
  }
  if (body.orderId !== undefined) patch.orderId = String(body.orderId || '');
  if (body.orderRef !== undefined) patch.orderRef = String(body.orderRef || '').slice(0, 12);
  if (body.customerEmail !== undefined) patch.customerEmail = String(body.customerEmail || '').toLowerCase().slice(0, 160);
  if (body.status !== undefined) {
    const status = body.status === 'Done' ? 'Complete' : body.status;
    if (!automation.TASK_STATUSES.includes(status)) throw userError('Choose Open, In Progress or Complete.');
    patch.status = status;
  }
  return patch;
}

async function tellAssignee(req, task, previous = {}) {
  if (task.assigneeId && task.assigneeId !== previous.assigneeId && task.assigneeId !== req.admin.id) {
    await automation.notify([task.assigneeId], {
      type: 'task',
      title: `${actorName(req)} assigned you a task`,
      body: task.title,
      link: { tab: 'Tasks', taskId: task._id },
      fromId: req.admin.id,
      fromName: actorName(req)
    });
  }
  // A task handed to a group (and nobody in particular) goes to everyone in it.
  if (task.groupId && !task.assigneeId && task.groupId !== previous.groupId) {
    const group = await automation.getGroup(task.groupId);
    if (group) {
      await automation.notify(group.memberIds, {
        type: 'task',
        title: `New task for ${group.name}`,
        body: `${task.title} (anyone in ${group.name} can take it)`,
        link: { tab: 'Tasks', taskId: task._id },
        fromId: req.admin.id,
        fromName: actorName(req)
      });
    }
  }
}

router.post('/tasks', can('tasks.use'), handle(async (req, res) => {
  const fields = await taskFields(req.body || {});
  if (!fields.title) throw userError('Give the task a title.');
  // A task about an order belongs to its store; otherwise to the place being looked at.
  let place = req.scope.place;
  if (fields.orderId) {
    const order = await orders.get(fields.orderId);
    if (order) {
      if (!inScope(req, order)) throw userError("That order isn't in the store you're looking at.", 403);
      place = places.storeKey(places.storeOfRecord(order, req.scope.defaultStoreId));
    }
  }
  const task = await tasks.insert({ status: 'Open', ...fields, place, createdBy: actorName(req), createdById: req.admin.id });
  await tellAssignee(req, task);
  res.status(201).json({ task: withTaskStatus(task) });
}));

async function taskHere(req, id) {
  const current = await tasks.get(id);
  if (!current || !(await tasksHere(req, [current])).length) throw userError('Task not found.', 404);
  return current;
}

router.patch('/tasks/:id', can('tasks.use'), handle(async (req, res) => {
  const current = await taskHere(req, req.params.id);
  const fields = await taskFields(req.body || {});
  if (fields.status === 'Complete' && automation.normalizeTaskStatus(current.status) !== 'Complete') {
    fields.completedBy = actorName(req);
    fields.completedAt = new Date().toISOString();
  }
  if (fields.status === 'In Progress' && !current.startedAt) fields.startedAt = new Date().toISOString();
  const task = await tasks.update(req.params.id, fields);
  await tellAssignee(req, task, current);
  // Let whoever made the task know when someone else finishes it.
  if (fields.completedBy && current.createdById && current.createdById !== req.admin.id) {
    await automation.notify([current.createdById], {
      type: 'task',
      title: `${actorName(req)} completed a task`,
      body: task.title,
      link: { tab: 'Tasks', taskId: task._id },
      fromId: req.admin.id,
      fromName: actorName(req)
    });
  }
  res.json({ task: withTaskStatus(task) });
}));

router.delete('/tasks/:id', can('tasks.use'), handle(async (req, res) => {
  await taskHere(req, req.params.id);
  await tasks.remove(req.params.id);
  res.json({ ok: true });
}));

// ---- Products and ingredients ----
const { orderedCounts } = require('../lib/orderedCounts');
const catalog = require('../lib/catalog');
const catalogItems = store.collection('catalog_items');

const suppliers = store.collection('suppliers');
const { now: clockNow } = require('../lib/launch');

function todayInMissoula() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(clockNow());
}

// When something runs out, the "item runs out" triggers decide what happens
// (by default: one "Order more" task, notifying managers). Returns the task, or null.
const stock = require('../lib/inventory');
const storeStock = require('../lib/storeStock');

// The store whose stock the stock screens show and change: the one picked with
// "Counting at" (X-Stock-Store) if it's in the place being looked at, else the
// only store there, else the home store (if it's there), else the first.
async function stockStore(req) {
  const ids = req.scope.storeIds;
  const wanted = String(req.get?.('x-stock-store') || req.query?.store || '');
  if (wanted && ids.includes(wanted)) return wanted;
  if (ids.length === 1) return ids[0];
  const home = await storeStock.homeStoreId();
  return ids.includes(home) ? home : ids[0] || home;
}

// For the "Counting at" picker: the store in use and the ones to choose from.
async function stockStoreInfo(req, storeId) {
  const names = await storeNamesById();
  return { stockStore: { id: storeId, name: names[storeId] || '' }, stockStores: req.scope.storeIds.map((id) => ({ id, name: names[id] || '' })).sort((a, b) => a.name.localeCompare(b.name)) };
}

// After a save or count: records what changed on hand, and asks for more of
// anything now at or under its Low at level (or out). Returns the first task made.
async function stockChanged(before, after, by, reason = 'saved', storeId = '') {
  let task = null;
  const lines = after.type === 'sellable' && (after.sizes || []).length ? after.sizes : null;
  if (lines) {
    for (const line of lines) {
      const old = (before?.sizes || []).find((entry) => entry.id === line.id);
      if (old && old.onHand === line.onHand && old.reorderAt === line.reorderAt && old.fillTo === line.fillTo) continue;
      task = (await stock.counted(after, line, old ? old.onHand : null, by, reason, storeId)) || task;
    }
    return task;
  }
  if (before && before.onHand === after.onHand && before.reorderAt === after.reorderAt && before.fillTo === after.fillTo) return null;
  return stock.counted(after, null, before ? before.onHand : null, by, reason, storeId);
}

function catalogFail(error) {
  if (error instanceof catalog.CatalogError) throw userError(error.message);
  throw error;
}

// Production: what open orders need, what's on hand, what's left to make and by when.
const production = require('../lib/production');
const flavorLinks = require('../lib/flavorLinks');

// Links a website flavor (as orders name it) to a recipe, from Production.
router.put('/production/link', can('production.link'), handle(async (req, res) => {
  const flavor = String(req.body?.flavor || '').trim().slice(0, 80);
  const recipeId = String(req.body?.recipeId || '');
  if (!flavor) throw userError('Which flavor?');
  const items = await catalogItems.list();
  const recipe = items.find((item) => item._id === recipeId && item.type === 'product');
  if (!recipe) throw userError('Choose a recipe.');
  if (flavorLinks.plain(recipe.name) === flavorLinks.plain(flavor)) return res.json({ ok: true });
  const siteFlavors = flavorLinks.cleanSiteFlavors([...(recipe.siteFlavors || []), flavor]);
  const clash = flavorLinks.linkClash(siteFlavors, items, recipe._id);
  if (clash) throw userError(`"${clash.name}" is already linked to ${clash.other.name}.`);
  await catalogItems.update(recipe._id, { siteFlavors, updatedBy: actorName(req) });
  res.json({ ok: true });
}));
// One store's kitchen: its orders, its stock.
router.get('/production', can('production.use'), handle(async (req, res) => {
  const storeId = await stockStore(req);
  const here = await storeStock.at(storeId);
  const { defaultStoreId } = await places.load();
  const [everyOrder, stockByKey, items, settings] = await Promise.all([orders.list(), production.stockMap(storeId), here.list(), production.getSettings()]);
  const allOrders = everyOrder.filter((order) => places.storeOfRecord(order, defaultStoreId) === storeId);
  res.json({ ...production.buildPlan(flavorLinks.linkOrders(allOrders, items), stockByKey, items, settings, production.stockLinesOf(items)), ...(await stockStoreInfo(req, storeId)) });
}));

router.put('/production/settings', can('production.use'), handle(async (req, res) => {
  await production.setIncludeUnpaid(req.body?.includeUnpaid);
  res.json({ ok: true });
}));

router.put('/production/orders/:id', can('production.use'), handle(async (req, res) => {
  const included = typeof req.body?.included === 'boolean' ? req.body.included : null;
  const order = await orders.get(req.params.id);
  if (order && !inScope(req, order)) throw userError("That order isn't in the store you're looking at.", 404);
  await production.pickOrder(req.params.id, included);
  res.json({ ok: true });
}));

router.put('/production/stock', can('production.use'), handle(async (req, res) => {
  const entry = await production.setOnHand(String(req.body?.key || '').slice(0, 200), req.body?.onHand, req.admin?.name || req.admin?.email || 'Staff', await stockStore(req));
  res.json({ entry });
}));

const storeEquipment = require('../lib/storeEquipment');
router.get('/catalog', can('catalog.view'), handle(async (req, res) => {
  // Counts and levels are the "Counting at" store's; everything else is the company's.
  const storeId = await stockStore(req);
  const { defaultStoreId } = await places.load();
  const [items, everyOrder] = await Promise.all([(await storeStock.at(storeId)).list(), orders.list()]);
  const allOrders = everyOrder.filter((order) => places.storeOfRecord(order, defaultStoreId) === storeId);
  items.sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
  const { counts, unmatched } = orderedCounts(items.filter((item) => item.type === 'sellable'), flavorLinks.linkOrders(allOrders, items));
  // Unavailable at the "Counting at" store only (on top of the product's own Available).
  const localOut = new Map((await localAvailability.list()).filter((entry) => entry.storeId === storeId && entry.available === false).map((entry) => [entry.productId, entry]));
  // Equipment: what the "Counting at" store has (here), and every store in view.
  const storeNames = await storeNamesById();
  const equipmentAt = await storeEquipment.atStores(items, req.scope.storeIds);
  const equipmentFields = (item) => {
    const all = equipmentAt[item._id];
    if (!all) return {};
    const stores = req.scope.storeIds.map((id) => ({ id, name: storeNames[id] || '', ...all[id] })).sort((a, b) => a.name.localeCompare(b.name));
    return { here: all[storeId], stores };
  };
  const described = catalog.describe(items).map((item) => ({
    ...(counts.has(item._id) ? { ...item, ...counts.get(item._id) } : item),
    ...(item.type === 'sellable' ? { localAvailable: !localOut.has(item._id), localReasonId: localOut.get(item._id)?.reasonId || '' } : {}),
    ...equipmentFields(item)
  }));
  res.json({
    items: described,
    categories: await require('../lib/productCategories').list(),
    unavailableReasons: await require('../lib/unavailableReasons').list(),
    pricingCategories: (await require('../lib/pricingEngine').listCategories()).map(({ _id, name }) => ({ _id, name })),
    units: catalog.UNITS,
    dimensions: catalog.DIMENSION_LABELS,
    allergens: catalog.ALLERGENS,
    orderedWithoutProduct: unmatched,
    ...(await stockStoreInfo(req, storeId))
  });
}));

// What the "Counting at" store has of one piece of equipment: has it or not,
// how many, where it is, working or not, and a note.
router.put('/catalog/:id/store-equipment', can('catalog.stock'), handle(async (req, res) => {
  const storeId = await stockStore(req);
  const item = await catalogItems.get(req.params.id);
  try {
    res.json({ here: await storeEquipment.save(storeId, item, req.body || {}, actorName(req)), storeId });
  } catch (error) {
    throw userError(error.message, error.status || 400);
  }
}));

// Works out a draft's cost without saving it, for the live total in the form.
router.post('/catalog/preview', can('catalog.view'), handle(async (req, res) => {
  const items = await catalogItems.list();
  const id = String(req.body?.id || '__draft__');
  let draft;
  try {
    const body = await withCategory(req.body || {}, { required: false });
    draft = catalog.cleanItem({ ...body, name: body.name || 'Draft' }, items.filter((item) => item._id !== id), id);
  } catch (error) {
    return res.json({ item: null, error: error.message });
  }
  const next = items.filter((item) => item._id !== id).concat({ ...draft, _id: id });
  const described = catalog.describe(next).find((item) => item._id === id);
  res.json({ item: described });
}));

// A product's kind comes from its category: made-here categories are ice
// cream (recipe and sizes), bought-in ones aren't. Until categories are set
// up, the kind sent is kept.
async function withCategory(body = {}, { required = true } = {}) {
  if (body.type !== 'sellable') return body;
  const productCategories = require('../lib/productCategories');
  const categories = await productCategories.list();
  if (!categories.length) return body;
  const category = categories.find((entry) => entry._id === body.categoryId);
  if (!category) {
    if (required) throw userError('Choose a category.');
    return body;
  }
  return { ...body, kind: productCategories.kindFor(category) };
}

async function saveCatalogItem(req, id) {
  const items = await catalogItems.list();
  const body = await withCategory(req.body || {});
  // A form that doesn't send the pricing category keeps the one it had.
  // Likewise a recipe's weight and volume conversion.
  if (body.type === 'product' && body.conversion === undefined && id) body.conversion = items.find((item) => item._id === id)?.conversion || null;
  if (body.pricingCategoryId === undefined && id) body.pricingCategoryId = items.find((item) => item._id === id)?.pricingCategoryId || '';
  if (body.type === 'sellable' && body.available === false && body.unavailableReasonId) {
    const reasons = await require('../lib/unavailableReasons').list();
    if (!reasons.some((reason) => reason._id === body.unavailableReasonId)) throw userError("Choose why it's unavailable from the list.");
  }
  let clean;
  try {
    clean = catalog.cleanItem(body, items, id || '');
  } catch (error) {
    catalogFail(error);
  }
  if (clean.type !== 'product' && clean.supplierId) {
    const supplier = await suppliers.get(clean.supplierId);
    if (!supplier) throw userError('That supplier no longer exists. Choose another.');
    clean.supplier = supplier.name;
  }
  if (id) {
    const current = items.find((item) => item._id === id);
    if (!current) throw userError('Item not found.', 404);
    if (current.type !== clean.type && items.some((item) => catalog.allComponents(item).some((component) => component.itemId === id))) {
      throw userError(`${current.name} is used in other recipes or products, so it can't change type.`);
    }
    const looping = clean.type === 'product' && clean.versions.find((version) => catalog.createsLoop(items, id, { ...clean, components: version.components, yieldUnit: version.yieldUnit, yieldQuantity: version.yieldQuantity }));
    if (looping) {
      throw userError(`${clean.name} (${looping.label}) would end up being made from itself. Remove the line that loops back.`);
    }
    const here = await storeStock.at(await stockStore(req));
    if (!here.home) {
      // At another store: the product is the company's, the counts and levels are this store's.
      const before = await here.get(id);
      const { item: details, stock: own } = storeStock.splitStock(clean);
      if (Array.isArray(details.sizes)) details.sizes = details.sizes.map((line) => keepHomeStock(line, current));
      await catalogItems.update(id, { ...details, updatedBy: actorName(req) });
      const after = await here.save(id, { ...own, sizes: clean.sizes });
      await stockChanged(before, after, actorName(req), 'saved', here.storeId);
      return catalogItems.get(id);
    }
    const updated = await catalogItems.update(id, { ...clean, updatedBy: actorName(req) });
    await stockChanged(current, updated, actorName(req), 'saved', here.storeId);
    return updated;
  }
  const here = await storeStock.at(await stockStore(req));
  if (!here.home) {
    const { item: details, stock: own } = storeStock.splitStock(clean);
    if (Array.isArray(details.sizes)) details.sizes = details.sizes.map((line) => keepHomeStock(line, null));
    const created = await catalogItems.insert({ ...details, onHand: null, reorderAt: null, fillTo: null, createdBy: actorName(req) });
    // Equipment added at another store isn't assumed to be at the home store too.
    if (created.type === 'equipment') await storeEquipment.save(await storeStock.homeStoreId(), created, { has: false }, actorName(req));
    const after = await here.save(created._id, { ...own, sizes: clean.sizes });
    await stockChanged(null, after, actorName(req), 'saved', here.storeId);
    return created;
  }
  const created = await catalogItems.insert({ ...clean, createdBy: actorName(req) });
  await stockChanged(null, created, actorName(req), 'saved', here.storeId);
  return created;
}

// A size saved from another store keeps the home store's counts on the item.
function keepHomeStock(line, current) {
  const home = (current?.sizes || []).find((entry) => entry.id === line.id) || {};
  const out = { ...line };
  for (const field of storeStock.LINE_FIELDS) out[field] = home[field] ?? null;
  return out;
}

// Anyone on staff can count stock. Body: { onHand } in the item's own unit.
router.patch('/catalog/:id/stock', can('catalog.stock'), handle(async (req, res) => {
  const here = await storeStock.at(await stockStore(req));
  const current = await here.get(req.params.id);
  if (!current) throw userError('Item not found.', 404);
  let onHand;
  try {
    onHand = catalog.cleanOnHand(req.body?.onHand);
  } catch (error) {
    catalogFail(error);
  }
  const counted = { stockCountedBy: actorName(req), stockCountedAt: new Date().toISOString() };
  // One variant's count (lineId); the product's count is then their total.
  const lineId = req.body?.lineId ? String(req.body.lineId) : '';
  if (lineId) {
    const sizes = (current.sizes || []).map((line) => (line.id === lineId ? { ...line, onHand } : line));
    const line = sizes.find((entry) => entry.id === lineId);
    if (!line) throw userError('That variant no longer exists.', 404);
    const tracked = sizes.filter((entry) => entry.onHand != null);
    const total = tracked.length ? Math.round(tracked.reduce((sum, entry) => sum + entry.onHand, 0) * 10000) / 10000 : null;
    const updated = await here.save(req.params.id, { sizes, onHand: total, ...counted });
    const old = (current.sizes || []).find((entry) => entry.id === lineId);
    const task = await stock.counted(updated, updated.sizes.find((entry) => entry.id === lineId), old.onHand, actorName(req), 'count', here.storeId);
    const items = await here.list();
    return res.json({ item: catalog.describe(items).find((item) => item._id === updated._id), reorderTask: task });
  }
  const updated = await here.save(req.params.id, { onHand, ...counted });
  const task = await stock.counted(updated, null, current.onHand, actorName(req), 'count', here.storeId);
  const items = await here.list();
  res.json({ item: catalog.describe(items).find((item) => item._id === updated._id), reorderTask: task });
}));

// Unavailable at one store only ("Sold out here"): { available, reasonId }, for
// the "Counting at" store. The product's own Available still applies everywhere.
const localAvailability = store.collection('store_availability');
router.put('/catalog/:id/local-availability', can('catalog.stock'), handle(async (req, res) => {
  const item = await catalogItems.get(req.params.id);
  if (!item || item.type !== 'sellable') throw userError('Product not found.', 404);
  const storeId = await stockStore(req);
  const available = req.body?.available !== false;
  let reasonId = '';
  if (!available) {
    const reasons = await require('../lib/unavailableReasons').list();
    reasonId = String(req.body?.reasonId || '');
    if (!reasons.some((reason) => reason._id === reasonId)) throw userError("Choose why it's unavailable here.");
  }
  const key = `${storeId}:${item._id}`;
  const record = { storeId, productId: item._id, available, reasonId, updatedBy: actorName(req) };
  if (await localAvailability.get(key)) await localAvailability.update(key, record);
  else await localAvailability.insert({ _id: key, ...record });
  await require('../lib/flavorPrices').reload();
  res.json({ localAvailable: available, localReasonId: reasonId });
}));

// Made a batch: adds it, takes off what went in. Body: { count, lineId? } (count
// in the recipe's own unit, or how many of a product's size).
router.post('/catalog/:id/made', can('catalog.stock', 'production.use'), handle(async (req, res) => {
  let item;
  try {
    item = await stock.made({ itemId: req.params.id, lineId: String(req.body?.lineId || ''), count: req.body?.count, by: actorName(req), storeId: await stockStore(req) });
  } catch (error) {
    if (error instanceof stock.StockError) throw userError(error.message, error.status);
    throw error;
  }
  const items = await (await storeStock.at(await stockStore(req))).list();
  res.json({ item: catalog.describe(items).find((entry) => entry._id === item._id) });
}));

// Stock: what's low now, and every change (sold, made, used, counted).
router.get('/stock', can('catalog.view'), handle(async (req, res) => {
  const storeId = await stockStore(req);
  const [items, moves, supplierList] = await Promise.all([(await storeStock.at(storeId)).list(), stock.history({ itemId: String(req.query.itemId || ''), limit: Math.min(1000, Number(req.query.limit) || 300), storeIds: [storeId] }), suppliers.list()]);
  const supplierName = new Map(supplierList.map((supplier) => [supplier._id, supplier.name]));
  res.json({ low: stock.lowList(items).map((entry) => ({ ...entry, supplier: supplierName.get(entry.supplierId) || '' })), moves, ...(await stockStoreInfo(req, storeId)) });
}));

// ---- Suppliers ----
const suppliersLib = require('../lib/suppliers');
const supplierOrders = require('../lib/supplierOrders');
const failWith = (error) => {
  if (error.status && error.status < 500) throw userError(error.message, error.status);
  throw error;
};

router.get('/suppliers', can('catalog.view'), handle(async (req, res) => {
  const [list, items] = await Promise.all([suppliers.list(), catalogItems.list()]);
  list.sort((a, b) => a.name.localeCompare(b.name));
  const connectionList = allows(req, 'suppliers.edit') ? (await require('../lib/connections').list()).map((connection) => ({ _id: connection._id, name: connection.name || connection.baseUrl || connection.type })) : [];
  res.json({
    suppliers: list.map((supplier) => ({
      ...suppliersLib.publicView(supplier),
      items: items.filter((item) => item.supplierId === supplier._id).map((item) => ({ _id: item._id, name: item.name }))
    })),
    connections: connectionList,
    canSeePasswords: allows(req, 'suppliers.passwords')
  });
}));

router.post('/suppliers', can('suppliers.edit'), handle(async (req, res) => {
  let fields;
  try {
    fields = suppliersLib.clean(req.body || {}, {}, actorName(req));
  } catch (error) {
    failWith(error);
  }
  const clash = (await suppliers.list()).find((supplier) => supplier.name.toLowerCase() === fields.name.toLowerCase());
  if (clash) throw userError(`There's already a supplier called "${clash.name}".`);
  res.status(201).json({ supplier: suppliersLib.publicView(await suppliers.insert({ ...fields, createdBy: actorName(req) })) });
}));

router.patch('/suppliers/:id', can('suppliers.edit'), handle(async (req, res) => {
  const current = await suppliers.get(req.params.id);
  if (!current) throw userError('Supplier not found.', 404);
  let fields;
  try {
    fields = suppliersLib.clean(req.body || {}, current, actorName(req));
  } catch (error) {
    failWith(error);
  }
  const clash = (await suppliers.list()).find((supplier) => supplier._id !== current._id && supplier.name.toLowerCase() === fields.name.toLowerCase());
  if (clash) throw userError(`There's already a supplier called "${clash.name}".`);
  const supplier = await suppliers.update(req.params.id, fields);
  // Keep the supplier name shown on its ingredients in step.
  for (const item of (await catalogItems.list()).filter((entry) => entry.supplierId === supplier._id)) {
    await catalogItems.update(item._id, { supplier: supplier.name });
  }
  res.json({ supplier: suppliersLib.publicView(supplier) });
}));

// Shows the saved website password (and records who looked).
router.post('/suppliers/:id/password', can('suppliers.passwords'), handle(async (req, res) => {
  let password;
  try {
    password = await suppliersLib.reveal(req.params.id, req.admin || {});
  } catch (error) {
    failWith(error);
  }
  res.set('Cache-Control', 'no-store');
  res.json({ password, views: await suppliersLib.revealLog(req.params.id) });
}));

router.delete('/suppliers/:id', can('suppliers.edit'), handle(async (req, res) => {
  const using = (await catalogItems.list()).filter((item) => item.supplierId === req.params.id);
  if (using.length) throw userError(`It's the supplier for ${using.map((item) => item.name).join(', ')}. Change those first.`);
  const open = (await supplierOrders.collection.list()).filter((order) => order.supplierId === req.params.id && ['draft', 'ordered'].includes(order.status));
  if (open.length) throw userError('It has open orders. Cancel or receive them first.');
  await suppliers.remove(req.params.id);
  res.json({ ok: true });
}));

// ---- Orders to suppliers ----
// Supplier orders for every store in the place being looked at; new ones are for
// the "Counting at" store.
router.get('/supplier-orders', can('catalog.view'), handle(async (req, res) => {
  const storeId = await stockStore(req);
  const [list, supplierList, items, names] = await Promise.all([supplierOrders.list(req.scope.storeIds), suppliers.list(), catalogItems.list(), storeNamesById()]);
  res.json({
    ...(await stockStoreInfo(req, storeId)),
    orders: list.map((order) => ({ ...order, storeName: names[order.storeId] || order.storeName || '' })),
    suppliers: supplierList.map((supplier) => ({ _id: supplier._id, name: supplier.name, orderMethod: supplier.orderMethod || 'email' })).sort((a, b) => a.name.localeCompare(b.name)),
    // What can go on an order: things we buy in (and their sizes).
    items: items
      .filter((item) => item.type === 'ingredient' || (item.type === 'sellable' && item.kind !== 'ice-cream' && !item.recipeId && !(item.components || []).length))
      .flatMap((item) => (item.type === 'sellable' && (item.sizes || []).length ? item.sizes.map((line) => ({ itemId: item._id, lineId: line.id, name: `${item.name} (${line.name})`, unit: 'each', supplierId: item.supplierId || '', unitCost: supplierOrders.unitCostOf(item, line) })) : [{ itemId: item._id, lineId: '', name: item.name, unit: item.type === 'ingredient' ? item.unit : 'each', supplierId: item.supplierId || '', unitCost: supplierOrders.unitCostOf(item, null) }]))
      .sort((a, b) => a.name.localeCompare(b.name)),
    can: { order: allows(req, 'suppliers.order'), receive: allows(req, 'catalog.stock') }
  });
}));

const orderResult = async (res, promise) => {
  let order;
  try {
    order = await promise;
  } catch (error) {
    failWith(error);
  }
  const listed = (await supplierOrders.list()).find((entry) => entry._id === order._id);
  res.json({ order: listed, text: listed ? supplierOrders.orderText(listed, (await suppliers.get(listed.supplierId)) || {}, await supplierOrders.shipToFor(listed)) : '' });
};

// The supplier order in the URL must be for a store in the place being looked at.
async function supplierOrderHere(req, res, next) {
  try {
    const order = await supplierOrders.collection.get(req.params.id);
    if (order && !req.scope.storeIds.includes(await supplierOrders.storeOf(order))) return res.status(404).json({ error: "That order is for a store you're not looking at." });
    return next();
  } catch (error) {
    return next(error);
  }
}

router.post('/supplier-orders', can('suppliers.order'), handle(async (req, res) => {
  await orderResult(res, supplierOrders.draftFor(String(req.body?.supplierId || ''), actorName(req), await stockStore(req)));
}));
router.get('/supplier-orders/:id/text', can('catalog.view'), supplierOrderHere, handle(async (req, res) => {
  const order = await supplierOrders.collection.get(req.params.id);
  if (!order) throw userError('Order not found.', 404);
  res.json({ text: supplierOrders.orderText(order, (await suppliers.get(order.supplierId)) || {}, await supplierOrders.shipToFor(order)) });
}));
router.patch('/supplier-orders/:id', can('suppliers.order'), supplierOrderHere, handle(async (req, res) => {
  await orderResult(res, supplierOrders.save(req.params.id, req.body || {}, actorName(req)));
}));
router.post('/supplier-orders/:id/send', can('suppliers.order'), supplierOrderHere, handle(async (req, res) => {
  await orderResult(res, supplierOrders.send(req.params.id, String(req.body?.how || ''), actorName(req)));
}));
router.post('/supplier-orders/:id/receive', can('catalog.stock'), supplierOrderHere, handle(async (req, res) => {
  await orderResult(res, supplierOrders.receive(req.params.id, req.body?.lines || [], actorName(req), Boolean(req.body?.close)));
}));
router.post('/supplier-orders/:id/cancel', can('suppliers.order'), supplierOrderHere, handle(async (req, res) => {
  await orderResult(res, supplierOrders.cancel(req.params.id, actorName(req)));
}));

const flavorPrices = require('../lib/flavorPrices');

// Someone who can approve prices: what they type on a product is approved as
// they save it (at the stores they work for), as before prices needed approval.
async function approveTyped(req, productId) {
  if (!allows(req, 'pricing.approve')) return;
  const pricingEngine = require('../lib/pricingEngine');
  await pricingEngine.approve({ productId, actor: actorName(req), reason: 'Saved on the product', allowedStores: req.scope.storeIds });
}

router.post('/catalog', can('catalog.edit'), handle(async (req, res) => {
  const saved = await saveCatalogItem(req);
  if (saved.type === 'sellable') await approveTyped(req, saved._id);
  await flavorPrices.reload();
  const items = await catalogItems.list();
  res.status(201).json({ item: catalog.describe(items).find((item) => item._id === saved._id) });
}));

router.patch('/catalog/:id', can('catalog.edit'), handle(async (req, res) => {
  const saved = await saveCatalogItem(req, req.params.id);
  if (saved.type === 'sellable') await approveTyped(req, saved._id);
  await flavorPrices.reload();
  const items = await catalogItems.list();
  res.json({ item: catalog.describe(items).find((item) => item._id === saved._id) });
}));

// Just the weight and volume conversion of an ingredient or recipe (from a recipe card).
router.patch('/catalog/:id/conversion', can('catalog.edit'), handle(async (req, res) => {
  const current = await catalogItems.get(req.params.id);
  if (!current || !['ingredient', 'product'].includes(current.type)) throw userError('Item not found.', 404);
  let conversion;
  try {
    conversion = catalog.cleanConversion(req.body?.conversion);
  } catch (error) {
    catalogFail(error);
  }
  if (!conversion) throw userError('Enter both amounts for the weight and volume conversion.');
  await catalogItems.update(current._id, { conversion, updatedBy: actorName(req) });
  await flavorPrices.reload();
  const items = await (await storeStock.at(await stockStore(req))).list();
  res.json({ item: catalog.describe(items).find((item) => item._id === current._id) });
}));

// Renames a product tag on every product that has it (case doesn't matter),
// merging into a tag a product already has, or removes it when the new name
// is empty.
router.post('/catalog/tags/rename', can('catalog.edit'), handle(async (req, res) => {
  const { renameTag } = require('../lib/productCategories');
  const from = String(req.body?.from || '').replace(/\s+/g, ' ').trim();
  const to = String(req.body?.to || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!from) return res.status(400).json({ error: 'Choose a tag to rename.' });
  const items = await catalogItems.list();
  const matches = items.filter((item) => item.type === 'sellable' && (item.tags || []).some((tag) => tag.toLowerCase() === from.toLowerCase()));
  if (!matches.length) return res.status(404).json({ error: `No products are tagged "${from}".` });
  for (const item of matches) await catalogItems.update(item._id, { tags: renameTag(item.tags, from, to), updatedBy: actorName(req) });
  res.json({ updated: matches.length });
}));

// Product categories (lib/productCategories.js): add, rename, made here or
// bought in, put in order, delete when empty.
router.post('/product-categories', can('catalog.edit'), handle(async (req, res) => {
  const productCategories = require('../lib/productCategories');
  const category = await productCategories.create(req.body || {});
  res.status(201).json({ category, categories: await productCategories.list() });
}));

router.put('/product-categories/order', can('catalog.edit'), handle(async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
  res.json({ categories: await require('../lib/productCategories').reorder(ids) });
}));

router.patch('/product-categories/:id', can('catalog.edit'), handle(async (req, res) => {
  const productCategories = require('../lib/productCategories');
  const category = await productCategories.update(req.params.id, { name: req.body?.name, mode: req.body?.mode });
  // Switching between made here and bought in changes how its products work.
  let changed = 0;
  if (req.body?.mode !== undefined) {
    const kind = productCategories.kindFor(category);
    const items = await catalogItems.list();
    for (const item of items.filter((entry) => entry.type === 'sellable' && entry.categoryId === category._id && entry.kind !== kind)) {
      await catalogItems.update(item._id, { kind, updatedBy: actorName(req) });
      changed += 1;
    }
    if (changed) await flavorPrices.reload();
  }
  res.json({ category, changed, categories: await productCategories.list() });
}));

router.delete('/product-categories/:id', can('catalog.edit'), handle(async (req, res) => {
  const productCategories = require('../lib/productCategories');
  const items = await catalogItems.list();
  const inIt = items.filter((item) => item.type === 'sellable' && item.categoryId === req.params.id);
  if (inIt.length) throw userError(`Move its ${inIt.length} product${inIt.length === 1 ? '' : 's'} to another category first.`);
  await productCategories.remove(req.params.id);
  res.json({ categories: await productCategories.list() });
}));

// Why a product is unavailable (Out of stock, Seasonal...): owners and managers
// keep the list; a product picks one, and the website shows it.
router.post('/unavailable-reasons', can('catalog.edit'), handle(async (req, res) => {
  const reasons = require('../lib/unavailableReasons');
  const reason = await reasons.create(req.body || {});
  res.status(201).json({ reason, unavailableReasons: await reasons.list() });
}));

router.put('/unavailable-reasons/order', can('catalog.edit'), handle(async (req, res) => {
  const reasons = require('../lib/unavailableReasons');
  res.json({ unavailableReasons: await reasons.reorder(Array.isArray(req.body?.ids) ? req.body.ids.map(String) : []) });
}));

router.patch('/unavailable-reasons/:id', can('catalog.edit'), handle(async (req, res) => {
  const reasons = require('../lib/unavailableReasons');
  await reasons.rename(req.params.id, req.body?.name);
  await flavorPrices.reload();
  res.json({ unavailableReasons: await reasons.list() });
}));

router.delete('/unavailable-reasons/:id', can('catalog.edit'), handle(async (req, res) => {
  const reasons = require('../lib/unavailableReasons');
  const items = await catalogItems.list();
  const using = items.filter((item) => item.type === 'sellable' && item.available === false && item.unavailableReasonId === req.params.id);
  if (using.length) throw userError(`${using.length} unavailable product${using.length === 1 ? ' uses' : 's use'} this reason. Give ${using.length === 1 ? 'it' : 'them'} another first.`);
  await reasons.remove(req.params.id);
  res.json({ unavailableReasons: await reasons.list() });
}));

// Copies one product's purchase lines (names, prices, amounts, icons) to every
// other ice cream product, so a price change is made once.
router.post('/catalog/:id/apply-lines', can('catalog.edit'), handle(async (req, res) => {
  const items = await catalogItems.list();
  const source = items.find((item) => item._id === req.params.id);
  if (!source || source.type !== 'sellable' || !source.sizes?.length) throw userError('Save this product with its purchase lines first.');
  const targets = items.filter((item) => item.type === 'sellable' && item.kind === 'ice-cream' && item._id !== source._id);
  const by = actorName(req);
  const skipped = [];
  let updated = 0;
  for (const target of targets) {
    const recipe = target.recipeId ? items.find((item) => item._id === target.recipeId) : null;
    let lines;
    try {
      // Keep each flavor's own size ids (by name) so their approved prices still match.
      const idFor = (name) => (target.sizes || []).find((own) => own.name.toLowerCase() === name.toLowerCase())?.id;
      lines = catalog.cleanPurchaseLines(source.sizes.map(({ id, onHand, ...line }) => ({ ...line, id: idFor(line.name), onHand: (target.sizes || []).find((own) => own.name.toLowerCase() === line.name.toLowerCase())?.onHand ?? null, quantity: line.quantityText || line.quantity })), recipe, source.options || []);
    } catch {
      skipped.push(target.name); // a recipe measured another way keeps its own lines
      continue;
    }
    await catalogItems.update(target._id, { options: source.options || [], sizes: lines, price: lines[0].price, updatedBy: by });
    await approveTyped(req, target._id);
    updated += 1;
  }
  await flavorPrices.reload();
  res.json({ updated, skipped });
}));

router.delete('/catalog/:id', can('catalog.edit'), handle(async (req, res) => {
  const items = await catalogItems.list();
  const users = items.filter((item) => catalog.allComponents(item).some((component) => component.itemId === req.params.id) || catalog.allEquipment(item).some((line) => line.itemId === req.params.id));
  if (users.length) throw userError(`It's used in ${users.map((item) => item.name).join(', ')}. Remove it from those first.`);
  await catalogItems.remove(req.params.id);
  await require('../lib/storeEquipment').removeItem(req.params.id);
  await flavorPrices.reload();
  res.json({ ok: true });
}));

// ---- Photo and video uploads ----
const media = require('../lib/media');

// The file is the raw request body; its type comes from Content-Type and its
// name from the X-File-Name header.
router.post(
  '/media',
  can('catalog.edit', 'website.manage'),
  express.raw({ type: ['image/*', 'video/*'], limit: `${media.MAX_BYTES.video}b` }),
  handle(async (req, res) => {
    try {
      const saved = await media.store(req.body, req.headers['content-type'], decodeURIComponent(String(req.headers['x-file-name'] || '')));
      res.status(201).json({ media: saved });
    } catch (error) {
      if (error instanceof media.MediaError) throw userError(error.message);
      throw error;
    }
  })
);

// ---- Users (owner only; everyone can see the list to assign tasks) ----
router.get('/users', can(), handle(async (req, res) => {
  const roles = await permissions.list();
  const { nodes } = await places.load();
  const users = (await staffUsers.list())
    // People who work at the place being looked at or inside it (not the company's
    // own staff above it), and yourself.
    .filter((user) => req.scope.all || user._id === req.admin.id || access.liveAssignments(user, nodes).some((entry) => places.coversIn(nodes, req.scope.place, entry.place)))
    .map((user) => ({ ...user, assignments: access.assignmentsOf(user), roleName: permissions.roleName(user, roles), permissions: permissions.forUser(user, roles), companyOwner: access.isCompanyOwner(user) }));
  // Places this person can give access to.
  const placeList = places.flatten(nodes, access.visibleKeys(req.staffUser, nodes));
  res.json({ users, roles, permissions: permissions.PERMISSIONS, places: placeList, canMakeOwner: access.isCompanyOwner(req.staffUser) });
}));

// ---- Roles: named sets of permissions (users.manage) ----
router.post('/roles', can('users.manage'), companyView, handle(async (req, res) => {
  const role = await permissions.create(req.body || {});
  rolesChanged();
  res.status(201).json({ role, roles: await permissions.list() });
}));

router.patch('/roles/:id', can('users.manage'), companyView, handle(async (req, res) => {
  const role = await permissions.update(req.params.id, req.body || {});
  rolesChanged();
  res.json({ role, roles: await permissions.list() });
}));

router.delete('/roles/:id', can('users.manage'), companyView, handle(async (req, res) => {
  const inUse = (await staffUsers.list()).filter((user) => user.active !== false && access.assignmentsOf(user).some((entry) => entry.role === req.params.id));
  if (inUse.length) throw userError(`Move ${inUse.map((user) => user.name).join(', ')} to another role first.`);
  await permissions.remove(req.params.id);
  rolesChanged();
  res.json({ roles: await permissions.list() });
}));

// A user's photo, for owners setting one for someone else.
router.put('/users/:id/photo', can('users.manage'), express.raw({ type: ['image/*'], limit: `${staffPhotos.MAX_BYTES}b` }), handle(async (req, res) => {
  res.json({ photoUrl: await staffPhotos.save(req.params.id, req.body, req.get('content-type')) });
}));

router.delete('/users/:id/photo', can('users.manage'), handle(async (req, res) => {
  await staffPhotos.remove(req.params.id);
  res.json({ photoUrl: '' });
}));

function setupMessage(req, user, token) {
  const link = `${auth.siteBase(req)}/admin/setup?token=${token}`;
  return {
    link,
    message: {
      subject: 'Your Steel Barrel Creamery back office login',
      body: `Hi ${user.name || 'there'}, here's your link to set a password for the Steel Barrel Creamery back office. It works once, for 7 days: ${link}`
    }
  };
}

router.post('/users', can('users.manage'), handle(async (req, res) => {
  try {
    const { user, token } = await staffUsers.invite(req.body || {}, req.staffUser);
    res.status(201).json({ user, ...setupMessage(req, user, token) });
  } catch (error) {
    throw userError(error.message);
  }
}));

router.post('/users/:id/setup-link', can('users.manage'), handle(async (req, res) => {
  const { user, token } = await staffUsers.newSetupLink(req.params.id);
  res.json({ user, ...setupMessage(req, user, token) });
}));

router.patch('/users/:id', can('users.manage'), handle(async (req, res) => {
  try {
    res.json({ user: await staffUsers.updateUser(req.params.id, req.body || {}, req.staffUser) });
  } catch (error) {
    throw userError(error.message, error.status || 400);
  }
}));

// ---- Setting a password from an invite link (no login needed) ----
router.get('/setup/:token', handle(async (req, res) => {
  const user = await staffUsers.findByInvite(req.params.token);
  if (!user) throw userError('This link has expired or was already used. Ask the owner for a new one.', 404);
  res.json({ email: user.email, name: user.name, role: user.role });
}));

router.post('/setup/:token', handle(async (req, res) => {
  try {
    res.json(await staffUsers.finishSetup(req.params.token, req.body?.password));
  } catch (error) {
    throw userError(error.message);
  }
}));

// ---- Rewards plans (Marketing → Rewards) ----
const rewards = require('../lib/rewards');
const ratingRequests = require('../lib/ratingRequests');

router.get('/rewards', can('marketing.manage'), handle(async (req, res) => {
  res.json({ plans: await rewards.listPlans(), stats: await rewards.planStats(), options: rewards.options() });
}));
router.post('/rewards', can('marketing.manage'), handle(async (req, res) => {
  res.status(201).json({ plan: await rewards.savePlan('', req.body || {}, actorName(req)) });
}));
router.put('/rewards/:id', can('marketing.manage'), handle(async (req, res) => {
  res.json({ plan: await rewards.savePlan(req.params.id, req.body || {}, actorName(req)) });
}));
router.delete('/rewards/:id', can('marketing.manage'), handle(async (req, res) => {
  res.json(await rewards.removePlan(req.params.id));
}));

// One customer's rewards, and staff adding or taking away points.
function rewardKeys(query = {}) {
  const keys = [rewards.keyFor({ email: query.email }), rewards.keyFor({ phone: query.phone })].filter(Boolean);
  return [...new Set(keys)];
}
router.get('/rewards/customer', can('customers.manage'), handle(async (req, res) => {
  const keys = rewardKeys(req.query);
  if (!keys.length) throw userError('This customer has no email or phone number.');
  const person = req.query.email ? await customers.findByEmail(auth.normalizeEmail(req.query.email)) : null;
  res.json({
    rewards: await rewards.summaryFor(keys, { staff: true }), customerKey: keys[0],
    referral: await require('../lib/referrals').summaryFor(keys, { firstName: req.query.firstName || person?.firstName })
  });
}));
router.post('/rewards/:id/adjust', can('customers.manage'), handle(async (req, res) => {
  const keys = rewardKeys(req.body || {});
  if (!keys.length) throw userError('This customer has no email or phone number.');
  await rewards.adjust(req.params.id, keys[0], req.body?.points, req.body?.reason, actorName(req));
  res.json({ rewards: await rewards.summaryFor(keys, { staff: true }) });
}));

// ---- "How was your order?" requests (Marketing → Campaigns) ----
async function ratingSample() {
  // The order completed most recently.
  const completedAt = (order) => [...(order.statusHistory || [])].reverse().find((entry) => entry.status === 'Completed')?.at || order.updatedAt || '';
  const completed = (await orders.list()).filter((order) => order.status === 'Completed').sort((a, b) => String(completedAt(b)).localeCompare(String(completedAt(a))))[0];
  return completed || { _id: 'sample000000', customer: { firstName: 'Sam' }, items: [], status: 'Completed' };
}
router.get('/rating-requests', can('marketing.manage'), handle(async (req, res) => {
  const settings = await ratingRequests.getSettings();
  res.json({ settings, preview: await ratingRequests.preview(await ratingSample(), settings), recent: await ratingRequests.recent(), live: process.env.NOTIFICATIONS_ENABLED === 'true' });
}));
router.put('/rating-requests', can('marketing.manage'), handle(async (req, res) => {
  const settings = await ratingRequests.saveSettings(req.body || {}, actorName(req));
  res.json({ settings, preview: await ratingRequests.preview(await ratingSample(), settings) });
}));
router.post('/rating-requests/ask-recent', can('marketing.manage'), handle(async (req, res) => {
  const result = await ratingRequests.askRecent(req.body?.days);
  res.json({ ...result, recent: await ratingRequests.recent() });
}));

// ---- Message builder (Marketing → Message builder) ----
const messageTemplates = require('../lib/messageTemplates');
const { renderMessageEmail } = require('../lib/orderEmail');
async function messageSample() {
  const list = (await orders.list()).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return list.find((order) => order.items?.length) || { _id: 'sample000000', customer: { firstName: 'Sam', lastName: 'Sample', email: 'sam@example.com' }, items: [], total: 12.5, status: 'Ready', fulfillmentMethod: 'pickup' };
}
async function previewBuiltIn(template, order) {
  if (template.event) return previewAutomation(template, order);
  const vars = { ...(await messageTemplates.orderVars(order, { manageLink: `${process.env.PUBLIC_SITE_URL || ''}/account` })), code: '482913', max: Number(process.env.SMS_MARKETING_MAX_PER_MONTH) || 4 };
  if (['signin-link', 'signin-code', 'password-reset'].includes(template.id)) vars.link = `${process.env.PUBLIC_SITE_URL || 'https://steelbarrelcreamery.com'}/account/signin?token=…`;
  if (template.id === 'pay-rest') vars.payLink = vars.payLink || `${process.env.PUBLIC_SITE_URL || 'https://steelbarrelcreamery.com'}/pay/…`;
  const out = { subject: '', html: '', sms: '' };
  if (template.email) {
    const email = template.email;
    out.subject = messageTemplates.fill(email.subject, vars);
    const text = messageTemplates.fill(email.text, vars);
    const headline = messageTemplates.fill(email.headline, vars);
    let rendered;
    if (email.mode === 'html') rendered = { html: messageTemplates.fill(email.html, vars, { html: true }), attachments: [] };
    else if (template.id === 'order-confirmed') rendered = communications.orderConfirmation(order, { headline, introText: text, manage: vars.link });
    else {
      const link = template.id === 'pay-rest' ? vars.payLink : vars.link;
      rendered = renderMessageEmail({ subject: out.subject, headline: headline || out.subject, text, button: link ? { label: template.id === 'pay-rest' ? 'Pay securely' : template.id === 'password-reset' ? 'Set a new password' : 'Open my account', link } : null });
    }
    out.html = messageTemplates.inlineImages(rendered.html, rendered.attachments);
  }
  if (template.sms) out.sms = messageTemplates.smsWithOptOut(messageTemplates.fill(template.sms.text, vars), { welcome: template.id === 'sms-welcome' });
  return out;
}
// An event message (built in or staff made), with typical details filled in.
async function previewAutomation(draft, order) {
  const vars = await messageTemplates.sampleVars(draft.event, order, { manageLink: `${process.env.PUBLIC_SITE_URL || ''}/account` });
  const out = await messageTemplates.renderAutomation(draft, order, { vars });
  return { subject: out.subject, html: messageTemplates.inlineImages(out.html, out.attachments), sms: out.sms };
}
async function recentAutoMessages(limit = 40) {
  const db = require('../lib/communicationStore').current();
  const list = await db.messages.list({}, 600);
  const names = Object.fromEntries([
    ...(await messageTemplates.listAutomations()).map((entry) => [String(entry._id), entry.name]),
    ...Object.entries(messageTemplates.BUILT_IN).map(([id, entry]) => [`built:${id}`, entry.name])
  ]);
  return list.filter((message) => message.automationId).slice(0, limit).map((message) => ({
    name: names[message.automationId] || 'Removed message', orderRef: String(message.orderId || '').slice(-6).toUpperCase(),
    kind: message.kind === 'sms-auto' ? 'Text' : 'Email', to: message.kind === 'sms-auto' ? message.phone : message.email,
    status: message.status, reason: message.reason || '', sendAfter: message.sendAfter, sentAt: message.sentAt
  }));
}
router.get('/message-builder', can('marketing.manage'), handle(async (req, res) => {
  const sample = await messageSample();
  res.json({
    builtIn: await messageTemplates.listBuiltIns(), automations: (await messageTemplates.listAutomations()).map(messageTemplates.describeAutomation),
    events: messageTemplates.EVENTS,
    statuses: orders.STATUSES.map((status) => ({ value: status, label: orders.STATUS_LABELS?.[status] || status })),
    recent: await recentAutoMessages(),
    sample: { ref: orders.reference(sample), name: sample.customer?.firstName || '' }, live: process.env.NOTIFICATIONS_ENABLED === 'true'
  });
}));
router.put('/message-builder/built-in/:id', can('marketing.manage'), handle(async (req, res) => {
  res.json({ message: await messageTemplates.saveBuiltIn(req.params.id, req.body || {}, actorName(req)) });
}));
router.delete('/message-builder/built-in/:id', can('marketing.manage'), handle(async (req, res) => {
  res.json({ message: await messageTemplates.resetBuiltIn(req.params.id) });
}));
router.post('/message-builder/auto', can('marketing.manage'), handle(async (req, res) => {
  res.json({ automation: messageTemplates.describeAutomation(await messageTemplates.saveAutomation('', req.body || {}, actorName(req))) });
}));
router.put('/message-builder/auto/:id', can('marketing.manage'), handle(async (req, res) => {
  res.json({ automation: messageTemplates.describeAutomation(await messageTemplates.saveAutomation(req.params.id, req.body || {}, actorName(req))) });
}));
router.delete('/message-builder/auto/:id', can('marketing.manage'), handle(async (req, res) => {
  res.json(await messageTemplates.removeAutomation(req.params.id));
}));
// Preview of unsaved words: { builtIn: id, email, sms } or { automation: {...} }.
router.post('/message-builder/preview', can('marketing.manage'), handle(async (req, res) => {
  const order = await messageSample();
  const body = req.body || {};
  if (body.automation) {
    const draft = { ...body.automation, email: { on: false, ...(body.automation.email || {}) }, sms: { on: false, ...(body.automation.sms || {}) } };
    return res.json(await previewAutomation(draft, order));
  }
  const template = await messageTemplates.getBuiltIn(body.builtIn);
  if (!template) throw userError('That message was not found.', 404);
  res.json(await previewBuiltIn({ ...template, email: template.email && body.email ? { ...template.email, ...body.email } : template.email, sms: template.sms && body.sms ? { ...template.sms, ...body.sms } : template.sms }, order));
}));
// Sends the preview to an address staff type in (only when sending is switched on).
router.post('/message-builder/test', can('marketing.manage'), handle(async (req, res) => {
  const to = String(req.body?.to || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw userError('Type the email address to send the test to.');
  if (!communications.enabled()) throw userError('Sending is switched off here (NOTIFICATIONS_ENABLED), so no test can go out. The preview shows exactly what would be sent.');
  const { subject, html } = req.body || {};
  if (!subject || !html) throw userError('Preview the email first.');
  await communications.sendEmail(to, `[Test] ${String(subject).slice(0, 180)}`, 'This is a test of a Steel Barrel Creamery message.', 'support', null, () => ({ html: String(html), attachments: [] }));
  res.json({ ok: true });
}));

// ---- Reports → Sales ----
const salesReport = require('../lib/salesReport');
router.get('/reports/sales', can('reports.view'), handle(async (req, res) => {
  res.json(await salesReport.report({ from: req.query.from, to: req.query.to, storeId: req.query.storeId || '', storeIds: req.scope.storeIds, place: req.scope.place }));
}));
router.get('/reports/sales.csv', can('reports.view'), handle(async (req, res) => {
  const body = await salesReport.csv({ from: req.query.from, to: req.query.to, storeId: req.query.storeId || '', storeIds: req.scope.storeIds });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  const day = (value) => (/^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? value : 'all');
  res.setHeader('Content-Disposition', `attachment; filename="sales-${day(req.query.from)}-to-${day(req.query.to)}.csv"`);
  res.send(body);
}));

// ---- Reports → Sales → Compare stores (lib/storeScorecard.js) ----
const storeScorecard = require('../lib/storeScorecard');
router.get('/reports/stores', can('reports.view'), handle(async (req, res) => {
  try {
    res.json(await storeScorecard.report({ from: req.query.from, to: req.query.to, storeIds: req.scope.storeIds, place: req.scope.place }));
  } catch (error) {
    throw userError(error.message, error.status || 400);
  }
}));
router.get('/reports/stores.csv', can('reports.view'), handle(async (req, res) => {
  const { filename, text } = await storeScorecard.csv({ from: req.query.from, to: req.query.to, storeIds: req.scope.storeIds, place: req.scope.place });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(text);
}));

module.exports = router;
module.exports.syncFromOrders = syncFromOrders;
