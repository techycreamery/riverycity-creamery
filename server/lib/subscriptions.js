// Subscriptions: plans (e.g. "Pint of the Month") and the customers on them.
// Stripe does the billing. Plans become Stripe products and prices; a customer
// signs up through a link that opens Stripe Checkout; Stripe then charges them
// each period and tells us (webhook, or "Refresh from Stripe") what happened.
// Without a Stripe key, plans and subscribers can still be set up here; they
// sync to Stripe once the key is added.
const store = require('./store');
const { formatName, formatFullName } = require('./names');
const auth = require('./auth');
const orders = require('./orders');
const { getStripeClient, stripeMode } = require('./stripe');

const plans = store.collection('subscription_plans');
const subs = store.collection('subscriptions');

const INTERVALS = ['week', 'month', 'year'];
const STATUSES = ['pending', 'active', 'past_due', 'paused', 'canceled'];
const STATUS_LABELS = { pending: 'Waiting for signup', active: 'Active', past_due: 'Payment failed', paused: 'Paused', canceled: 'Canceled' };

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const stripeOrNull = () => getStripeClient();
const requireStripe = () => {
  const stripe = stripeOrNull();
  if (!stripe) throw fail('Stripe is not connected yet. Add STRIPE_SECRET_KEY to the server settings.', 503);
  return stripe;
};

function cleanPlan(input = {}, current = {}) {
  const name = String(input.name ?? current.name ?? '').trim().slice(0, 80);
  if (!name) throw fail('Give the plan a name.');
  const price = Number(input.price ?? (current.priceCents ?? 0) / 100);
  const priceCents = Math.round(price * 100);
  if (!Number.isFinite(priceCents) || priceCents < 50 || priceCents > 100000) throw fail('Plan prices must be from $0.50 to $1,000.');
  const interval = INTERVALS.includes(input.interval) ? input.interval : current.interval || 'month';
  const intervalCount = Math.min(12, Math.max(1, Math.round(Number(input.intervalCount ?? current.intervalCount ?? 1)) || 1));
  const fulfillment = ['pickup', 'delivery', 'either'].includes(input.fulfillment) ? input.fulfillment : current.fulfillment || 'pickup';
  return {
    name,
    description: String(input.description ?? current.description ?? '').trim().slice(0, 500),
    includes: String(input.includes ?? current.includes ?? '').trim().slice(0, 500),
    priceCents,
    interval,
    intervalCount,
    fulfillment,
    createOrders: input.createOrders === undefined ? current.createOrders !== false : Boolean(input.createOrders),
    active: input.active === undefined ? current.active !== false : Boolean(input.active)
  };
}

function everyLabel(plan) {
  const unit = plan.intervalCount === 1 ? plan.interval : `${plan.intervalCount} ${plan.interval}s`;
  return `every ${unit}`;
}

// A plan keeps separate Stripe IDs for test and live mode (stripeIds.test / .live),
// so switching keys never reuses an ID the other mode can't see. Older plans saved
// their IDs at the top level; those count as test mode.
function stripeIdsFor(plan) {
  const mode = stripeMode();
  if (plan.stripeIds?.[mode]) return plan.stripeIds[mode];
  if (mode === 'test' && !plan.stripeIds?.test && plan.stripeProductId) {
    return { productId: plan.stripeProductId, priceId: plan.stripePriceId, priceFor: plan.stripePriceFor };
  }
  return {};
}

// Makes sure the plan has a Stripe product and a Stripe price for its current
// amount and interval. Stripe prices can't change, so a new one replaces the old.
async function syncPlan(plan) {
  const stripe = stripeOrNull();
  if (!stripe) return plans.update(plan._id, { stripeSync: 'Not connected' });
  const saved = stripeIdsFor(plan);
  let productId = saved.productId;
  if (!productId) {
    const product = await stripe.products.create({ name: plan.name, description: plan.description || undefined, metadata: { planId: String(plan._id) } });
    productId = product.id;
  } else {
    await stripe.products.update(productId, { name: plan.name, description: plan.description || '', active: plan.active });
  }
  let priceId = saved.priceId;
  const same = saved.priceFor === `${plan.priceCents}/${plan.interval}/${plan.intervalCount}`;
  if (!priceId || !same) {
    const price = await stripe.prices.create({
      product: productId,
      currency: 'usd',
      unit_amount: plan.priceCents,
      recurring: { interval: plan.interval, interval_count: plan.intervalCount },
      metadata: { planId: String(plan._id) }
    });
    if (priceId) await stripe.prices.update(priceId, { active: false });
    priceId = price.id;
  }
  const priceFor = `${plan.priceCents}/${plan.interval}/${plan.intervalCount}`;
  return plans.update(plan._id, {
    stripeIds: { ...(plan.stripeIds || {}), [stripeMode()]: { productId, priceId, priceFor } },
    stripeMode: stripeMode(),
    stripeProductId: productId,
    stripePriceId: priceId,
    stripePriceFor: priceFor,
    stripeSync: 'Synced',
    stripeSyncedAt: new Date().toISOString()
  });
}

