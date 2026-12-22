const orders = require('./orders');
const payments = require('./orderPayments');
const refunds = require('./refunds');
const { priceOrder, createHttpError } = require('./orderPayload');
const { formatName } = require('./names');

// Changing an order after it was placed: its items (builders included), and for
// staff also the customer, pickup or delivery, discounts and notes.
//
// Money: the new total is compared with what they've paid and kept.
// - More to pay: the order waits in Awaiting Payment until the rest is paid, so
//   it isn't made (Production leaves unpaid orders out unless told otherwise).
// - Less to pay: the difference goes back as a card refund or store credit.
//   Under $2 it is always store credit.

// Customers may change an order until the kitchen starts on it.
const CUSTOMER_EDITABLE = ['Pending', 'Awaiting Payment', 'Paid'];
const STAFF_LOCKED = ['Cancelled'];
// Under this, a refund is always store credit (not worth a card refund).
const CARD_REFUND_MINIMUM_CENTS = 200;

// How the customer asked for the change, when staff make it.
const CHANNELS = {
  phone: 'Phone call',
  email: 'Email',
  text: 'Text message',
  'in-person': 'In person',
  chat: 'Website chat',
  staff: 'Our decision',
  online: 'Customer edited online'
};

const cents = (value) => Math.round(Number(value || 0) * 100);
const dollars = (amountCents) => `$${(amountCents / 100).toFixed(2)}`;
const fail = (message, status = 400) => createHttpError(status, message);

const customerCanEdit = (order) => CUSTOMER_EDITABLE.includes(order.status || 'Pending');

function describeItem(item) {
  const what = [item.flavor, item.size].filter(Boolean).join(' ');
  return `${item.quantity} x ${what ? `${item.name === 'Prepacked' ? '' : `${item.name} `}${what}`.trim() : item.name}`;
}

// The staff-only adjustments an order already has, kept when a customer edits it.
function keptAdjustments(order) {
  const lines = order.discounts || [];
  const staffLine = lines.find((line) => String(line.label || '').startsWith('Staff discount'));
  return {
    waiveDeliveryFee: lines.some((line) => line.label === 'Delivery fee waived'),
    staffDiscount: staffLine
      ? { amount: Number(staffLine.amount) || 0, reason: String(staffLine.label).replace(/^Staff discount:?\s*/, '') }
      : undefined
  };
}

// Custom lines (added by staff) can't be made up by a customer: each one they
// send must be on the order already, with the same name and price.
function checkCustomLines(order, items) {
  const existing = (order.items || []).filter((item) => item.productId === 'custom').map((item) => `${item.name}|${cents(item.price)}`);
  for (const item of items) {
    if (item?.productId !== 'custom') continue;
    const key = `${String(item.name || '').trim()}|${cents(item.price)}`;
    const at = existing.indexOf(key);
    if (at === -1) throw fail('Only the creamery can add custom items. Call us to change that one.');
    existing.splice(at, 1);
  }
}

// What the order becomes. by: 'customer' sends only items and notes; 'staff' may
// send everything the new-order form has.
async function priceEdit(order, body = {}, { by = 'customer' } = {}) {
  const staff = by === 'staff';
  if (!Array.isArray(body.items) || !body.items.length) throw fail('An order needs at least one item. To cancel it, contact the creamery.');
  if (!staff) checkCustomLines(order, body.items);
  const fulfillmentMethod = staff && ['pickup', 'delivery'].includes(body.fulfillmentMethod) ? body.fulfillmentMethod : order.fulfillmentMethod || 'pickup';
  const kept = keptAdjustments(order);
  const pricingBody = {
    items: body.items,
    fulfillmentMethod,
    deliveryZip: staff && body.deliveryZip !== undefined ? body.deliveryZip : order.deliveryZip,
    discountCode: staff && body.discountCode !== undefined ? body.discountCode : order.discountCode,
    waiveDeliveryFee: staff && body.waiveDeliveryFee !== undefined ? body.waiveDeliveryFee === true : kept.waiveDeliveryFee,
    staffDiscount: staff && body.staffDiscount !== undefined ? body.staffDiscount : kept.staffDiscount,
    customer: { email: order.customer?.email, phone: order.customer?.phone }
  };
  // Priced as staff (custom lines, kept discounts, no launch-date rules); the
  // customer's custom lines were checked above.
  // Still priced at the order's own store.
  const priced = await priceOrder(pricingBody, { staff: true, paid: true, requireDeliveryZip: fulfillmentMethod === 'delivery', existingCode: order.discountCode, existingReferral: order.referral || null, orderId: order._id, placedAt: order.createdAt, storeId: order.storeId || '' });
  return { priced, fulfillmentMethod };
}

