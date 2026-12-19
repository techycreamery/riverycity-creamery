// The order page's quick filters and product order: edited in the back office
// (owners and managers), read by the website at /api/menu/order-layout.
const express = require('express');
const orderLayout = require('../lib/orderLayout');
const { requireAdmin, actorName } = require('../lib/adminAuth');

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (!error.status) console.error('Order layout error:', error.message);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Something went wrong. Try again.' });
  }
};
const managers = requireAdmin('owner', 'manager');

const admin = express.Router();
admin.get('/order-layout', managers, handle(async (req, res) => {
  res.json({ layout: await orderLayout.getLayout() });
}));
admin.put('/order-layout', managers, handle(async (req, res) => {
  res.json({ layout: await orderLayout.saveLayout(req.body || {}, actorName(req)) });
}));
admin.delete('/order-layout', managers, handle(async (req, res) => {
  res.json({ layout: await orderLayout.resetLayout() });
}));

const publicRoutes = express.Router();
publicRoutes.get('/menu/order-layout', handle(async (req, res) => {
  res.set('Cache-Control', 'no-cache');
  const layout = await orderLayout.getLayout();
  res.json({ layout: layout ? { filters: layout.filters, all: layout.all, known: layout.known } : null });
}));

module.exports = { admin, publicRoutes };