async function createPlan(input, by) {
  const plan = await plans.insert({ ...cleanPlan(input), createdBy: by });
  try {
    return await syncPlan(plan);
  } catch (error) {
    return plans.update(plan._id, { stripeSync: `Error: ${error.message}`.slice(0, 200) });
  }
}

async function updatePlan(id, input) {
  const current = await plans.get(id);
  if (!current) throw fail('Plan not found.', 404);
  const plan = await plans.update(id, cleanPlan(input, current));
  // Existing subscribers keep their price; the new price is for new signups.
  try {
    return await syncPlan(plan);
  } catch (error) {
    return plans.update(id, { stripeSync: `Error: ${error.message}`.slice(0, 200) });
  }
}

async function listPlans() {
  const [all, everyone] = await Promise.all([plans.list(), subs.list()]);
  return all
    .map((plan) => ({
      ...plan,
      every: everyLabel(plan),
      price: plan.priceCents / 100,
      // Synced in the other mode only: show it needs syncing for the current keys.
      stripeSync: plan.stripeSync === 'Synced' && !stripeIdsFor(plan).priceId ? `Not synced (${stripeMode()} mode)` : plan.stripeSync,
      activeCount: everyone.filter((sub) => sub.planId === plan._id && ['active', 'past_due', 'paused'].includes(sub.status)).length
    }))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
}

function withLabels(sub) {
  return { ...sub, statusLabel: STATUS_LABELS[sub.status] || sub.status };
}

function addHistory(sub, text, by) {
  return [...(sub.history || []), { at: new Date().toISOString(), text, by }];
}

async function update(sub, changes, text, by) {
  return withLabels(await subs.update(sub._id, { ...changes, history: text ? addHistory(sub, text, by) : sub.history }));
}

// Staff add a customer to a plan; the customer finishes by paying through the signup link.
async function createSubscription(input, by) {
  const plan = await plans.get(String(input.planId || ''));
  if (!plan || plan.active === false) throw fail('Choose an active plan.');
  const email = auth.normalizeEmail(input.email);
  if (!auth.looksLikeEmail(email)) throw fail("Enter the customer's email. Stripe sends their receipts there.");
  const firstName = formatName(String(input.firstName || '').slice(0, 60));
  if (!firstName) throw fail("Enter the customer's first name.");
  const existing = (await subs.list()).find((sub) => sub.email === email && sub.planId === plan._id && sub.status !== 'canceled');
  if (existing) throw fail(`${firstName} already has a ${plan.name} subscription.`);
  const fulfillment = plan.fulfillment === 'either' ? (input.fulfillment === 'delivery' ? 'delivery' : 'pickup') : plan.fulfillment;
  const sub = await subs.insert({
    planId: plan._id,
    planName: plan.name,
    priceCents: plan.priceCents,
    interval: plan.interval,
    intervalCount: plan.intervalCount,
    email,
    firstName,
    lastName: formatName(String(input.lastName || '').slice(0, 60), { lastName: true }),
    phone: String(input.phone || '').trim().slice(0, 30),
    address: String(input.address || '').trim().slice(0, 200),
    fulfillment,
    notes: String(input.notes || '').trim().slice(0, 500),
    status: 'pending',
    signupToken: auth.newToken(),
    createdBy: by,
    history: [{ at: new Date().toISOString(), text: `Added to ${plan.name}`, by }]
  });
  return withLabels(sub);
}

const fromStripeStatus = (subscription) => {
  if (subscription.pause_collection) return 'paused';
  if (['active', 'trialing'].includes(subscription.status)) return 'active';
  if (['past_due', 'unpaid', 'incomplete'].includes(subscription.status)) return 'past_due';
  if (['canceled', 'incomplete_expired'].includes(subscription.status)) return 'canceled';
  return 'pending';
};

