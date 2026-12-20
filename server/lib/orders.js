const mongoose = require('mongoose');
const Order = require('../models/Order');
const inMemoryOrders = require('./inMemoryOrders');

// One place for the back office to read and change orders, whether they live in
// MongoDB or in the local orders file.

// Workflow, in order. "Pending" and "In Progress" keep the values the staff tablet
// already uses; the admin shows them as "New" and "Making It".
const STATUSES = ['Pending', 'Awaiting Payment', 'Paid', 'In Progress', 'Ready', 'Out for Delivery', 'Completed', 'Cancelled'];
const STATUS_LABELS = {
  Pending: 'New',
  'Awaiting Payment': 'Awaiting Payment',
  Paid: 'Paid',
  'In Progress': 'Making It',
  Ready: 'Ready',
  'Out for Delivery': 'Out for Delivery',
  Completed: 'Completed',
  Cancelled: 'Cancelled'
};
const OPEN_STATUSES = STATUSES.filter((status) => !['Completed', 'Cancelled'].includes(status));

const useMongo = () => mongoose.connection.readyState === 1;
const plain = (order) => (order && order.toObject ? order.toObject() : order);

async function list() {
  if (useMongo()) return Order.find().sort({ createdAt: -1 }).lean();
  return inMemoryOrders.listOrders();
}

async function get(id) {
  if (useMongo()) {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    return Order.findById(id).lean();
  }
  return plain(inMemoryOrders.getOrderById(id));
}

async function findOne(field, value) {
  if (!value) return null;
  if (useMongo()) return Order.findOne({ [field]: value }).lean();
  return plain(inMemoryOrders.listOrders().find((order) => order[field] === value) || null);
}

async function update(id, changes) {
  if (useMongo()) return Order.findByIdAndUpdate(id, { $set: { ...changes, updatedAt: new Date() } }, { returnDocument: 'after' }).lean();
  return plain(inMemoryOrders.updateOrder(id, changes));
}

// Every customer gets an account behind the scenes, so they can sign in with a
// link later and see or change their orders. Routes that save an order themselves
// (website checkout, party night) call this too.
async function keepCustomerAccount(order) {
  try {
    await require('./customers').ensureForOrder(plain(order));
  } catch (error) {
    console.error('Could not keep a customer account for this order:', error.message);
  }
}

async function create(data) {
  const order = useMongo() ? plain(await new Order(data).save()) : plain(inMemoryOrders.createOrder(data));
  await keepCustomerAccount(order);
  return order;
}

// Applies changes and adds a line to the order's history.
async function updateWithHistory(id, changes, entry) {
  const order = await get(id);
  if (!order) return null;
  const previousStatus = order.status || 'Pending';
  const wasPaid = order.paymentStatus === 'paid';
  const history = [...(order.statusHistory || []), { at: new Date().toISOString(), ...entry }];
  const updated = await update(id, { ...changes, statusHistory: history });
  if (updated && changes.status && changes.status !== previousStatus) {
    await require('./inventory').onOrderStatus(updated, previousStatus, entry?.by || 'Order');
    await require('./rewards').onOrderStatus(updated, previousStatus);
    await require('./ratingRequests').onOrderStatus(updated, previousStatus);
    // Automatic customer messages from Marketing → Message builder (never throws).
    await require('./messageTemplates').onOrderEvent('order.status', updated, { previousStatus });
    await require('./automation').fire('order.status', { order: updated });
    // The customer's phone app, if they have it (never throws).
    await require('./push').orderStatusChanged(updated);
  }
  if (updated && changes.paymentStatus === 'paid' && !wasPaid) {
    require('./connections').dispatch('order.paid', { order: updated });
    await require('./notificationRules').handle('order.paid', { order: updated });
  }
  return updated;
}

async function setStatus(id, status, by) {
  if (!STATUSES.includes(status)) throw Object.assign(new Error('Choose a valid status.'), { status: 400 });
  const order = await get(id);
  if (!order) return null;
  if ((order.status || 'Pending') === status) return order;
  return updateWithHistory(id, { status }, { type: 'status', status, by: by || 'Staff', text: `Status: ${STATUS_LABELS[status]}` });
}

const reference = (order) => String(order._id).slice(-6).toUpperCase();

module.exports = { create, keepCustomerAccount, STATUSES, STATUS_LABELS, OPEN_STATUSES, list, get, findOne, update, updateWithHistory, setStatus, reference };
