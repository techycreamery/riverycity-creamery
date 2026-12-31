const express = require('express');
const stores = require('../lib/stores');
const territories = require('../lib/territories');
const staffUsers = require('../lib/staffUsers');
const { assignmentsOf } = require('../lib/access');
const { can, allows } = require('../lib/adminAuth');

// Stores: public list for the site, and the back office's Stores section.
const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    res.status(error.status || (error.userFacing ? 400 : 500)).json({ error: error.message });
  }
};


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
// Google Maps: keys, distances and delivery routes.
admin.use(require('./deliveryMapRoutes'));

admin.get('/stores', can(), handle(async (req, res) => {
  const [storeList, groups] = await Promise.all([stores.list(), territories.list()]);
  // Who works at each territory is for the people who manage them.
  const people = allows(req, 'territories.manage') ? await staffUsers.list() : [];
  res.json({
    stores: storeList.map((entry) => ({ ...entry, territoryId: groups.find((group) => (group.storeIds || []).includes(entry._id))?._id || '' })),
    territories: groups.map(({ _id, name, level, parentId, storeIds }) => ({
      _id, name, level: level || 'Territory', parentId: parentId || '', storeIds: storeIds || [],
      people: people.filter((user) => assignmentsOf(user).some((entry) => entry.place === `group:${_id}`)).map((user) => user.name || user.email)
    }))
  });
}));

// Every store is in a territory: body.territoryId, or body.newTerritory (a name) to
// start one. A new store starts with the Low at / Fill to levels of the store named in
// copyLevelsFrom (the home store when it's left out; '' for none).
admin.post('/stores', can('website.manage'), handle(async (req, res) => {
  const body = req.body || {};
  if (body.newTerritory && !allows(req, 'territories.manage')) return res.status(403).json({ error: 'Ask an owner to add the territory first.' });
  stores.check(body);
  const putIn = await territories.choose(body);
  const store = await stores.create(body);
  await putIn(store._id);
  const storeStock = require('../lib/storeStock');
  const from = body.copyLevelsFrom === undefined ? await storeStock.homeStoreId() : String(body.copyLevelsFrom || '');
  let levels = null;
  if (from && (await stores.get(from))) levels = await storeStock.copyLevels(from, store._id);
  res.status(201).json({ store, levels });
}));

// Copies another store's Low at / Fill to levels here. replace: also over levels set here.
admin.post('/stores/:id/copy-levels', can('website.manage'), handle(async (req, res) => {
  const [to, from] = await Promise.all([stores.get(req.params.id), stores.get(String(req.body?.fromStoreId || ''))]);
  if (!to) return res.status(404).json({ error: 'That store no longer exists.' });
  if (!from) return res.status(400).json({ error: 'Choose a store to copy from.' });
  if (from._id === to._id) return res.status(400).json({ error: 'Choose a different store to copy from.' });
  res.json({ levels: await require('../lib/storeStock').copyLevels(from._id, to._id, { replace: req.body?.replace === true }) });
}));

admin.patch('/stores/:id', can('website.manage'), handle(async (req, res) => {
  const body = req.body || {};
  const now = (await territories.ofStore(req.params.id))?._id || '';
  const moving = Boolean(body.newTerritory) || (body.territoryId !== undefined && body.territoryId !== now);
  let putIn = null;
  if (allows(req, 'territories.manage')) {
    if (moving || !now) putIn = await territories.choose(body);
  } else if (moving) return res.status(403).json({ error: 'Only people who manage territories can move a store to another one.' });
  const store = await stores.update(req.params.id, body);
  if (putIn) await putIn(store._id);
  res.json({ store });
}));

admin.delete('/stores/:id', can('website.manage'), handle(async (req, res) => {
  await stores.remove(req.params.id);
  res.json({ ok: true });
}));

// ---- Territories ----
admin.post('/territories', can('territories.manage'), handle(async (req, res) => {
  res.status(201).json({ territory: await territories.create(req.body || {}) });
}));

admin.patch('/territories/:id', can('territories.manage'), handle(async (req, res) => {
  res.json({ territory: await territories.update(req.params.id, req.body || {}) });
}));

admin.delete('/territories/:id', can('territories.manage'), handle(async (req, res) => {
  await territories.remove(req.params.id);
  res.json({ ok: true });
}));

module.exports = { admin, publicRoutes };
