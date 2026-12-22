const { quantityOf, unitPriceCents } = require('./pricing');
const { formatName, formatFullName } = require('./names');
const { deliveryFeeCents, deliveryQuote, normalizeZip, DeliveryError } = require('./delivery');
const discounts = require('./discounts');
const stores = require('./stores');
const launch = require('./launch');

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function normalizeCustomer(input = {}, body = {}) {
  const firstName = formatName(input.firstName || body.firstName);
  const lastName = formatName(input.lastName || body.lastName, { lastName: true });
  const fallback = input.fullName || body.customerName;
  return {
    firstName,
    lastName,
    fullName: `${firstName || ''} ${lastName || ''}`.trim() || (fallback ? formatFullName(fallback) : ''),
    email: input.email || body.email,
    phone: input.phone || body.phone,
    address: input.address || body.address
  };
}

const MAX_ITEMS = 50;

// Each item's price comes from the server's price list (lib/pricing.js). The
// price the browser or app sent is ignored, so an edited cart can't lower it.
// allowCustom: staff taking an order by phone or in person may add a "custom"
// line with their own name and price (a special request, a one-off cake).
const MAX_CUSTOM_PRICE = 5000;
function normalizeItems(items, { allowCustom = false } = {}) {
  if (!Array.isArray(items) || !items.length) {
    throw createHttpError(400, 'Order must include at least one item.');
  }

  if (items.length > MAX_ITEMS) {
    throw createHttpError(400, `Orders can include at most ${MAX_ITEMS} different items.`);
  }

  return items.map((item = {}) => {
    if (item.productId === 'custom') {
      if (!allowCustom) throw createHttpError(400, 'Unknown product: custom.');
      const name = String(item.name || '').trim().slice(0, 120);
      const cents = Math.round(Number(item.price) * 100);
      if (!name) throw createHttpError(400, 'Give each custom item a name.');
      if (!Number.isFinite(cents) || cents < 0 || cents > MAX_CUSTOM_PRICE * 100) {
        throw createHttpError(400, `Custom item prices must be from $0 to $${MAX_CUSTOM_PRICE}.`);
      }
      return { productId: 'custom', name, quantity: quantityOf(item.quantity), price: cents / 100 };
    }
    const normalized = {
      productId: item.productId,
      name: item.name,
      flavor: item.flavor,
      size: item.size,
      cakeBuild: item.cakeBuild,
      customizations: item.customizations,
      quantity: quantityOf(item.quantity)
    };
    normalized.price = unitPriceCents(normalized) / 100;
    return normalized;
  });
}

// Summed in cents so totals never pick up floating-point fractions of a cent.
function computeTotal(items) {
  const cents = items.reduce((sum, item) => sum + Math.round(item.price * 100) * item.quantity, 0);
  return cents / 100;
}

// The total the customer saw must match the server's, so nobody is charged an
// amount they weren't shown (for example after a price change).
function assertTotalMatches(computedTotal, requestedTotal) {
  if (Math.round(Number(requestedTotal) * 100) !== Math.round(computedTotal * 100)) {
    const error = createHttpError(409, 'Some prices in your cart have changed. Refresh the page to see the current total.');
    error.code = 'PRICE_CHANGED';
    error.total = computedTotal;
    throw error;
  }
}

// Prices a whole order: items, delivery fee by ZIP, and any discount code.
// requireDeliveryZip: false lets checkout preview a delivery order before the ZIP
// is typed (the fee is then left out and needsDeliveryZip is set).
// staff: an order taken in the back office (phone or in person). Custom lines,
// a staff discount and waiving the delivery fee are allowed; launch dates don't apply.
// existingCode: editing an order keeps the code it was placed with, even if the
// code has since expired or been used up (it was valid when they ordered).
// The order is priced at its store: the pickup store, the store that delivers to
// the ZIP, or `storeId` (an order taken in the back office). The result says which.
async function priceOrder(body = {}, options = {}) {
  const flavorPrices = require('./flavorPrices');
  await flavorPrices.ready();
  let quote = null;
  if (body.fulfillmentMethod === 'delivery' && normalizeZip(body.deliveryZip)) {
    try {
      quote = await deliveryQuote(body.deliveryZip);
    } catch (error) {
      quote = { error };
    }
  }
  const wanted = options.storeId || (body.fulfillmentMethod === 'delivery' ? quote?.storeId : body.storeId);
  const storeId = flavorPrices.knownStore(wanted);
  const soldAt = storeId || (await require('./storeStock').homeStoreId());
  const priced = await flavorPrices.withStore(storeId, () => priceAt(body, { ...options, soldAt }, quote));
  return { ...priced, storeId: soldAt };
}

