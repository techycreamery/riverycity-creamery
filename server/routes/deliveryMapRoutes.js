// Google Maps in the back office (mounted under /api/admin by storeRoutes): the
// keys, where an order or customer is, and delivery runs for a day.
const express = require('express');
const maps = require('../lib/deliveryMaps');
const orders = require('../lib/orders');
const stores = require('../lib/stores');
const places = require('../lib/places');
const { can, inScope, actorName } = require('../lib/adminAuth');
const { resolveDeliveryWindow } = require('./deliveryWindowsRoutes');
const { timeZone, localDay } = require('../lib/smsSchedule');

const router = express.Router();
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const handle = (fn) => (req, res) => fn(req, res).catch((error) => {
  if (!error.status) console.error('Delivery map error:', error.message);
  res.status(error.status || 500).json({ error: error.status ? error.message : 'Something went wrong. Try again.' });
});

// ---- Keys (Settings → Connections) ----
router.get('/maps/settings', can('connections.manage'), handle(async (req, res) => {
  const list = await stores.list();
  res.json({ maps: await maps.settings(), storesWithoutAddress: list.filter((entry) => entry.active !== false && !maps.storeAddress(entry)).map((entry) => entry.name) });
}));
router.put('/maps/settings', can('connections.manage'), handle(async (req, res) => {
  res.json({ maps: await maps.saveSettings(req.body || {}, actorName(req)) });
}));
router.delete('/maps/settings', can('connections.manage'), handle(async (req, res) => {
  res.json({ maps: await maps.removeSettings(actorName(req)) });
}));

// ---- One address ----
const storeIdOf = (req, order) => places.storeOfRecord(order, req.scope.defaultStoreId);

router.get('/maps/orders/:id', can('orders.view'), handle(async (req, res) => {
  const order = await orders.get(req.params.id);
  if (!order || !inScope(req, order)) throw fail("That order isn't in the store you're looking at.", 404);
  const storeDoc = await stores.get(storeIdOf(req, order));
  const address = order.fulfillmentMethod === 'delivery' ? maps.orderAddress(order, storeDoc) : '';
  if (!address) throw fail('This order has no delivery address.');
  res.json({ place: await maps.describe(storeDoc, address) });
}));

// A customer's address: measured from the store that delivers to its ZIP, else the
// store being looked at. Sent in the body so addresses stay out of request logs.
router.post('/maps/address', can('customers.manage'), handle(async (req, res) => {
  const address = String(req.body?.address || '').trim();
  if (!address) throw fail('There is no address to show.');
  const zip = (address.match(/\b\d{5}(?=(-\d{4})?$)/) || [''])[0];
  const quote = zip ? await require('../lib/delivery').deliveryQuote(zip).catch(() => null) : null;
  const storeId = quote?.storeId || (req.scope.storeIds.length === 1 ? req.scope.storeIds[0] : req.scope.defaultStoreId);
  res.json({ place: await maps.describe(await stores.get(storeId), address) });
}));

// ---- Delivery runs ----
const DONE = ['Completed', 'Cancelled'];

async function deliveriesHere(req) {
  return (await orders.list())
    .filter((order) => order.fulfillmentMethod === 'delivery' && order.status !== 'Cancelled' && inScope(req, order))
    // Labels carry no year: look from the day the order was placed.
    .map((order) => ({ order, window: resolveDeliveryWindow(order.deliveryWindow, order.createdAt ? new Date(order.createdAt) : new Date()) }));
}

