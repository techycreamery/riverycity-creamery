const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const Order = require('../models/Order');
const inMemoryOrders = require('../lib/inMemoryOrders');
const { formatOrderForCustomer, lookupOrder } = require('../lib/orderLookup');
const { normalizeOrderPayload } = require('../lib/orderPayload');
const launch = require('../lib/launch');
const partyOrderLog = require('../lib/partyOrderLog');
const { choices } = require('../lib/communicationSecurity');

// POST /api/orders
// A paired kiosk (X-Device-Key) places its orders at its own store.
router.post('/', async (req, res) => {
  try {
    const kiosk = req.headers['x-device-key'] ? await require('../lib/devices').fromKey(String(req.headers['x-device-key'])) : null;
    if (req.headers['x-device-key'] && !kiosk) return res.status(401).json({ error: 'This kiosk isn’t paired, or was removed. Ask staff to pair it again.', unpaired: true });
    const body = kiosk ? { ...req.body, storeId: kiosk.storeId, fulfillmentMethod: 'pickup' } : req.body;
    const { orderData } = await normalizeOrderPayload(body, { counter: Boolean(kiosk) });
    if (kiosk) Object.assign(orderData, { source: 'kiosk', deviceId: kiosk._id });

    const saved = mongoose.connection.readyState === 1
      ? await new Order(orderData).save()
      : inMemoryOrders.createOrder(orderData);

    await require('../lib/orders').keepCustomerAccount(saved);
    await require('../lib/automation').fire('order.created', { order: saved.toObject ? saved.toObject() : saved });
    res.status(201).json(saved);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// POST /api/orders/party
// Ice cream party night: the order is saved with the party discount and no card payment.
// It is paid later by a payment link. Each order is also written to server/data/party-orders.jsonl.
router.post('/party', async (req, res) => {
  try {
    if (!launch.partyNightActive()) {
      return res.status(400).json({ error: 'Party orders are closed. Thanks for coming!' });
    }
    if (!['pickup', 'delivery'].includes(req.body?.fulfillmentMethod)) {
      return res.status(400).json({ error: 'Choose pickup or delivery.' });
    }
    if (req.body?.termsAccepted !== true) {
      return res.status(400).json({ error: 'Please agree to the Terms of Service and Privacy Policy.' });
    }

    const { orderData } = await normalizeOrderPayload(req.body);
    const record = {
      ...orderData,
      // The customer's email and text choices from checkout, kept for the mailing list.
      // Nothing is sent from party orders; the receipt shows on screen.
      communicationConsent: { ...choices(req.body.communicationPreferences), recordedAt: new Date().toISOString() },
      termsAcceptedAt: new Date().toISOString(),
      source: 'party-night',
      paymentStatus: 'pay-at-pickup',
      amountPaid: 0
    };
    const saved = mongoose.connection.readyState === 1
      ? (await new Order(record).save()).toObject()
      : inMemoryOrders.createOrder(record);

    partyOrderLog.append(saved);
    await require('../lib/orders').keepCustomerAccount(saved);
    await require('../lib/automation').fire('order.created', { order: saved });
    return res.status(201).json(saved);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message, code: err.code });
  }
});

// POST /api/orders/lookup
router.post('/lookup', async (req, res) => {
  try {
    const { orderId, reference, email, phone } = req.body || {};
    const hasIdLookup = String(orderId || '').trim() || String(reference || '').trim();
    const hasContactLookup = String(email || '').trim() && String(phone || '').trim();

    if (!hasIdLookup && !hasContactLookup) {
      return res.status(400).json({
        error: 'Provide an order ID, a 6-character reference, or both email and phone.'
      });
    }

    const order = await lookupOrder({ orderId, reference, email, phone });

    if (!order) {
      return res.status(404).json({
        error: 'We could not find an order with that information.'
      });
    }

    return res.json({ order: formatOrderForCustomer(order) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/orders/:id
router.get('/:id', async (req, res) => {
  try {
    const order = mongoose.connection.readyState === 1
      ? await Order.findById(req.params.id)
      : inMemoryOrders.getOrderById(req.params.id);

    if (order) res.json(order);
    else res.status(404).json({ message: 'Order not found' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