function stripeFields(subscription) {
  const periodEnd = subscription.current_period_end || subscription.items?.data?.[0]?.current_period_end;
  return {
    status: fromStripeStatus(subscription),
    stripeSubscriptionId: subscription.id,
    stripeCustomerId: typeof subscription.customer === 'string' ? subscription.customer : subscription.customer?.id,
    currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000).toISOString() : '',
    cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end)
  };
}

// Customer signup: a Stripe Checkout page for this plan.
async function checkoutUrl(sub, base) {
  const stripe = requireStripe();
  if (sub.status !== 'pending') throw fail('This subscription is already set up.');
  let plan = await plans.get(sub.planId);
  if (!plan) throw fail('This plan is no longer offered. Please contact the creamery.');
  if (!stripeIdsFor(plan).priceId) plan = await syncPlan(plan);
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer_email: sub.email,
    line_items: [{ price: stripeIdsFor(plan).priceId, quantity: 1 }],
    metadata: { subscriptionRecordId: String(sub._id) },
    subscription_data: { metadata: { subscriptionRecordId: String(sub._id), planId: String(plan._id) } },
    success_url: `${base}/subscribe/${sub.signupToken}?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/subscribe/${sub.signupToken}`
  });
  await subs.update(sub._id, { checkoutSessionId: session.id });
  return session.url;
}

// After Checkout: record the Stripe subscription and make the first order.
async function confirmSignup(sub, sessionId) {
  const stripe = stripeOrNull();
  if (!stripe || !sessionId || sub.status !== 'pending') return withLabels(sub);
  const session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ['subscription'] });
  if (session.metadata?.subscriptionRecordId !== String(sub._id) || !session.subscription) return withLabels(sub);
  const subscription = typeof session.subscription === 'string' ? await stripe.subscriptions.retrieve(session.subscription) : session.subscription;
  const updated = await update(sub, { ...stripeFields(subscription), startedAt: new Date().toISOString() }, 'Signed up and paid through Stripe', 'Customer');
  if (updated.status === 'active') await periodOrder(updated, { invoiceId: session.invoice, amountCents: session.amount_total });
  return updated;
}

// One order per paid billing period, so the kitchen sees it with everything else.
async function periodOrder(sub, { invoiceId, amountCents }) {
  const plan = await plans.get(sub.planId);
  if (plan && plan.createOrders === false) return null;
  const key = invoiceId ? String(typeof invoiceId === 'string' ? invoiceId : invoiceId.id) : `${sub._id}:${new Date().toISOString().slice(0, 7)}`;
  if ((sub.invoiceOrders || []).includes(key)) return null;
  const total = (amountCents ?? sub.priceCents) / 100;
  const order = await orders.create({
    customer: { firstName: sub.firstName, lastName: sub.lastName, fullName: `${sub.firstName} ${sub.lastName}`.trim(), email: sub.email, phone: sub.phone, address: sub.address },
    fulfillmentMethod: sub.fulfillment === 'delivery' ? 'delivery' : 'pickup',
    items: [{ productId: 'subscription', name: `Subscription: ${sub.planName}`, size: plan?.includes ? plan.includes.slice(0, 80) : undefined, quantity: 1, price: total }],
    subtotal: total,
    deliveryFee: 0,
    discounts: [],
    discountTotal: 0,
    total,
    source: 'subscription',
    subscriptionId: String(sub._id),
    paymentStatus: 'paid',
    paymentProvider: 'stripe',
    amountPaid: total,
    paidAt: new Date().toISOString(),
    status: 'Paid',
    statusHistory: [{ at: new Date().toISOString(), type: 'created', by: 'Stripe', status: 'Paid', text: `Subscription order (${sub.planName}). Choose a pickup or delivery time with the customer.` }]
  });
  await subs.update(sub._id, { invoiceOrders: [...(sub.invoiceOrders || []), key], lastOrderId: order._id });
  try {
    await require('./automation').fire('order.created', { order });
  } catch {
    // triggers never block billing
  }
  return order;
}

async function refresh(sub, by) {
  const stripe = requireStripe();
  if (!sub.stripeSubscriptionId) throw fail("This customer hasn't finished signing up yet.");
  const subscription = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId);
  const fields = stripeFields(subscription);
  return update(sub, fields, fields.status !== sub.status ? `Status from Stripe: ${STATUS_LABELS[fields.status]}` : '', by);
}

