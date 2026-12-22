const express = require('express');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const inMemoryOrders = require('../lib/inMemoryOrders');
const { getStripeClient, cardOnlyPaymentParams } = require('../lib/stripe');
const {
  assertTotalMatches,
  createHttpError,
  normalizeOrderPayload,
  priceOrder
} = require('../lib/orderPayload');
const { recordUse } = require('../lib/discounts');
const { deliveryZones } = require('../lib/delivery');
const customerCredit = require('../lib/customerCredit');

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
    // A signed-in customer's store credit: what they have, and what comes off if they use it.
    const credit = priced.partyNight ? { customer: null, available: 0, applied: 0 } : await customerCredit.forCheckout(req, amountToCents(priced.total));
    return res.json({
      storeCredit: credit.customer ? { available: credit.available / 100, applied: credit.applied / 100 } : null,
      amountDue: (amountToCents(priced.total) - credit.applied) / 100,
      items: priced.items.map((item) => ({ price: item.price, quantity: item.quantity })),
      subtotal: priced.subtotal,
      deliveryZip: priced.deliveryZip,
      deliveryFee: priced.deliveryFee,
      needsDeliveryZip: priced.needsDeliveryZip,
      discountCode: priced.discountCode,
      fromFriend: Boolean(priced.referral),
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
router.get('/delivery-zones', async (req, res) => {
  try {
    res.json({ zones: await require('../lib/delivery').allDeliveryZones() });
  } catch {
    res.json({ zones: deliveryZones() });
  }
});

router.post('/create-intent', async (req, res) => {
  try {
    const priced = await priceOrder(req.body || {});
    if (priced.partyNight) {
      return res.status(409).json({ error: "Tonight's party orders are paid later by payment link, not by card here.", code: 'PARTY_NIGHT' });
    }
    assertTotalMatches(priced.total, req.body?.total);
    const credit = await customerCredit.forCheckout(req, amountToCents(priced.total));
    const totalCents = amountToCents(priced.total) - credit.applied;
    if (totalCents <= 0) {
      return res.status(409).json({ error: 'Nothing to pay: this order is covered.', code: 'NO_PAYMENT_NEEDED' });
    }
    if (totalCents < STRIPE_MINIMUM_CENTS) {
      return res.status(400).json({ error: 'Card payments must be at least $0.50. Add an item or remove the discount code.', code: 'BELOW_CARD_MINIMUM' });
    }
    const stripe = requireStripe();

    const paymentIntent = await stripe.paymentIntents.create({
      amount: totalCents,
      currency: 'usd',
      ...(await cardOnlyPaymentParams(stripe)),
      receipt_email: req.body?.customer?.email || undefined,
      metadata: {
        source: req.body?.source || 'web',
        itemCount: String(priced.items.reduce((sum, item) => sum + item.quantity, 0)),
        ...(priced.discountCode ? { discountCode: priced.discountCode } : {}),
        ...(priced.deliveryZip ? { deliveryZip: priced.deliveryZip } : {}),
        // Store credit is taken from the customer's balance once the card payment succeeds.
        ...(credit.applied ? { storeCreditCents: String(credit.applied), customerId: String(credit.customer._id) } : {})
      }
    });

    return res.json({
      storeCreditApplied: credit.applied / 100,
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id
    });
  } catch (error) {
    return sendError(res, error);
  }
});

// After a website order is saved: take the store credit it used. If the customer's
// balance changed in the meantime, the order keeps a balance to pay instead.
async function takeCreditFor(saved, customer, creditCents, cardDollars) {
  const ordersLib = require('../lib/orders');
  const plain = saved.toObject ? saved.toObject() : saved;
  const reference = ordersLib.reference(plain);
  try {
    if (!customer) throw new Error('Their account was not found.');
    await customerCredit.spend(customer, creditCents, { reason: `Used on order #${reference}`, orderId: plain._id, reference });
    const text = cardDollars > 0
      ? `Paid $${(creditCents / 100).toFixed(2)} with store credit and $${cardDollars.toFixed(2)} by card`
      : `Paid $${(creditCents / 100).toFixed(2)} with store credit`;
    const updated = await ordersLib.updateWithHistory(plain._id, {}, { type: 'payment', by: 'Customer', text });
    if (saved.set && updated) saved.set('statusHistory', updated.statusHistory);
  } catch (error) {
    console.error('Store credit could not be taken for order', reference, error.message);
    const owed = { amountPaid: cardDollars, storeCreditUsed: 0, paymentStatus: cardDollars > 0 ? 'partial' : 'unpaid', status: 'Awaiting Payment' };
    const updated = await ordersLib.updateWithHistory(plain._id, owed, {
      type: 'payment', by: 'System', status: 'Awaiting Payment',
      text: `Store credit of $${(creditCents / 100).toFixed(2)} could not be used (${error.message}); that amount is still due`
    });
    if (saved.set && updated) Object.entries(owed).forEach(([key, value]) => saved.set(key, value));
    else if (updated) Object.assign(saved, updated);
  }
}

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

    const creditCents = Number(paymentIntent.metadata?.storeCreditCents || 0);
    if (amountToCents(computedTotal) !== paymentIntent.amount_received + creditCents) {
      throw createHttpError(400, 'Paid amount does not match the order total.');
    }
    const creditCustomer = creditCents ? await customerCredit.byId(paymentIntent.metadata?.customerId) : null;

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
          amountPaid: paidAmount + creditCents / 100,
          storeCreditUsed: creditCents / 100,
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
          amountPaid: paidAmount + creditCents / 100,
          storeCreditUsed: creditCents / 100,
          paymentMethodBrand: cardDetails.brand,
          paymentMethodLast4: cardDetails.last4,
          paymentWallet: WALLETS[cardDetails.wallet?.type] || undefined
        });

    if (creditCents) await takeCreditFor(saved, creditCustomer, creditCents, paidAmount);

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
    // Covered by a discount code (total $0), or by the customer's store credit.
    const credit = await customerCredit.forCheckout(req, amountToCents(priced.total));
    if (amountToCents(priced.total) - credit.applied !== 0) {
      throw createHttpError(400, 'This order has a balance to pay, so it needs a card.');
    }
    const { orderData, computedTotal } = await normalizeOrderPayload(req.body);
    if (amountToCents(computedTotal) !== amountToCents(priced.total)) {
      throw createHttpError(400, 'This order has a balance to pay, so it needs a card.');
    }
    const creditCents = credit.applied;
    // Take the credit first, so it can't be spent twice; it goes back if saving fails.
    const taken = creditCents
      ? await customerCredit.spend(credit.customer, creditCents, { reason: 'Used on a website order' })
      : [];
    const data = {
      ...orderData,
      communicationConsent: { ...choices(req.body.communicationPreferences), recordedAt: new Date().toISOString() },
      termsAcceptedAt: req.body.termsAccepted === true ? new Date().toISOString() : undefined,
      paymentProvider: creditCents ? 'store credit' : 'none',
      paymentStatus: 'paid',
      status: 'Paid',
      amountPaid: creditCents / 100,
      storeCreditUsed: creditCents / 100,
      paidAt: new Date().toISOString(),
      statusHistory: [{
        at: new Date().toISOString(), type: 'payment', by: 'Customer', status: 'Paid',
        text: creditCents
          ? `Paid $${(creditCents / 100).toFixed(2)} with store credit`
          : `No charge: ${orderData.discountCode ? `discount code ${orderData.discountCode} covered the total` : 'total was $0'}`
      }]
    };
    let saved;
    try {
      saved = mongoose.connection.readyState === 1 ? await new Order(data).save() : inMemoryOrders.createOrder(data);
    } catch (error) {
      await customerCredit.giveBack(taken, 'Returned: the order could not be saved');
      throw error;
    }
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
