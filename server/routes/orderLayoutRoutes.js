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
// With what auto-sort goes by, so the editor can show the order customers will see.
admin.get('/order-layout', managers, handle(async (req, res) => {
  res.json({ layout: await orderLayout.getLayout(), stats: await require('../lib/orderStats').getStats({ fresh: true }) });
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
  res.json({ layout: await orderLayout.liveLayout() });
}));

module.exports = { admin, publicRoutes };