async function pause(sub, by) {
  const stripe = requireStripe();
  if (sub.status !== 'active' && sub.status !== 'past_due') throw fail('Only active subscriptions can be paused.');
  const subscription = await stripe.subscriptions.update(sub.stripeSubscriptionId, { pause_collection: { behavior: 'void' } });
  return update(sub, stripeFields(subscription), 'Paused (no charges until resumed)', by);
}

async function resume(sub, by) {
  const stripe = requireStripe();
  if (sub.status !== 'paused') throw fail("This subscription isn't paused.");
  const subscription = await stripe.subscriptions.update(sub.stripeSubscriptionId, { pause_collection: '' });
  return update(sub, stripeFields(subscription), 'Resumed', by);
}

async function cancel(sub, { now = false } = {}, by) {
  if (sub.status === 'canceled') throw fail('Already canceled.');
  if (!sub.stripeSubscriptionId) return update(sub, { status: 'canceled', signupToken: null }, 'Canceled before signup', by);
  const stripe = requireStripe();
  if (now) {
    const subscription = await stripe.subscriptions.cancel(sub.stripeSubscriptionId);
    return update(sub, { ...stripeFields(subscription), canceledAt: new Date().toISOString() }, 'Canceled now', by);
  }
  const subscription = await stripe.subscriptions.update(sub.stripeSubscriptionId, { cancel_at_period_end: true });
  return update(sub, stripeFields(subscription), 'Set to cancel at the end of this period', by);
}

async function undoCancel(sub, by) {
  const stripe = requireStripe();
  if (!sub.cancelAtPeriodEnd) throw fail("This subscription isn't set to cancel.");
  const subscription = await stripe.subscriptions.update(sub.stripeSubscriptionId, { cancel_at_period_end: false });
  return update(sub, stripeFields(subscription), 'Will keep renewing', by);
}

// A link where the customer updates their card or cancels (Stripe's customer portal).
async function portalUrl(sub, base) {
  const stripe = requireStripe();
  if (!sub.stripeCustomerId) throw fail("This customer hasn't finished signing up yet.");
  const session = await stripe.billingPortal.sessions.create({ customer: sub.stripeCustomerId, return_url: `${base}/` });
  return session.url;
}

// Stripe webhook events. Each one names the subscription it belongs to.
async function handleEvent(event) {
  const object = event.data?.object || {};
  const all = await subs.list();
  const find = (stripeSubscriptionId) => all.find((sub) => sub.stripeSubscriptionId === stripeSubscriptionId);
  if (event.type === 'checkout.session.completed' && object.mode === 'subscription') {
    const sub = all.find((entry) => String(entry._id) === object.metadata?.subscriptionRecordId);
    if (sub) await confirmSignup(sub, object.id);
    return;
  }
  if (event.type.startsWith('customer.subscription.')) {
    const sub = find(object.id);
    if (!sub) return;
    const fields = stripeFields(object);
    await update(sub, fields, fields.status !== sub.status ? `Stripe: ${STATUS_LABELS[fields.status]}` : '', 'Stripe');
    return;
  }
  if (event.type === 'invoice.paid' || event.type === 'invoice.payment_failed') {
    const subscriptionId = object.subscription || object.parent?.subscription_details?.subscription;
    const sub = subscriptionId && find(typeof subscriptionId === 'string' ? subscriptionId : subscriptionId.id);
    if (!sub) return;
    if (event.type === 'invoice.payment_failed') {
      await update(sub, { status: 'past_due' }, 'Payment failed. Stripe will retry; send them the card update link.', 'Stripe');
      return;
    }
    const fresh = sub.status === 'active' ? sub : await update(sub, { status: 'active' }, 'Payment received', 'Stripe');
    if (object.amount_paid > 0) await periodOrder(fresh, { invoiceId: object.id, amountCents: object.amount_paid });
  }
}

module.exports = {
  plans,
  subs,
  INTERVALS,
  STATUSES,
  STATUS_LABELS,
  cleanPlan,
  createPlan,
  updatePlan,
  syncPlan,
  listPlans,
  withLabels,
  createSubscription,
  checkoutUrl,
  confirmSignup,
  periodOrder,
  refresh,
  pause,
  resume,
  cancel,
  undoCancel,
  portalUrl,
  handleEvent,
  update,
  everyLabel
};
