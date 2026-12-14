const crypto = require('crypto');
const express = require('express');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const google = require('../lib/googleSignIn');
const Product = require('../models/Product');
const CustomerMessage = require('../models/CustomerMessage');
const Campaign = require('../models/Campaign');
const inMemoryOrders = require('../lib/inMemoryOrders');
const inMemoryAdminStore = require('../lib/inMemoryAdminStore');
const communications = require('../lib/communications');
const communicationStore = require('../lib/communicationStore');
const smsSchedule = require('../lib/smsSchedule');
const discounts = require('../lib/discounts');

const router = express.Router();

const { requireAdmin: requireRole } = require('../lib/adminAuth');
const staffUsers = require('../lib/staffUsers');

// Any signed-in back-office user. Owner/manager-only routes use requireRole('owner', 'manager').
const requireAdmin = requireRole();
const requireManager = requireRole('owner', 'manager');

// GET /api/admin/party-orders: tonight's party orders from the log file (survives restarts).
router.get('/party-orders', requireAdmin, (req, res) => {
  const orders = require('../lib/partyOrderLog').readAll().map((order) => ({
    _id: order._id,
    reference: String(order._id || '').slice(-6).toUpperCase(),
    createdAt: order.createdAt || order.savedAt,
    customer: {
      firstName: order.customer?.firstName,
      lastName: order.customer?.lastName,
      email: order.customer?.email,
      phone: order.customer?.phone,
      address: order.customer?.address
    },
    fulfillmentMethod: order.fulfillmentMethod,
    pickupTime: order.pickupTime,
    total: order.total,
    paymentStatus: order.paymentStatus,
    communication: order.communicationConsent || null
  }));
  res.json({ orders });
});

async function listOrders() {
  if (mongoose.connection.readyState === 1) {
    return Order.find().sort({ createdAt: -1 }).lean();
  }

  return inMemoryOrders.listOrders();
}

async function listProducts() {
  if (mongoose.connection.readyState === 1) {
    return Product.find().sort({ createdAt: -1 }).lean();
  }

  return inMemoryAdminStore.listProducts();
}

async function createProduct(data) {
  if (mongoose.connection.readyState === 1) {
    return new Product(data).save();
  }

  return inMemoryAdminStore.createProduct(data);
}

async function listMessages() {
  if (mongoose.connection.readyState === 1) {
    return CustomerMessage.find().sort({ createdAt: -1 }).lean();
  }

  return inMemoryAdminStore.listMessages();
}

async function createMessage(data) {
  if (mongoose.connection.readyState === 1) {
    return new CustomerMessage(data).save();
  }

  return inMemoryAdminStore.createMessage(data);
}

async function listCampaigns() {
  if (mongoose.connection.readyState === 1) {
    return Campaign.find().sort({ createdAt: -1 }).lean();
  }

  return inMemoryAdminStore.listCampaigns();
}

async function createCampaign(data) {
  if (mongoose.connection.readyState === 1) {
    return new Campaign(data).save();
  }

  return inMemoryAdminStore.createCampaign(data);
}

function buildCustomers(orders) {
  const byEmail = new Map();

  orders.forEach((order) => {
    const customer = order.customer || {
      firstName: order.firstName,
      lastName: order.lastName,
      fullName: order.customerName || `${order.firstName || ''} ${order.lastName || ''}`.trim(),
      email: order.email,
      phone: order.phone,
      address: order.address
    };
    const key = customer.email.toLowerCase();
    const existing = byEmail.get(key);
    const nextCount = (existing?.orderCount || 0) + 1;
    const nextSpend = (existing?.totalSpend || 0) + Number(order.total || 0);

    byEmail.set(key, {
      customerName: customer.fullName || `${customer.firstName} ${customer.lastName}`.trim(),
      customerEmail: customer.email,
      phone: customer.phone,
      orderCount: nextCount,
      totalSpend: Number(nextSpend.toFixed(2)),
      lastOrderAt: existing?.lastOrderAt && new Date(existing.lastOrderAt) > new Date(order.createdAt)
        ? existing.lastOrderAt
        : order.createdAt
    });
  });

  return Array.from(byEmail.values()).sort((a, b) => b.orderCount - a.orderCount);
}

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    const session = await staffUsers.login(email, password);
    if (!session) return res.status(401).json({ error: 'That email and password do not match an active user.' });
    return res.json(session);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

router.post('/google', async (req, res) => {
  try {
    const profile = await google.verify(req.body?.credential);
    google.checkStaffDomain(profile);
    const session = await staffUsers.googleLogin(profile);
    if (!session) return res.status(401).json({ error: `${profile.email} doesn't have a back-office login. Ask the owner to add you under Users.` });
    return res.json(session);
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message });
  }
});

