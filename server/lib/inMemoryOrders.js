const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Orders when MongoDB isn't connected. They're also written to server/data/orders.json
// (not committed) so they survive a restart; under `node --test` they stay in memory.
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'orders.json');
const PERSIST = Boolean(process.env.DATA_DIR) || !process.env.NODE_TEST_CONTEXT;

function loadSaved() {
  if (!PERSIST) return [];
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return [];
  }
}

const orders = loadSaved();

function save() {
  if (!PERSIST) return;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(orders, null, 1));
    fs.renameSync(`${FILE}.tmp`, FILE);
  } catch (error) {
    console.error('Could not save orders file:', error.message);
  }
}

// Party-night orders were also written to their own log; bring in any that are
// missing (for example after a restart, before orders were saved to a file).
function importOrders(list) {
  let added = 0;
  for (const order of list) {
    if (order && order._id && !orders.some((entry) => entry._id === order._id)) {
      const { savedAt, ...rest } = order;
      orders.push(rest);
      added += 1;
    }
  }
  if (added) save();
  return added;
}

function createOrder(data) {
  const order = {
    ...data,
    _id: crypto.randomUUID(),
    status: data.status || 'Pending',
    createdAt: new Date()
  };

  orders.push(order);
  save();
  return order;
}

function getOrderById(id) {
  return orders.find((order) => order._id === id) || null;
}

function getOrderByPaymentIntentId(paymentIntentId) {
  return orders.find((order) => order.paymentIntentId === paymentIntentId) || null;
}

function findOrdersByEmail(email) {
  const normalizedEmail = String(email || '').trim().toLowerCase();

  if (!normalizedEmail) {
    return [];
  }

  return orders.filter(
    (order) => String(order.customer?.email || '').trim().toLowerCase() === normalizedEmail
  );
}

function listOrders() {
  return [...orders].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function updateOrderStatus(id, status) {
  const order = orders.find((entry) => entry._id === id);

  if (!order) {
    return null;
  }

  order.status = status;
  order.updatedAt = new Date();
  save();
  return order;
}

function updateOrder(id, changes) {
  const order = orders.find((entry) => entry._id === id);

  if (!order) {
    return null;
  }

  Object.assign(order, changes, { updatedAt: new Date() });
  save();
  return order;
}

module.exports = {
  importOrders,
  createOrder,
  updateOrder,
  getOrderById,
  getOrderByPaymentIntentId,
  findOrdersByEmail,
  listOrders,
  updateOrderStatus
};
