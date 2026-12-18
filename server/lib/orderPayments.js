const auth = require('./auth');
const orders = require('./orders');
const { getStripeClient } = require('./stripe');

// Payment and scheduling links for existing orders. Each link carries a random
// token saved on the order; the customer page reads the order by that token.

const cents = (value) => Math.round(Number(value || 0) * 100);

// What they've paid and kept: payments less any refunds (an edit that lowered
// the price may have refunded part of it).
function netPaidCents(order) {
  return Math.max(0, cents(order.amountPaid) - cents(order.refundedAmount));
}

function amountDueCents(order) {
  if (order.paymentStatus === 'paid') return 0;
  return Math.max(0, cents(order.total) - netPaidCents(order));
}

async function ensurePaymentLink(order, by) {
  if (order.paymentToken) return order;
  const changes = { paymentToken: auth.newToken(), paymentLinkCreatedAt: new Date().toISOString() };
  if ((order.status || 'Pending') === 'Pending') changes.status = 'Awaiting Payment';
  return orders.updateWithHistory(order._id, changes, { type: 'payment', by, text: 'Payment link created', status: changes.status });
}

async function ensureScheduleLink(order, by) {
  if (order.scheduleToken) return order;
  return orders.updateWithHistory(
    order._id,
    { scheduleToken: auth.newToken(), scheduleLinkCreatedAt: new Date().toISOString() },
    { type: 'schedule', by, text: 'Scheduling link created' }
  );
}

async function markPaid(order, { method, by, sessionId, amountCents }) {
  if (order.paymentStatus === 'paid') return order;
  // A Checkout session already counted (before an edit raised the price) isn't counted twice.
  if (sessionId && (order.paidSessions || []).includes(sessionId)) return order;
  const status = ['Pending', 'Awaiting Payment'].includes(order.status || 'Pending') ? 'Paid' : order.status;
  const changes = {
    paymentStatus: 'paid',
    amountPaid: (cents(order.amountPaid) + (amountCents !== undefined ? amountCents : amountDueCents(order))) / 100,
    paidAt: new Date().toISOString(),
    status
  };
  if (sessionId) {
    changes.checkoutSessionId = sessionId;
    changes.paidSessions = [...(order.paidSessions || []), sessionId];
    changes.paymentProvider = 'stripe';
  }
  return orders.updateWithHistory(order._id, changes, { type: 'payment', by, status, text: `Paid (${method})` });
}

function describeItems(order) {
  return (order.items || [])
    .map((item) => `${item.quantity} x ${[item.flavor, item.size].filter(Boolean).join(' ') || item.name}`)
    .join(', ')
    .slice(0, 480);
}

async function createCheckout(order, base) {
  const stripe = getStripeClient();
  if (!stripe) throw Object.assign(new Error('Online payment is not set up yet. Please contact the creamery.'), { status: 503 });
  const due = amountDueCents(order);
  if (due <= 0) throw Object.assign(new Error('This order is already paid.'), { status: 400 });
  const reference = orders.reference(order);
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer_email: order.customer?.email || undefined,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: 'usd',
          unit_amount: due,
          product_data: { name: `Steel Barrel Creamery order #${reference}`, description: describeItems(order) || undefined }
        }
      }
    ],
    metadata: { orderId: String(order._id), reference },
    payment_intent_data: { metadata: { orderId: String(order._id), reference } },
    success_url: `${base}/pay/${order.paymentToken}?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/pay/${order.paymentToken}`
  });
  await orders.update(order._id, { checkoutSessionId: session.id });
  return session.url;
}

// Asks Stripe whether a Checkout session for this order was paid, and records it.
async function confirmCheckout(order, sessionId) {
  const stripe = getStripeClient();
  if (!stripe || !sessionId) return { order, paid: order.paymentStatus === 'paid' };
  let session;
  try {
    session = await stripe.checkout.sessions.retrieve(sessionId);
  } catch (error) {
    // A session from the other mode (e.g. a test link after switching to live keys)
    // doesn't exist for these keys: treat it as not paid, and a new one is made.
    if (error?.code === 'resource_missing' || error?.statusCode === 404) return { order, paid: false };
    throw error;
  }
  if (session.metadata?.orderId !== String(order._id) || (order.paidSessions || []).includes(session.id)) return { order, paid: order.paymentStatus === 'paid' };
  if (session.payment_status === 'paid') {
    const updated = await markPaid(order, { method: 'card, online', by: 'Customer', sessionId: session.id, amountCents: session.amount_total });
    return { order: updated, paid: true };
  }
  return { order, paid: false };
}

async function checkPayment(order) {
  if (order.paymentStatus === 'paid') return { order, paid: true, note: 'Already paid.' };
  if (!order.checkoutSessionId) return { order, paid: false, note: "The customer hasn't started paying yet." };
  const result = await confirmCheckout(order, order.checkoutSessionId);
  return { ...result, note: result.paid ? 'Payment received.' : 'Not paid yet.' };
}

// Stripe webhook: a payment link was paid (even if the customer closed the tab
// before coming back to the site).
async function handleStripeEvent(event) {
  if (!['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) return false;
  const session = event.data?.object || {};
  if (session.mode !== 'payment' || session.payment_status !== 'paid' || !session.metadata?.orderId) return false;
  const order = await orders.get(session.metadata.orderId);
  if (!order || order.paymentStatus === 'paid' || (order.paidSessions || []).includes(session.id)) return false;
  await markPaid(order, { method: 'card, online', by: 'Stripe', sessionId: session.id, amountCents: session.amount_total });
  return true;
}

// Backup for a missed webhook: asks Stripe about every open payment link.
async function sweepUnpaid({ maxAgeDays = 45 } = {}) {
  if (!getStripeClient()) return 0;
  const cutoff = Date.now() - maxAgeDays * 86400000;
  const waiting = (await orders.list()).filter((order) =>
    order.checkoutSessionId && order.paymentStatus !== 'paid' && order.status !== 'Cancelled' &&
    new Date(order.paymentLinkCreatedAt || order.createdAt || 0).getTime() >= cutoff);
  let marked = 0;
  for (const order of waiting) {
    try {
      const result = await confirmCheckout(order, order.checkoutSessionId);
      if (result.paid) marked += 1;
    } catch (error) {
      console.error(`Payment check failed for order ${orders.reference(order)}:`, error.message);
    }
  }
  return marked;
}

function startPaymentChecks(everyMinutes = 5) {
  const run = () => sweepUnpaid()
    .then((marked) => { if (marked) console.log(`Payment check: ${marked} order(s) marked paid.`); })
    .catch((error) => console.error('Payment check failed:', error.message));
  setTimeout(run, 20000).unref();
  setInterval(run, everyMinutes * 60000).unref();
}

module.exports = { amountDueCents, netPaidCents, ensurePaymentLink, ensureScheduleLink, markPaid, createCheckout, confirmCheckout, checkPayment, handleStripeEvent, sweepUnpaid, startPaymentChecks };