// The money side of a priced edit, for showing before saving.
function summarize(order, priced) {
  const oldTotal = cents(order.total);
  const newTotal = cents(priced.total);
  const paid = payments.netPaidCents(order);
  const refundable = refunds.refundableCents(order);
  const balance = newTotal - paid; // > 0 still to pay, < 0 overpaid
  const overpaid = balance < 0 ? Math.min(-balance, refundable) : 0;
  return {
    oldTotal: oldTotal / 100,
    newTotal: newTotal / 100,
    paid: paid / 100,
    amountDue: Math.max(0, balance) / 100,
    refundDue: overpaid / 100,
    cardRefundAllowed: overpaid >= CARD_REFUND_MINIMUM_CENTS && refunds.paidByCard(order) && overpaid <= refunds.cardRefundableCents(order),
    cardRefundMinimum: CARD_REFUND_MINIMUM_CENTS / 100
  };
}

function quoteFor(order, priced) {
  return {
    items: priced.items,
    subtotal: priced.subtotal,
    deliveryFee: priced.deliveryFee,
    deliveryZip: priced.deliveryZip,
    discountCode: priced.discountCode,
    discounts: priced.discounts,
    discountTotal: priced.discountTotal,
    total: priced.total,
    money: summarize(order, priced)
  };
}

// Staff may also change who it's for and when.
function staffChanges(order, body) {
  const changes = {};
  if (body.customer) {
    const clean = (value, max = 160) => String(value ?? '').trim().slice(0, max);
    const customer = { ...(order.customer || {}) };
    if (body.customer.firstName !== undefined) customer.firstName = formatName(clean(body.customer.firstName, 60));
    if (body.customer.lastName !== undefined) customer.lastName = formatName(clean(body.customer.lastName, 60), { lastName: true });
    if (body.customer.email !== undefined) customer.email = clean(body.customer.email).toLowerCase();
    if (body.customer.phone !== undefined) customer.phone = clean(body.customer.phone, 30);
    if (body.customer.address !== undefined) customer.address = clean(body.customer.address, 200);
    customer.fullName = `${customer.firstName || ''} ${customer.lastName || ''}`.trim() || customer.fullName;
    if (!customer.firstName) throw fail('The customer needs a first name.');
    changes.customer = customer;
  }
  if (body.pickupTime !== undefined) changes.pickupTime = String(body.pickupTime || '').slice(0, 40);
  if (body.storeId !== undefined && body.storeId) changes.storeId = String(body.storeId);
  if (body.storeName !== undefined && body.storeName) changes.storeName = String(body.storeName).slice(0, 120);
  if (body.deliveryWindow !== undefined) changes.deliveryWindow = String(body.deliveryWindow || '').slice(0, 120);
  return changes;
}

