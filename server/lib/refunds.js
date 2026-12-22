const orders = require('./orders');
const storeCredit = require('./storeCredit');
const { getStripeClient } = require('./stripe');

// Refunding a paid order, in full or in part. The money can go back to the card
// (through Stripe, for orders paid online), be paid back by hand (cash, check,
// Venmo...), or be given as store credit.
const cents = (value) => Math.round(Number(value || 0) * 100);
const dollars = (amountCents) => `$${(amountCents / 100).toFixed(2)}`;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

const METHODS = {
  card: 'Back to their card',
  cash: 'Cash',
  check: 'Check',
  venmo: 'Venmo',
  'store-credit': 'Store credit',
  other: 'Other'
};

const paidCents = (order) => cents(order.amountPaid);
const refundedCents = (order) => (order.refunds || []).reduce((sum, refund) => sum + Number(refund.amountCents || 0), 0);
const refundableCents = (order) => Math.max(0, paidCents(order) - refundedCents(order));
const paidByCard = (order) => Boolean(order.paymentIntentId || order.checkoutSessionId);
// What can still go back to the card: what was paid, less any store credit used
// on the order and card refunds already made.
const cardRefundableCents = (order) => {
  if (!paidByCard(order)) return 0;
  const cardRefunded = (order.refunds || []).filter((refund) => refund.method === 'card').reduce((sum, refund) => sum + Number(refund.amountCents || 0), 0);
  return Math.max(0, paidCents(order) - cents(order.storeCreditUsed) - cardRefunded);
};

async function paymentIntentFor(order, stripe) {
  if (order.paymentIntentId) return order.paymentIntentId;
  if (order.checkoutSessionId) {
    const session = await stripe.checkout.sessions.retrieve(order.checkoutSessionId);
    const intent = session.payment_intent;
    return typeof intent === 'string' ? intent : intent?.id || '';
  }
  return '';
}

async function refund(order, { amountCents, method, reason, by, customerKey }) {
  if (!METHODS[method]) throw fail('Choose how to refund them.');
  const amount = Math.round(Number(amountCents));
  const available = refundableCents(order);
  if (!available) throw fail('There is nothing left to refund on this order.');
  if (!Number.isFinite(amount) || amount <= 0) throw fail('Enter the amount to refund.');
  if (amount > available) throw fail(`You can refund at most ${dollars(available)} on this order.`);
  const why = String(reason || '').trim().slice(0, 200);
  if (!why) throw fail('Add a reason for the refund.');

  const entry = { at: new Date().toISOString(), amountCents: amount, method, reason: why, by: by || 'Staff' };

  if (method === 'card') {
    if (!paidByCard(order)) throw fail("This order wasn't paid by card online. Choose how you paid them back instead.");
    const onCard = cardRefundableCents(order);
    if (amount > onCard) throw fail(`Only ${dollars(onCard)} can go back to their card; the rest was paid with store credit. Refund that part as store credit.`);
    const stripe = getStripeClient();
    if (!stripe) throw fail('Stripe is not set up, so card refunds are not available.', 503);
    const intent = await paymentIntentFor(order, stripe);
    if (!intent) throw fail("Couldn't find this order's card payment in Stripe. Refund it in the Stripe dashboard instead.");
    const result = await stripe.refunds.create(
      { payment_intent: intent, amount, reason: 'requested_by_customer', metadata: { orderId: String(order._id), reference: orders.reference(order) } },
      { idempotencyKey: `refund-${order._id}-${(order.refunds || []).length}-${amount}` }
    );
    entry.stripeRefundId = result.id;
    entry.stripeStatus = result.status;
  }

  if (method === 'store-credit') {
    const credit = await storeCredit.add(customerKey, {
      amountCents: amount,
      reason: `Refund for order #${orders.reference(order)}: ${why}`,
      by,
      orderId: order._id,
      reference: orders.reference(order)
    });
    entry.storeCreditId = credit._id;
  }

  const refunds = [...(order.refunds || []), entry];
  const total = refundedCents({ refunds });
  const refundStatus = total >= paidCents(order) ? 'refunded' : 'partial';
  const text = `${refundStatus === 'refunded' ? 'Refunded' : 'Partly refunded'} ${dollars(amount)} (${METHODS[method]}): ${why}`;
  const updated = await orders.updateWithHistory(order._id, { refunds, refundedAmount: total / 100, refundStatus }, { type: 'refund', by: entry.by, text });
  await require('./rewards').onOrderRefunded(updated);
  // Tells the customer (Message builder → Refund). It never fails the refund.
  await require('./messageTemplates').onRefund(updated || order, entry);
  return updated;
}

module.exports = { refund, METHODS, refundableCents, refundedCents, paidByCard, cardRefundableCents };
