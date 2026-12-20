const crypto = require('crypto');
const express = require('express');
const ordersLib = require('../lib/orders');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const inMemoryOrders = require('../lib/inMemoryOrders');

const devices = require('../lib/devices');
const places = require('../lib/places');

const router = express.Router();

// The kitchen tablet. A paired tablet (lib/devices.js) signs people in with
// their own PIN and shows only its store's orders. The old shared PIN below
// still works until an owner turns it off under Devices; it sees the home store.
const STAFF_PIN = process.env.STAFF_PIN || '2468';
const STAFF_TOKEN_SECRET = process.env.STAFF_TOKEN_SECRET || process.env.ADMIN_TOKEN_SECRET || 'river-city-staff-secret';
const deviceKeyOf = (req) => String(req.headers['x-device-key'] || '');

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

async function requireStaff(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const session = await devices.fromStaffToken(token);
    if (session) {
      req.staff = session;
      return next();
    }
    const payload = verifyStaffToken(token);
    if (!payload || payload.role !== 'staff' || !(await devices.sharedPinAllowed())) {
      return res.status(401).json({ error: 'Please sign in again.' });
    }
    req.staff = { name: payload.name, storeId: (await places.load()).defaultStoreId, canMove: true, shared: true };
    return next();
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

// Pairing: the tablet or kiosk enters the code from the back office (Devices).
router.post('/pair', async (req, res) => {
  try {
    res.json(await devices.pair(req.body?.code));
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

// The paired device, its store and who can sign in on it.
router.get('/device', async (req, res) => {
  try {
    const device = await devices.fromKey(deviceKeyOf(req));
    if (!device) return res.status(401).json({ error: 'This device isn’t paired, or was removed. Pair it again.', unpaired: true });
    const info = (await devices.list([device.storeId])).find((entry) => entry.id === device._id);
    res.json({ device: info, staff: device.kind === 'tablet' ? await devices.staffAt(device) : [] });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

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

async function listOrdersForQueue(storeId) {
  const defaultStoreId = (await places.load()).defaultStoreId;
  const atStore = (order) => !storeId || places.storeOfRecord(order, defaultStoreId) === storeId;
  return (await openOrders()).filter(atStore);
}

async function openOrders() {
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

async function updateOrderStatus(id, status, who) {
  // Also records the change in the order's history for the back office.
  return ordersLib.setStatus(id, status, who);
}

router.post('/login', async (req, res) => {
  const { pin, name, userId } = req.body || {};

  const deviceKey = deviceKeyOf(req);
  if (deviceKey) {
    try {
      const device = await devices.fromKey(deviceKey);
      if (!device || device.kind !== 'tablet') return res.status(401).json({ error: 'This tablet isn’t paired, or was removed. Pair it again.', unpaired: true });
      return res.json(await devices.pinLogin(device, String(userId || ''), pin));
    } catch (error) {
      return res.status(error.status || 500).json({ error: error.message });
    }
  }

  if (!(await devices.sharedPinAllowed())) {
    return res.status(401).json({ error: 'The shared PIN is turned off. Pair this tablet in the back office under Devices.' });
  }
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
    const orders = await listOrdersForQueue(req.staff.storeId);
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

    if (!req.staff.canMove) {
      return res.status(403).json({ error: 'You can see orders here but not move them. Ask a manager.' });
    }
    const queued = (await listOrdersForQueue(req.staff.storeId)).some((entry) => String(entry._id) === String(req.params.id));
    if (!queued) {
      return res.status(404).json({ error: 'Order not found.' });
    }

    const order = await updateOrderStatus(req.params.id, nextStatus, req.staff.shared ? 'Staff tablet' : `${req.staff.name} (kitchen tablet)`);

    if (!order) {
      return res.status(404).json({ error: 'Order not found.' });
    }

    return res.json({ order: formatOrderForStaff(order) });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

module.exports = router;