router.get('/products', requireAdmin, async (req, res) => {
  try {
    const products = await listProducts();
    res.json({ products });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/products', requireManager, async (req, res) => {
  try {
    const { name, category, price, status, description } = req.body;

    if (!name || !category || Number(price) < 0) {
      return res.status(400).json({ error: 'Name, category, and valid price are required.' });
    }

    const product = await createProduct({
      name,
      category,
      price: Number(price),
      status: status || 'Active',
      description
    });

    res.status(201).json(product);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/campaigns', requireManager, async (req, res) => {
  try {
    const campaigns = await listCampaigns();
    res.json({ campaigns });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/campaigns', requireManager, async (req, res) => {
  try {
    const { name, channel, audience, scheduledFor, content, status } = req.body;

    if (!name || !audience || !content) {
      return res.status(400).json({ error: 'Campaign name, audience, and content are required.' });
    }

    const campaign = await createCampaign({
      name,
      channel: channel || 'Email',
      audience,
      scheduledFor,
      content,
      status: status || 'Draft'
    });

    res.status(201).json(campaign);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ---- SMS: status, log and marketing campaigns ----
const GSM = /^[A-Za-z0-9 \r\n@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà^{}\\[~\]|€]*$/;
function segments(text) {
  const gsm = GSM.test(text);
  const single = gsm ? 160 : 70;
  const multi = gsm ? 153 : 67;
  return { encoding: gsm ? 'GSM-7' : 'UCS-2', count: text.length <= single ? 1 : Math.ceil(text.length / multi) };
}
function maskPhone(phone) { return phone ? `•••${String(phone).slice(-4)}` : ''; }

router.get('/sms/status', requireManager, async (req, res) => {
  try {
    const audience = await communications.smsAudience();
    res.json({
      mode: communications.enabled() ? 'live' : 'dry-run',
      storage: communicationStore.current().name,
      notificationsEnabled: process.env.NOTIFICATIONS_ENABLED === 'true',
      senderConfigured: !!(process.env.TWILIO_ACCOUNT_SID && (process.env.TWILIO_MESSAGING_SERVICE_SID || process.env.TWILIO_FROM_NUMBER)),
      timeZone: smsSchedule.timeZone(),
      quietHours: smsSchedule.quietHours(),
      inQuietHours: smsSchedule.inQuietHours(),
      marketingAudience: audience.size
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/sms/messages', requireManager, async (req, res) => {
  try {
    const messages = await communicationStore.current().messages.list({}, 300);
    res.json({
      messages: messages
        .filter((message) => communications.SMS_KINDS.includes(message.kind))
        .slice(0, 100)
        .map((message) => ({
          _id: message._id, kind: message.kind, category: message.category, status: message.status,
          reason: message.reason, error: message.error, phone: maskPhone(message.phone), orderId: message.orderId,
          campaignId: message.campaignId, body: message.body, sendAfter: message.sendAfter,
          sentAt: message.sentAt, createdAt: message.createdAt
        }))
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST without confirm: true returns a preview (audience size, exact text, send time).
// With confirm: true it saves the campaign and queues one text per opted-in phone.
router.post('/sms/campaigns', requireManager, async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    const text = String(req.body?.text || '').trim();

    if (!name || name.length > 120 || !text || text.length > 300) {
      return res.status(400).json({ error: 'Campaign name (up to 120 characters) and message (up to 300 characters) are required.' });
    }

    const audience = await communications.smsAudience();
    const body = communications.smsBody({ kind: 'sms-marketing', text });
    const preview = {
      audience: audience.size,
      body,
      segments: segments(body),
      sendAfter: smsSchedule.nextAllowedTime(new Date()),
      mode: communications.enabled() ? 'live' : 'dry-run'
    };

    if (req.body?.confirm !== true) {
      return res.json({ preview });
    }

    if (!audience.size) {
      return res.status(400).json({ error: 'No customers have opted in to marketing texts yet.' });
    }

    const campaign = await createCampaign({
      name,
      channel: 'SMS',
      audience: `Opted-in SMS subscribers (${audience.size})`,
      scheduledFor: preview.sendAfter.toISOString(),
      content: text,
      status: preview.mode === 'live' ? 'Queued' : 'Queued (dry run)'
    });
    const result = await communications.queueSmsCampaign({ campaignId: campaign._id, text });

    res.status(201).json({ campaign, queued: result.queued, preview });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Discount codes
router.get('/discounts', requireManager, async (req, res) => {
  try {
    const codes = await discounts.listCodes();
    return res.json({ codes, options: discounts.discountOptions() });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

router.post('/discounts', requireManager, async (req, res) => {
  try {
    return res.status(201).json(await discounts.createCode(req.body || {}));
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message });
  }
});

router.patch('/discounts/:code', requireManager, async (req, res) => {
  try {
    return res.json(await discounts.updateCode(req.params.code, req.body || {}));
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message });
  }
});

module.exports = router;
