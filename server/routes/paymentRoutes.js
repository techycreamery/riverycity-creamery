const express = require('express');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const inMemoryOrders = require('../lib/inMemoryOrders');
const { getStripeClient } = require('../lib/stripe');
const {
  assertTotalMatches,
  createHttpError,
  normalizeOrderPayload,
  priceOrder
} = require('../lib/orderPayload');
const { recordUse } = require('../lib/discounts');
const { deliveryZones } = require('../lib/delivery');

const router = express.Router();
const { choices } = require('../lib/communicationSecurity');
const { notifyOrder } = require('../lib/communications');

function requireStripe() {
  const stripe = getStripeClient();

  if (!stripe) {
    throw createHttpError(
      503,
      'Stripe is not configured. Add STRIPE_SECRET_KEY on the server and try again.'
    );
  }

  return stripe;
}

// Stripe won't charge a card less than 50 cents (USD).
const STRIPE_MINIMUM_CENTS = 50;

function amountToCents(amount) {
  return Math.round(Number(amount) * 100);
}

async function findOrderByPaymentIntentId(paymentIntentId) {
  if (mongoose.connection.readyState === 1) {
    return Order.findOne({ paymentIntentId });
  }

  return inMemoryOrders.getOrderByPaymentIntentId(paymentIntentId);
}

function sendError(res, error) {
  const body = { error: error.message };
  if (error.code) body.code = error.code;
  if (error.total !== undefined) body.total = error.total;
  return res.status(error.statusCode || 500).json(body);
}

// Current server prices for a cart: items, delivery fee, discount code and total, so
// checkout can show (and send) the real total before payment. Needs no Stripe keys.
router.post('/price-cart', async (req, res) => {
  try {
    const priced = await priceOrder(req.body || {}, { requireDeliveryZip: false });
    return res.json({
      items: priced.items.map((item) => ({ price: item.price, quantity: item.quantity })),
      subtotal: priced.subtotal,
      deliveryZip: priced.deliveryZip,
      deliveryFee: priced.deliveryFee,
      needsDeliveryZip: priced.needsDeliveryZip,
      discountCode: priced.discountCode,
      discounts: priced.discounts,
      discountTotal: priced.discountTotal,
      total: priced.total,
      partyNight: priced.partyNight,
      deliveryOpen: priced.deliveryOpen,
      deliveryStartsOn: priced.deliveryStartsOn
    });
  } catch (error) {
    return sendError(res, error);
  }
});

// ZIP codes we deliver to and their fees.
router.get('/delivery-zones', (req, res) => res.json({ zones: deliveryZones() }));

