// Subscriptions: back-office management (mounted at /api/admin), the customer's
// signup link (/api/subscribe/:token) and Stripe's webhook (/api/stripe/webhook).
const express = require('express');
const { formatName } = require('../lib/names');
const auth = require('../lib/auth');
const subscriptions = require('../lib/subscriptions');
const { getStripeClient } = require('../lib/stripe');
const { can, actorName } = require('../lib/adminAuth');

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (!error.status && !error.statusCode && !error.type) console.error('Subscription error:', error.message);
    res.status(error.status || error.statusCode || (error.type ? 502 : 500)).json({ error: error.message });
  }
};
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

// ---- Back office ----
const admin = express.Router();

async function getSub(id) {
  const sub = await subscriptions.subs.get(id);
  if (!sub) throw fail('Subscription not found.', 404);
  return sub;
}

admin.get('/subscriptions', can('customers.manage'), handle(async (req, res) => {
  const list = (await subscriptions.subs.list()).map(subscriptions.withLabels);
  list.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  res.json({
    subscriptions: list,
    plans: await subscriptions.listPlans(),
    statuses: subscriptions.STATUSES.map((value) => ({ value, label: subscriptions.STATUS_LABELS[value] })),
    stripeConnected: Boolean(getStripeClient()),
    webhookConnected: Boolean(process.env.STRIPE_WEBHOOK_SECRET)
  });
}));

admin.post('/subscription-plans', can('customers.manage'), handle(async (req, res) => {
  res.status(201).json({ plan: await subscriptions.createPlan(req.body || {}, actorName(req)) });
}));

admin.patch('/subscription-plans/:id', can('customers.manage'), handle(async (req, res) => {
  res.json({ plan: await subscriptions.updatePlan(req.params.id, req.body || {}) });
}));

admin.post('/subscription-plans/:id/sync', can('customers.manage'), handle(async (req, res) => {
  const plan = await subscriptions.plans.get(req.params.id);
  if (!plan) throw fail('Plan not found.', 404);
  if (!getStripeClient()) throw fail('Stripe is not connected yet. Add STRIPE_SECRET_KEY to the server settings.', 503);
  res.json({ plan: await subscriptions.syncPlan(plan) });
}));

admin.post('/subscriptions', can('customers.manage'), handle(async (req, res) => {
  const sub = await subscriptions.createSubscription(req.body || {}, actorName(req));
  res.status(201).json({ subscription: sub, ...signupMessage(sub, req) });
}));

function signupMessage(sub, req) {
  const link = `${auth.siteBase(req)}/subscribe/${sub.signupToken}`;
  const price = `$${(sub.priceCents / 100).toFixed(2)}`;
  const every = subscriptions.everyLabel(sub);
  return {
    link,
    message: {
      subject: `Your ${sub.planName} subscription`,
      body: `Hi ${sub.firstName}, here's the link to start your Steel Barrel Creamery ${sub.planName} subscription (${price} ${every}). You'll enter your card on a secure Stripe page: ${link}`
    }
  };
}

admin.post('/subscriptions/:id/signup-link', can('customers.manage'), handle(async (req, res) => {
  const sub = await getSub(req.params.id);
  if (sub.status !== 'pending' || !sub.signupToken) throw fail('This customer has already signed up.');
  res.json(signupMessage(sub, req));
}));

admin.post('/subscriptions/:id/card-link', can('customers.manage'), handle(async (req, res) => {
  const sub = await getSub(req.params.id);
  const link = await subscriptions.portalUrl(sub, auth.siteBase(req));
  res.json({
    link,
    message: {
      subject: 'Update your card for your Steel Barrel Creamery subscription',
      body: `Hi ${sub.firstName}, you can update your card, see receipts or cancel your ${sub.planName} subscription here: ${link} (the link works for a short time; ask us for a new one if it expires).`
    }
  });
}));

const actions = {
  refresh: (sub, req) => subscriptions.refresh(sub, actorName(req)),
  pause: (sub, req) => subscriptions.pause(sub, actorName(req)),
  resume: (sub, req) => subscriptions.resume(sub, actorName(req)),
  cancel: (sub, req) => subscriptions.cancel(sub, { now: req.body?.now === true }, actorName(req)),
  'undo-cancel': (sub, req) => subscriptions.undoCancel(sub, actorName(req))
};

admin.post('/subscriptions/:id/:action', can('customers.manage'), handle(async (req, res) => {
  const run = actions[req.params.action];
  if (!run) throw fail('Unknown action.', 404);
  res.json({ subscription: await run(await getSub(req.params.id), req) });
}));

admin.patch('/subscriptions/:id', can('customers.manage'), handle(async (req, res) => {
  const sub = await getSub(req.params.id);
  const changes = {};
  for (const key of ['firstName', 'lastName', 'phone', 'address', 'notes']) {
    if (req.body?.[key] !== undefined) changes[key] = String(req.body[key]).trim().slice(0, key === 'notes' ? 500 : 200);
  }
  if (changes.firstName !== undefined) changes.firstName = formatName(changes.firstName);
  if (changes.lastName !== undefined) changes.lastName = formatName(changes.lastName, { lastName: true });
  if (['pickup', 'delivery'].includes(req.body?.fulfillment)) changes.fulfillment = req.body.fulfillment;
  res.json({ subscription: await subscriptions.update(sub, changes, '', actorName(req)) });
}));

// ---- Customer signup link ----
const publicRoutes = express.Router();

async function subByToken(token) {
  const sub = token && token.length >= 20 ? (await subscriptions.subs.list()).find((entry) => entry.signupToken === token) : null;
  if (!sub) throw fail('This link is no longer valid. Please contact the creamery.', 404);
  return sub;
}

async function publicView(sub) {
  const plan = await subscriptions.plans.get(sub.planId);
  return {
    firstName: sub.firstName,
    planName: sub.planName,
    description: plan?.description || '',
    includes: plan?.includes || '',
    price: sub.priceCents / 100,
    every: subscriptions.everyLabel(sub),
    fulfillment: sub.fulfillment,
    status: sub.status,
    statusLabel: subscriptions.STATUS_LABELS[sub.status]
  };
}

publicRoutes.get('/subscribe/:token', handle(async (req, res) => {
  let sub = await subByToken(req.params.token);
  if (req.query.session_id) sub = await subscriptions.confirmSignup(sub, String(req.query.session_id));
  res.json({ subscription: await publicView(sub) });
}));

publicRoutes.post('/subscribe/:token/checkout', handle(async (req, res) => {
  const sub = await subByToken(req.params.token);
  if (sub.status === 'canceled') throw fail('This subscription was canceled. Please contact the creamery.');
  res.json({ url: await subscriptions.checkoutUrl(sub, auth.siteBase(req)) });
}));

// ---- Stripe webhook ----
// Set STRIPE_WEBHOOK_SECRET (from the Stripe dashboard's webhook endpoint) to turn
// this on. Without it, use "Refresh from Stripe" on a subscription.
publicRoutes.post('/stripe/webhook', async (req, res) => {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const stripe = getStripeClient();
  if (!secret || !stripe) return res.status(503).json({ error: 'Webhook not set up.' });
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.rawBody, req.headers['stripe-signature'], secret);
  } catch {
    return res.status(400).json({ error: 'Bad signature.' });
  }
  try {
    await subscriptions.handleEvent(event);
    await require('../lib/orderPayments').handleStripeEvent(event);
  } catch (error) {
    console.error('Stripe webhook failed:', error.message);
    return res.status(500).json({ error: 'Could not process the event.' });
  }
  return res.json({ received: true });
});

module.exports = { admin, publicRoutes };
