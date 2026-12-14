const crypto = require('crypto');
const express = require('express');
const ordersLib = require('../lib/orders');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const inMemoryOrders = require('../lib/inMemoryOrders');

const router = express.Router();

const STAFF_PIN = process.env.STAFF_PIN || '2468';
const STAFF_TOKEN_SECRET = process.env.STAFF_TOKEN_SECRET || 'river-city-staff-secret';

function signStaffToken(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', STAFF_TOKEN_SECRET)
    .update(encoded)
    .digest('base64url');

  return `${encoded}.${signature}`;
}

function verifyStaffToken(token) {
  const [encoded, signature] = String(token || '').split('.');

  if (!encoded || !signature) {
    return null;
  }

  const expected = crypto
    .createHmac('sha256', STAFF_TOKEN_SECRET)
    .update(encoded)
    .digest('base64url');

  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);

  // timingSafeEqual throws on different lengths, so check length first.
  if (signatureBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)) {
    return null;
  }

  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function requireStaff(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  const payload = verifyStaffToken(token);

  if (!payload || payload.role !== 'staff') {
    return res.status(401).json({ error: 'Unauthorized.' });
  }

  req.staff = payload;
  return next();
}

function formatOrderForStaff(order) {
  const customer = order.customer || {};
  const items = Array.isArray(order.items) ? order.items : [];

  return {
    _id: order._id,
    status: order.status || 'Pending',
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    customer: {
      fullName: customer.fullName || [customer.firstName, customer.lastName].filter(Boolean).join(' '),
      firstName: customer.firstName,
      lastName: customer.lastName
    },
    fulfillmentMethod: order.fulfillmentMethod || 'pickup',
    pickupTime: order.pickupTime || '',
    deliveryWindow: order.deliveryWindow || '',
    notes: order.notes || '',
    total: Number(order.total || 0),
    itemCount: items.reduce((sum, item) => sum + Number(item.quantity || 0), 0),
    items: items.map((item) => ({
      productId: item.productId,
      name: item.name,
      flavor: item.flavor,
      size: item.size,
      quantity: Number(item.quantity || 0),
      price: Number(item.price || 0),
      cakeBuild: item.cakeBuild,
      customizations: item.customizations
    }))
  };
}

async function listOrdersForQueue() {
  if (mongoose.connection.readyState === 1) {
    return Order.find({
      status: { $in: ordersLib.OPEN_STATUSES }
    })
      .sort({ createdAt: 1 })
      .lean();
  }

  return inMemoryOrders
    .listOrders()
    .filter((order) => ordersLib.OPEN_STATUSES.includes(order.status || 'Pending'))
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
}

async function updateOrderStatus(id, status) {
  // Also records the change in the order's history for the back office.
  return ordersLib.setStatus(id, status, 'Staff tablet');
}

router.post('/login', (req, res) => {
  const { pin, name } = req.body || {};

  if (String(pin || '') !== STAFF_PIN) {
    return res.status(401).json({ error: 'Invalid staff PIN.' });
  }

  const token = signStaffToken({
    role: 'staff',
    name: String(name || 'Steel Barrel Staff').trim() || 'Steel Barrel Staff',
    issuedAt: Date.now()
  });

  return res.json({
    token,
    staff: {
      name: String(name || 'Steel Barrel Staff').trim() || 'Steel Barrel Staff',
      role: 'staff'
    }
  });
});

router.get('/orders', requireStaff, async (req, res) => {
  try {
    const orders = await listOrdersForQueue();
    return res.json({ orders: orders.map(formatOrderForStaff) });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

router.patch('/orders/:id/status', requireStaff, async (req, res) => {
  try {
    const allowedStatuses = ordersLib.STATUSES;
    const nextStatus = String(req.body?.status || '').trim();

    if (!allowedStatuses.includes(nextStatus)) {
      return res.status(400).json({ error: 'Invalid status.' });
    }

    const order = await updateOrderStatus(req.params.id, nextStatus);

    if (!order) {
      return res.status(404).json({ error: 'Order not found.' });
    }

    return res.json({ order: formatOrderForStaff(order) });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

module.exports = router;