router.post('/create-intent', async (req, res) => {
  try {
    const priced = await priceOrder(req.body || {});
    if (priced.partyNight) {
      return res.status(409).json({ error: "Tonight's party orders are paid later by payment link, not by card here.", code: 'PARTY_NIGHT' });
    }
    assertTotalMatches(priced.total, req.body?.total);
    const totalCents = amountToCents(priced.total);
    if (totalCents <= 0) {
      return res.status(409).json({ error: 'Nothing to pay: this order is free.', code: 'NO_PAYMENT_NEEDED' });
    }
    if (totalCents < STRIPE_MINIMUM_CENTS) {
      return res.status(400).json({ error: 'Card payments must be at least $0.50. Add an item or remove the discount code.', code: 'BELOW_CARD_MINIMUM' });
    }
    const stripe = requireStripe();

    const paymentIntent = await stripe.paymentIntents.create({
      amount: amountToCents(priced.total),
      currency: 'usd',
      payment_method_types: ['card'],
      receipt_email: req.body?.customer?.email || undefined,
      metadata: {
        source: req.body?.source || 'web',
        itemCount: String(priced.items.reduce((sum, item) => sum + item.quantity, 0)),
        ...(priced.discountCode ? { discountCode: priced.discountCode } : {}),
        ...(priced.deliveryZip ? { deliveryZip: priced.deliveryZip } : {})
      }
    });

    return res.json({
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id
    });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/confirm-order', async (req, res) => {
  try {
    const stripe = requireStripe();
    const paymentIntentId = String(req.body?.paymentIntentId || '').trim();

    if (!paymentIntentId) {
      throw createHttpError(400, 'paymentIntentId is required.');
    }

    const existingOrder = await findOrderByPaymentIntentId(paymentIntentId);

    if (existingOrder) {
      return res.json(existingOrder);
    }

    const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId, {
      expand: ['latest_charge']
    });

    if (paymentIntent.status !== 'succeeded') {
      throw createHttpError(
        400,
        `Payment is not complete. Stripe returned status "${paymentIntent.status}".`
      );
    }

    const { orderData, computedTotal } = await normalizeOrderPayload(req.body, { paid: true });
    const paidAmount = Number((paymentIntent.amount_received / 100).toFixed(2));

    if (amountToCents(computedTotal) !== paymentIntent.amount_received) {
      throw createHttpError(400, 'Paid amount does not match the order total.');
    }

    const charge = paymentIntent.latest_charge && typeof paymentIntent.latest_charge === 'object'
      ? paymentIntent.latest_charge
      : null;
    const cardDetails = charge?.payment_method_details?.card || {};
    // Apple Pay and Google Pay are cards to Stripe; the wallet says which.
    const WALLETS = { apple_pay: 'Apple Pay', google_pay: 'Google Pay', link: 'Link' };

    const saved = mongoose.connection.readyState === 1
      ? await new Order({
          ...orderData,
          communicationConsent: { ...choices(req.body.communicationPreferences), recordedAt: new Date().toISOString() },
          termsAcceptedAt: req.body.termsAccepted === true ? new Date().toISOString() : undefined,
          paymentTestMode: !paymentIntent.livemode,
          paymentProvider: 'stripe',
          paymentIntentId,
          paymentStatus: paymentIntent.status,
          status: paymentIntent.status === 'succeeded' ? 'Paid' : 'Pending',
          amountPaid: paidAmount,
          paymentMethodBrand: cardDetails.brand,
          paymentMethodLast4: cardDetails.last4,
          paymentWallet: WALLETS[cardDetails.wallet?.type] || undefined
        }).save()
      : inMemoryOrders.createOrder({
          ...orderData,
          communicationConsent: { ...choices(req.body.communicationPreferences), recordedAt: new Date().toISOString() },
          termsAcceptedAt: req.body.termsAccepted === true ? new Date().toISOString() : undefined,
          paymentTestMode: !paymentIntent.livemode,
          paymentProvider: 'stripe',
          paymentIntentId,
          paymentStatus: paymentIntent.status,
          status: paymentIntent.status === 'succeeded' ? 'Paid' : 'Pending',
          amountPaid: paidAmount,
          paymentMethodBrand: cardDetails.brand,
          paymentMethodLast4: cardDetails.last4,
          paymentWallet: WALLETS[cardDetails.wallet?.type] || undefined
        });

    // Before the confirmation goes out, so its "Manage your order" link works.
    await require('../lib/orders').keepCustomerAccount(saved);
    await require('../lib/automation').fire('order.created', { order: saved.toObject ? saved.toObject() : saved });

    if (orderData.discountCode) {
      await recordUse(orderData.discountCode).catch((error) => console.error('Could not record discount use:', error.message));
    }

    // Queue the confirmation and reminder now; the worker's scan is the fallback.
    notifyOrder(saved);

    return res.status(201).json(saved);
  } catch (error) {
    return sendError(res, error);
  }
});

// A discount code covers the whole order: there's nothing to charge, so the order
// is placed without Stripe (which can't take a $0 payment).
router.post('/free-order', async (req, res) => {
  try {
    const priced = await priceOrder(req.body || {});
    if (priced.partyNight) {
      return res.status(409).json({ error: "Tonight's party orders are saved with Save Order instead.", code: 'PARTY_NIGHT' });
    }
    assertTotalMatches(priced.total, req.body?.total);
    if (amountToCents(priced.total) !== 0) {
      throw createHttpError(400, 'This order has a balance to pay, so it needs a card.');
    }
    const { orderData, computedTotal } = await normalizeOrderPayload(req.body);
    if (amountToCents(computedTotal) !== 0) {
      throw createHttpError(400, 'This order has a balance to pay, so it needs a card.');
    }
    const data = {
      ...orderData,
      communicationConsent: { ...choices(req.body.communicationPreferences), recordedAt: new Date().toISOString() },
      termsAcceptedAt: req.body.termsAccepted === true ? new Date().toISOString() : undefined,
      paymentProvider: 'none',
      paymentStatus: 'paid',
      status: 'Paid',
      amountPaid: 0,
      paidAt: new Date().toISOString(),
      statusHistory: [{ at: new Date().toISOString(), type: 'payment', by: 'Customer', status: 'Paid', text: `No charge: ${orderData.discountCode ? `discount code ${orderData.discountCode} covered the total` : 'total was $0'}` }]
    };
    const saved = mongoose.connection.readyState === 1 ? await new Order(data).save() : inMemoryOrders.createOrder(data);
    const plain = saved.toObject ? saved.toObject() : saved;

    await require('../lib/orders').keepCustomerAccount(plain);
    await require('../lib/automation').fire('order.created', { order: plain });
    if (orderData.discountCode) {
      await recordUse(orderData.discountCode).catch((error) => console.error('Could not record discount use:', error.message));
    }
    notifyOrder(saved);
    return res.status(201).json(saved);
  } catch (error) {
    return sendError(res, error);
  }
});

module.exports = router;