router.get('/deliveries', can('orders.view'), handle(async (req, res) => {
  const all = await deliveriesHere(req);
  const now = localDay(require('../lib/launch').now(), 0, timeZone());
  const today = `${now.year}-${String(now.month).padStart(2, '0')}-${String(now.day).padStart(2, '0')}`;
  const counts = new Map();
  for (const { order, window } of all) {
    if (!window) continue;
    const entry = counts.get(window.day) || { day: window.day, total: 0, open: 0 };
    entry.total += 1;
    if (!DONE.includes(order.status)) entry.open += 1;
    counts.set(window.day, entry);
  }
  const days = [...counts.values()].sort((a, b) => a.day.localeCompare(b.day));
  const asked = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.day || '')) ? req.query.day : '';
  const next = days.find((entry) => entry.day >= today && entry.open);
  const day = asked || next?.day || today;

  // One run per store and window; deliveries with no time stay in their own list.
  const byStore = new Map((await stores.list()).map((entry) => [entry._id, entry]));
  const groups = new Map();
  const unscheduled = [];
  for (const { order, window } of all) {
    if (window ? window.day !== day : DONE.includes(order.status)) continue;
    const storeId = storeIdOf(req, order);
    const storeDoc = byStore.get(storeId);
    const address = maps.orderAddress(order, storeDoc);
    const stop = {
      id: String(order._id),
      reference: orders.reference(order),
      name: order.customer?.fullName || [order.customer?.firstName, order.customer?.lastName].filter(Boolean).join(' ') || 'Customer',
      phone: order.customer?.phone || '',
      address,
      status: order.status || 'Pending',
      statusLabel: orders.STATUS_LABELS[order.status || 'Pending'],
      done: DONE.includes(order.status),
      window: order.deliveryWindow || '',
      notes: order.notes || '',
      items: (order.items || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0),
      mapsUrl: address ? maps.mapsUrl(address) : ''
    };
    if (!window) {
      unscheduled.push(stop);
      continue;
    }
    const id = `${storeId}|${window.id}`;
    if (!groups.has(id)) groups.set(id, { id, storeId, storeName: storeDoc?.name || '', time: window.time, startsAt: window.startsAt, storeAddress: maps.storeAddress(storeDoc), stops: [] });
    groups.get(id).stops.push(stop);
  }
  const runs = [...groups.values()].sort((a, b) => a.startsAt - b.startsAt || a.storeName.localeCompare(b.storeName));
  let problem = null;
  for (const run of runs) {
    const measured = await maps.measure(byStore.get(run.storeId), run.stops.map((stop) => stop.address));
    run.home = measured.home;
    run.stops = run.stops.map((stop, index) => ({ ...stop, ...measured.results[index] }));
    problem = problem || measured.problem;
  }
  const { browserKey, hasServerKey } = await maps.settings();
  res.json({ day, today, days, runs, unscheduled, problem, browserKey, canRoute: hasServerKey, maxStops: maps.MAX_STOPS, multiStore: req.scope.storeIds.length > 1 });
}));

router.post('/deliveries/route', can('orders.view'), handle(async (req, res) => {
  const ids = [...new Set((Array.isArray(req.body?.orderIds) ? req.body.orderIds : []).map(String))];
  if (!ids.length) throw fail('Pick at least one delivery.');
  if (ids.length > maps.MAX_STOPS) throw fail(`A route can have up to ${maps.MAX_STOPS} stops. Untick some and make a second route.`);
  const found = [];
  for (const id of ids) {
    const order = await orders.get(id);
    if (!order || !inScope(req, order)) throw fail("One of those orders isn't in the store you're looking at. Refresh and try again.", 404);
    if (order.fulfillmentMethod !== 'delivery') throw fail(`Order #${orders.reference(order)} is for pickup.`);
    if (DONE.includes(order.status)) throw fail(`Order #${orders.reference(order)} is already ${order.status.toLowerCase()}. Refresh and try again.`);
    found.push(order);
  }
  const storeIds = [...new Set(found.map((order) => storeIdOf(req, order)))];
  if (storeIds.length > 1) throw fail('Those orders leave from different stores. Make a route for each store.');
  const storeDoc = await stores.get(storeIds[0]);
  const stops = found.map((order) => ({ id: String(order._id), reference: orders.reference(order), address: maps.orderAddress(order, storeDoc) }));
  res.json({ route: await maps.route(storeDoc, stops, { optimize: req.body?.optimize !== false }) });
}));

module.exports = router;