async function priceAt(body, { requireDeliveryZip = true, paid = false, staff = false, existingCode = '', existingReferral = null, orderId = '', placedAt = null, soldAt = '' } = {}, quote = null) {
  const items = normalizeItems(body.items, { allowCustom: staff });
  const at = launch.now();
  // Party night: no card payments, so a paid order is never priced as a party order.
  const partyNight = !paid && !staff && launch.partyNightActive(at);
  // Party orders may choose delivery; they are delivered from launch.DELIVERY_STARTS_AT.
  const deliveryOpen = staff || launch.deliveryOpen(at) || partyNight;
  const subtotalCents = items.reduce((sum, item) => sum + Math.round(item.price * 100) * item.quantity, 0);

  let deliveryZip = '';
  let feeCents = 0;
  let needsDeliveryZip = false;
  if (body.fulfillmentMethod === 'delivery') {
    if (!deliveryOpen && !paid) {
      throw new DeliveryError(`Delivery starts ${launch.DELIVERY_STARTS_LABEL}. Choose pickup for now.`, 'DELIVERY_CLOSED');
    }
    deliveryZip = normalizeZip(body.deliveryZip);
    if (!deliveryZip && !requireDeliveryZip && !String(body.deliveryZip || '').trim()) {
      needsDeliveryZip = true;
    } else {
      if (quote?.error) throw quote.error;
      feeCents = quote ? quote.cents : deliveryFeeCents(body.deliveryZip);
    }
  }
  const feeWaived = staff && body.waiveDeliveryFee === true && feeCents > 0;

  let discountCode = '';
  let discountLines = [];
  let discountCents = 0;
  let referral = null;
  const requestedCode = String(body.discountCode || '').trim().toUpperCase();
  const keptCode = Boolean(requestedCode) && requestedCode === String(existingCode || '').trim().toUpperCase();
  if ((partyNight || keptCode) && requestedCode === launch.PARTY_NIGHT.code) {
    // Tonight's party code: a percent off the whole order.
    discountCode = launch.PARTY_NIGHT.code;
    const orderOff = Math.round((subtotalCents * launch.PARTY_NIGHT.percentOff) / 100);
    discountLines = [{ label: launch.PARTY_NIGHT.label, amount: orderOff }];
    if (feeCents) discountLines.push({ label: launch.PARTY_NIGHT.deliveryLabel, amount: feeCents });
    discountCents = orderOff + feeCents;
  } else if (requestedCode) {
    const definition = await discounts.findCode(requestedCode);
    // Not a discount code: maybe a friend's referral code.
    const fromFriend = definition ? null : await require('./referrals').forPricing({
      code: requestedCode, kept: keptCode, existing: existingReferral, paid: paid && !staff,
      chargedCents: Math.round(Number(body.total) * 100), feeCents, subtotalCents,
      email: body.customer?.email || body.email, phone: body.customer?.phone || body.phone, storeId: soldAt, orderId, placedAt
    });
    if (fromFriend) {
      discountCode = fromFriend.code;
      discountLines = fromFriend.lines;
      discountCents = fromFriend.cents;
      referral = { code: fromFriend.code, benefit: fromFriend.benefit };
    } else if (!definition && keptCode) {
      // The code was deleted since: the order simply loses it.
    } else {
      if (!definition) throw new discounts.DiscountError("That code isn't valid.");
      if (!keptCode) discounts.assertUsable(definition, { email: body.customer?.email || body.email, phone: body.customer?.phone || body.phone, subtotalCents, paid });
      const result = discounts.calculateDiscount(definition, items, feeCents);
      // A delivery-only code on a pickup order is kept (it may apply once delivery is chosen).
      const deliveryOnly = definition.benefits.every((benefit) => benefit.target === 'delivery');
      if (!result.totalCents && !keptCode && !(deliveryOnly && body.fulfillmentMethod !== 'delivery')) {
        throw new discounts.DiscountError("That code doesn't apply to anything in your cart.");
      }
      discountCode = definition.code;
      discountLines = result.lines;
      discountCents = result.totalCents;
    }
  }

  if (feeWaived) {
    discountLines.push({ label: 'Delivery fee waived', amount: feeCents });
    discountCents += feeCents;
  }
  // A staff discount: dollars off, never more than what's left.
  if (staff && body.staffDiscount && Number(body.staffDiscount.amount) > 0) {
    const left = subtotalCents + feeCents - discountCents;
    const off = Math.min(left, Math.round(Number(body.staffDiscount.amount) * 100));
    if (!Number.isFinite(off)) throw createHttpError(400, 'Enter the discount in dollars.');
    const reason = String(body.staffDiscount.reason || '').trim().slice(0, 80);
    discountLines.push({ label: reason ? `Staff discount: ${reason}` : 'Staff discount', amount: off });
    discountCents += off;
  }

  const totalCents = subtotalCents + feeCents - discountCents;
  return {
    items,
    subtotal: subtotalCents / 100,
    deliveryZip,
    deliveryFee: feeCents / 100,
    needsDeliveryZip,
    discountCode,
    referral,
    discounts: discountLines.map((line) => ({ label: line.label, amount: line.amount / 100 })),
    discountTotal: discountCents / 100,
    total: totalCents / 100,
    partyNight,
    deliveryOpen,
    deliveryStartsOn: launch.DELIVERY_STARTS_LABEL
  };
}