// Saves the edit and settles the money.
//   by: 'customer' or 'staff'; actor: who, for the history.
//   channel: how the customer asked (staff edits). reason: why (required from staff).
//   refundMethod: when it now costs less ('card', 'store-credit', or for staff
//     also cash, check, venmo, other, or 'later' to settle it by hand).
//   customerKey: for store credit.
//   expectedTotal: the total the person saw, so they aren't surprised.
async function applyEdit(order, body = {}, { by = 'customer', actor, customerKey = '' } = {}) {
  const staff = by === 'staff';
  if ((order.status || 'Pending') === 'Cancelled' || STAFF_LOCKED.includes(order.status)) throw fail('This order was cancelled, so it can no longer be changed.');
  if (!staff && !customerCanEdit(order)) throw fail("We've already started making this order, so it can't be changed online. Please call the creamery.");

  const reason = String(body.reason || '').trim().slice(0, 300);
  const channel = staff ? String(body.channel || '') : 'online';
  if (staff && !CHANNELS[channel]) throw fail('Say how the customer asked for the change.');
  if (staff && !reason) throw fail('Add a note saying why the order changed.');

  const { priced, fulfillmentMethod } = await priceEdit(order, body, { by });
  if (body.expectedTotal !== undefined && cents(body.expectedTotal) !== cents(priced.total)) {
    const error = fail('The total changed while you were editing. Check it and save again.', 409);
    error.code = 'PRICE_CHANGED';
    throw error;
  }
  if (fulfillmentMethod === 'delivery' && priced.needsDeliveryZip) throw fail('Add the delivery ZIP code.');

  const money = summarize(order, priced);
  const before = { items: order.items, total: order.total, fulfillmentMethod: order.fulfillmentMethod, pickupTime: order.pickupTime, deliveryWindow: order.deliveryWindow };

  const changes = {
    items: priced.items,
    subtotal: priced.subtotal,
    fulfillmentMethod,
    deliveryZip: priced.deliveryZip || undefined,
    deliveryFee: priced.deliveryFee,
    discountCode: priced.discountCode || undefined,
    ...(order.referral || priced.referral ? { referral: priced.referral } : {}),
    discounts: priced.discounts,
    discountTotal: priced.discountTotal,
    total: priced.total
  };
  if (body.notes !== undefined) changes.notes = String(body.notes || '').trim().slice(0, 500);
  if (staff) Object.assign(changes, staffChanges(order, body));
  if (fulfillmentMethod === 'delivery' && !(changes.customer || order.customer)?.address) throw fail('Delivery orders need an address.');

  // Payment state after the change.
  const dueCents = cents(money.amountDue);
  if (dueCents > 0) {
    changes.paymentStatus = cents(money.paid) > 0 ? 'partial' : order.paymentStatus === 'paid' ? 'unpaid' : order.paymentStatus || 'unpaid';
    if (['Pending', 'Paid'].includes(order.status || 'Pending')) changes.status = 'Awaiting Payment';
    // A Checkout session that was already paid mustn't be counted again for the new balance.
    if (order.checkoutSessionId) {
      changes.paidSessions = [...new Set([...(order.paidSessions || []), ...(order.paymentStatus === 'paid' ? [order.checkoutSessionId] : [])])];
      changes.checkoutSessionId = '';
    }
  } else if (order.paymentStatus !== 'paid' && (cents(money.paid) > 0 || cents(priced.total) === 0)) {
    // What they already paid now covers it.
    changes.paymentStatus = 'paid';
    changes.paidAt = order.paidAt || new Date().toISOString();
    if (['Pending', 'Awaiting Payment'].includes(order.status || 'Pending')) changes.status = 'Paid';
  }

  // Refund method, checked before anything is saved.
  const refundCents = cents(money.refundDue);
  let refundMethod = '';
  if (refundCents > 0) {
    refundMethod = String(body.refundMethod || '');
    if (refundCents < CARD_REFUND_MINIMUM_CENTS) refundMethod = 'store-credit';
    if (!staff && !['card', 'store-credit'].includes(refundMethod)) throw fail('Choose store credit or a refund to your card.');
    if (staff && refundMethod !== 'later' && !refunds.METHODS[refundMethod]) throw fail('Choose how to give back the difference.');
    if (refundMethod === 'card' && !refunds.paidByCard(order)) throw fail("This order wasn't paid by card online, so the difference can't go back to a card.");
    if (refundMethod === 'card' && refundCents > refunds.cardRefundableCents(order)) throw fail('Part of this order was paid with store credit, so the difference goes back as store credit.');
    if (refundMethod === 'store-credit' && !customerKey) throw fail('This customer has no email or phone number to hold store credit.');
  }

  const channelLabel = CHANNELS[channel];
  const delta = cents(priced.total) - cents(order.total);
  const totalText = delta ? `total ${dollars(cents(order.total))} → ${dollars(cents(priced.total))}` : 'total unchanged';
  const itemsText = priced.items.map(describeItem).join(', ');
  const text = staff
    ? `Order changed (${channelLabel}): ${reason}. Now ${itemsText}; ${totalText}`
    : `Customer changed the order online${reason ? ` (${reason})` : ''}. Now ${itemsText}; ${totalText}`;
  const edit = {
    at: new Date().toISOString(),
    by: actor || (staff ? 'Staff' : 'Customer'),
    channel,
    channelLabel,
    reason,
    before,
    after: { items: priced.items, total: priced.total, fulfillmentMethod, pickupTime: changes.pickupTime ?? order.pickupTime, deliveryWindow: changes.deliveryWindow ?? order.deliveryWindow },
    money: { ...money, refundMethod: refundMethod || undefined }
  };
  changes.edits = [...(order.edits || []), edit];

  let updated = await orders.updateWithHistory(order._id, changes, { type: 'edit', by: edit.by, status: changes.status, text });

  if (refundCents > 0 && refundMethod !== 'later') {
    updated = await refunds.refund(updated, {
      amountCents: refundCents,
      method: refundMethod,
      reason: `Order changed${reason ? `: ${reason}` : ''}`.slice(0, 200),
      by: edit.by,
      customerKey
    });
  }
  return { order: updated, money, refundMethod };
}

module.exports = { applyEdit, priceEdit, quoteFor, summarize, customerCanEdit, CHANNELS, CUSTOMER_EDITABLE, CARD_REFUND_MINIMUM_CENTS };
