const express = require('express');
const stores = require('../lib/stores');
const { requireAdmin } = require('../lib/adminAuth');

// Stores: public list for the site, and the back office's Stores section.
const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    res.status(error.status || (error.userFacing ? 400 : 500)).json({ error: error.message });
  }
};

const anyone = requireAdmin();
const managers = requireAdmin('owner', 'manager');

const publicRoutes = express.Router();

publicRoutes.get('/stores', handle(async (req, res) => {
  res.json({ stores: await stores.publicList() });
}));

// Checkout asks before charging the card, so a time outside the store's hours is caught first.
publicRoutes.post('/stores/check-pickup', handle(async (req, res) => {
  const storeDoc = await stores.forPickup(req.body?.storeId);
  stores.checkPickupTime(storeDoc, req.body?.pickupTime, { now: require('../lib/launch').now() });
  res.json({ ok: true, store: stores.publicStore(storeDoc) });
}));

const admin = express.Router();

admin.get('/stores', anyone, handle(async (req, res) => {
  res.json({ stores: await stores.list() });
}));

admin.post('/stores', managers, handle(async (req, res) => {
  res.status(201).json({ store: await stores.create(req.body || {}) });
}));

admin.patch('/stores/:id', managers, handle(async (req, res) => {
  res.json({ store: await stores.update(req.params.id, req.body || {}) });
}));

admin.delete('/stores/:id', managers, handle(async (req, res) => {
  await stores.remove(req.params.id);
  res.json({ ok: true });
}));

module.exports = { admin, publicRoutes };