// counter: an order placed at the store's own kiosk (now, at the counter), so no pickup time is checked.
async function normalizeOrderPayload(body = {}, { paid = false, counter = false } = {}) {
  const {
    customer,
    fulfillmentMethod,
    pickupTime,
    deliveryWindow,
    notes,
    total
  } = body;

  // Pickup: the time has to be one the chosen store is open. A paid order has already been
  // charged (checkout checks first, see /api/stores/check-pickup), so it is saved either way.
  let pickupStore = null;
  if (fulfillmentMethod === 'pickup') {
    pickupStore = await stores.forPickup(body.storeId);
    if (!paid && !counter && pickupTime) stores.checkPickupTime(pickupStore, pickupTime, { now: launch.now() });
  }

  const normalizedCustomer = normalizeCustomer(customer, body);

  if (
    !normalizedCustomer.firstName ||
    !normalizedCustomer.lastName ||
    !normalizedCustomer.email ||
    !normalizedCustomer.phone
  ) {
    throw createHttpError(400, 'First name, last name, email, and phone are required.');
  }

  if (fulfillmentMethod === 'delivery' && !normalizedCustomer.address) {
    throw createHttpError(400, 'Delivery orders require an address.');
  }

  if (fulfillmentMethod === 'delivery' && !deliveryWindow) {
    throw createHttpError(400, 'Delivery orders require a delivery window.');
  }

  const priced = await priceOrder({ ...body, customer: normalizedCustomer }, { paid });
  assertTotalMatches(priced.total, total);

  return {
    orderData: {
      customer: normalizedCustomer,
      fulfillmentMethod,
      pickupTime,
      // Pickup: the chosen store. Delivery: the store that delivers to the ZIP.
      ...(await (async () => {
        const chosen = pickupStore || (await stores.list()).find((entry) => entry._id === priced.storeId);
        return { storeId: chosen?._id, storeName: chosen?.name };
      })()),
      deliveryWindow,
      deliveryZip: priced.deliveryZip || undefined,
      notes,
      items: priced.items,
      subtotal: priced.subtotal,
      deliveryFee: priced.deliveryFee,
      discountCode: priced.discountCode || undefined,
      referral: priced.referral || undefined,
      discounts: priced.discounts,
      discountTotal: priced.discountTotal,
      total: priced.total
    },
    computedTotal: priced.total,
    partyNight: priced.partyNight
  };
}

module.exports = {
  assertTotalMatches,
  computeTotal,
  createHttpError,
  normalizeCustomer,
  normalizeItems,
  normalizeOrderPayload,
  priceOrder
};
