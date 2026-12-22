// Google Maps for deliveries: keys, distances, the best route, runs by day, and who
// may see them. Google is a stand-in; nothing leaves this machine.
// Run: node --test scripts/delivery-maps.test.cjs
process.env.STEEL_BARREL_CLOCK = '2026-12-21T10:00:00-07:00';
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-maps-'));
process.env.MONGODB_URI = '';
process.env.NOTIFICATIONS_ENABLED = '';
process.env.ADMIN_EMAIL = 'test-owner@example.invalid';
process.env.ADMIN_PASSWORD = `test-${crypto.randomBytes(8).toString('hex')}`;
process.env.ADMIN_TOKEN_SECRET = crypto.randomBytes(24).toString('hex');

const express = require('express');
const maps = require('../lib/deliveryMaps');
const stores = require('../lib/stores');
const orders = require('../lib/orders');
const store = require('../lib/store');
const staffUsers = require('../lib/staffUsers');

const SERVER_KEY = 'fake-server-key-0000000001';
const BROWSER_KEY = 'fake-browser-key-000000002';
const WINDOW = 'Tue, Dec 22 • 12:00 PM - 2:00 PM';
const LATER = 'Tue, Dec 22 • 4:00 PM - 6:00 PM';

let calls = [];
let refuse = null;
let routeAnswer = null;
// Every address sits on a line: its house number is how far along it is.
async function google(request) {
  calls.push(request);
  if (refuse) {
    const answer = refuse(request);
    if (answer) return answer;
  }
  if (request.url.includes('/geocode/')) {
    const address = new URL(request.url).searchParams.get('address');
    if (/nowhere/i.test(address)) return { status: 200, body: { status: 'ZERO_RESULTS', results: [] } };
    const number = Number((address.match(/^\d+/) || ['0'])[0]);
    return { status: 200, body: { status: 'OK', results: [{ partial_match: /roughly/i.test(address) || undefined, geometry: { location: { lat: 46 + number / 1000, lng: -114 }, location_type: 'ROOFTOP' } }] } };
  }
  if (request.url.includes('computeRouteMatrix')) {
    return { status: 200, body: request.body.destinations.map((entry, index) => ({ destinationIndex: index || undefined, status: {}, condition: 'ROUTE_EXISTS', distanceMeters: 1609.344 * (index + 2), duration: `${(index + 1) * 300}s` })) };
  }
  const count = request.body.intermediates.length;
  const legs = Array.from({ length: count + 1 }, (_, index) => ({ distanceMeters: 1609.344 * (index + 1), duration: `${(index + 1) * 60}s` }));
  return { status: 200, body: { routes: [{ distanceMeters: 16093.44, duration: '1200s', legs, polyline: { encodedPolyline: 'abc' }, ...(routeAnswer ? { optimizedIntermediateWaypointIndex: routeAnswer } : {}) }] } };
}

let server;
let owner;
let home;
let other;
const made = {};
async function call(method, url, body, token = owner) {
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/admin${url}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: response.status, body: await response.json() };
}
const delivery = (address, extra = {}) => orders.create({
  customer: { firstName: 'Pat', lastName: 'Tester', fullName: 'Pat Tester', email: 'pat@example.invalid', phone: '4065550101', address },
  fulfillmentMethod: 'delivery', deliveryWindow: WINDOW, deliveryZip: '59801', storeId: home._id,
  items: [{ productId: 'take-home', name: 'Pint', flavor: 'Chocolate', size: 'Pint', quantity: 2, price: 7.95 }], subtotal: 15.9, total: 22.9, status: 'Paid', paymentStatus: 'paid', ...extra
});

before(async () => {
  maps.setTransport(google);
  const app = express();
  app.use(express.json());
  app.use('/api/admin', require('../routes/adminRoutes'));
  app.use('/api/admin', require('../routes/storeRoutes').admin);
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const login = await call('POST', '/login', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }, '');
  owner = login.body.token;
  [home] = await stores.list();
  other = await stores.create({ name: 'Second Store', address: { street: '900 Far Rd', city: 'Helena', state: 'MT', zip: '59601' }, hours: home.hours });
  made.a = await delivery('30 Oak St');
  made.b = await delivery('10 Elm St, Apt 4');
  made.c = await delivery('20 Pine St', { deliveryWindow: LATER });
  made.done = await delivery('15 Done St', { status: 'Completed' });
  made.cancelled = await delivery('16 Gone St', { status: 'Cancelled' });
  made.noTime = await delivery('17 Later St', { deliveryWindow: '' });
  made.far = await delivery('901 Far Rd', { storeId: other._id, deliveryZip: '59601' });
  made.pickup = await delivery('', { fulfillmentMethod: 'pickup', deliveryWindow: '' });
});
after(() => server.close());
beforeEach(() => {
  calls = [];
  refuse = null;
  routeAnswer = null;
});

test('without a key: links and runs still work, distances say what is missing', async () => {
  const { body } = await call('GET', `/maps/orders/${made.a._id}`);
  assert.equal(body.place.address, '30 Oak St, 59801');
  assert.match(body.place.mapsUrl, /query=30%20Oak%20St%2C%2059801$/);
  assert.equal(body.place.problem.code, 'no-key');
  assert.equal(body.place.miles, null);
  const day = await call('GET', '/deliveries');
  assert.equal(day.body.canRoute, false);
  assert.ok(day.body.runs.length);
  const route = await call('POST', '/deliveries/route', { orderIds: [made.a._id] });
  assert.equal(route.status, 409);
  assert.equal(calls.length, 0);
});

test('keys: tried first, kept encrypted, server key never sent back', async () => {
  refuse = (request) => (request.url.includes('routes.googleapis') ? { status: 403, body: [{ error: { code: 403, message: 'Routes API has not been used in project 1 before or it is disabled.' } }] } : null);
  const off = await call('PUT', '/maps/settings', { serverKey: SERVER_KEY });
  assert.equal(off.status, 400);
  assert.match(off.body.error, /Turn on the Routes API/);
  assert.equal((await maps.settings()).hasServerKey, false);

  refuse = (request) => (request.url.includes('/geocode/') ? { status: 200, body: { status: 'REQUEST_DENIED', error_message: 'You must enable Billing on the Google Cloud Project' } } : null);
  assert.match((await call('PUT', '/maps/settings', { serverKey: SERVER_KEY })).body.error, /billing/i);

  refuse = null;
  assert.match((await call('PUT', '/maps/settings', { serverKey: SERVER_KEY, browserKey: SERVER_KEY })).body.error, /two different keys/);
  const saved = await call('PUT', '/maps/settings', { serverKey: SERVER_KEY, browserKey: BROWSER_KEY });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.maps.browserKey, BROWSER_KEY);
  assert.equal(saved.body.maps.hasServerKey, true);
  const read = await call('GET', '/maps/settings');
  assert.ok(!JSON.stringify(read.body).includes(SERVER_KEY));
  assert.deepEqual(read.body.storesWithoutAddress, [home.name]);
  assert.ok(!JSON.stringify(await store.collection('map_settings').get('settings')).includes(SERVER_KEY));
});

test('a store with no street never gets a distance from the middle of town', async () => {
  const { body } = await call('GET', `/maps/orders/${made.a._id}`);
  assert.equal(body.place.problem.code, 'store-address');
  assert.match(body.place.problem.message, /Settings → Stores/);
  assert.equal(body.place.miles, null);
  assert.ok(body.place.location, 'the customer still shows on the map');
  assert.ok(!calls.some((entry) => entry.url.includes('routes.googleapis')));
  const route = await call('POST', '/deliveries/route', { orderIds: [made.a._id] });
  assert.equal(route.status, 409);
  await stores.update(home._id, { address: { street: '1 Shop St', city: 'Missoula', state: 'MT', zip: '59801' } });
});

test('distance and drive time from the store, remembered', async () => {
  const { body } = await call('GET', `/maps/orders/${made.a._id}`);
  assert.equal(body.place.problem, null);
  assert.equal(body.place.miles, 2);
  assert.equal(body.place.minutes, 5);
  assert.match(body.place.directionsUrl, /origin=1%20Shop%20St.*destination=30%20Oak/);
  calls = [];
  await call('GET', `/maps/orders/${made.a._id}`);
  assert.equal(calls.length, 0, 'asked Google once');
  assert.ok(!JSON.stringify(await store.collection('map_places').list()).includes('Oak'), 'the address itself is not kept');
});

test('found locations are looked up again after 29 days', async () => {
  const saved = store.collection('map_places');
  for (const doc of await saved.list()) await saved.update(doc._id, { foundAt: new Date(Date.now() - 30 * 86400000).toISOString() });
  await call('GET', `/maps/orders/${made.a._id}`);
  assert.ok(calls.some((entry) => entry.url.includes('/geocode/')));
  assert.ok((await saved.list()).every((doc) => Date.now() - new Date(doc.foundAt) < 86400000));
});

test('addresses Google only half matches, or cannot find, say so', async () => {
  const rough = await call('POST', '/maps/address', { address: '5 Roughly Rd, Missoula, MT 59801' });
  assert.equal(rough.body.place.approximate, true);
  const lost = await call('POST', '/maps/address', { address: 'Nowhere Ln, 59801' });
  assert.equal(lost.body.place.notFound, true);
  assert.equal(lost.body.place.miles, null);
});

test('deliveries: a run per window, cancelled left out, no-time ones apart', async () => {
  const { body } = await call('GET', '/deliveries');
  assert.equal(body.day, '2026-12-22', 'opens on the next day with deliveries');
  const mine = body.runs.filter((run) => run.storeId === home._id);
  assert.deepEqual(mine.map((run) => run.stops.length), [3, 1]);
  assert.equal(mine[0].stops.find((stop) => stop.id === String(made.done._id)).done, true);
  assert.ok(!JSON.stringify(body).includes('Gone St'));
  assert.deepEqual(body.unscheduled.map((stop) => stop.id), [String(made.noTime._id)]);
  assert.ok(mine[0].stops.every((stop) => stop.miles > 0));
  assert.deepEqual((await call('GET', '/deliveries?day=2026-12-25')).body.runs, []);
});

test("best route uses Google's order, there and back", async () => {
  routeAnswer = [1, 0];
  const ids = [String(made.a._id), String(made.b._id)];
  const { body } = await call('POST', '/deliveries/route', { orderIds: ids });
  assert.deepEqual(body.route.stops.map((stop) => stop.id), [ids[1], ids[0]]);
  assert.equal(body.route.optimized, true);
  assert.deepEqual(body.route.stops.map((stop) => stop.leg.miles), [1, 2]);
  assert.equal(body.route.back.miles, 3);
  assert.deepEqual(body.route.total, { miles: 10, minutes: 20 });

  routeAnswer = [-1];
  const kept = (await call('POST', '/deliveries/route', { orderIds: ids })).body.route;
  assert.deepEqual(kept.stops.map((stop) => stop.id), ids, "an order that doesn't add up is ignored");
  assert.equal(kept.optimized, false);
  calls = [];
  await call('POST', '/deliveries/route', { orderIds: ids, optimize: false });
  assert.equal(calls.at(-1).body.optimizeWaypointOrder, undefined);
});

test('routes refuse finished orders, pickups, mixed stores and lost addresses', async () => {
  const lost = await delivery('Nowhere Ln');
  const attempt = (...list) => call('POST', '/deliveries/route', { orderIds: list.map((order) => order._id) });
  assert.match((await attempt(made.done)).body.error, /already completed/);
  assert.match((await attempt(made.pickup)).body.error, /pickup/);
  assert.match((await attempt(made.a, made.far)).body.error, /different stores/);
  assert.match((await attempt(made.a, lost)).body.error, new RegExp(`#${orders.reference(lost)}`));
  assert.equal((await attempt()).status, 400);
});

test('long routes split into links Google Maps can open', async () => {
  const { routeLinks } = await import('../../client/src/lib/mapLinks.js');
  const links = routeLinks('Shop', Array.from({ length: 12 }, (_, index) => `Stop ${index + 1}`));
  assert.equal(links.length, 2);
  const first = new URL(links[0].url).searchParams;
  const second = new URL(links[1].url).searchParams;
  assert.equal(first.get('waypoints').split('|').length, 9);
  assert.equal(first.get('destination'), 'Stop 10');
  assert.equal(second.get('origin'), 'Stop 10');
  assert.equal(second.get('waypoints'), 'Stop 11|Stop 12');
  assert.equal(second.get('destination'), 'Shop');
  // No store address: start from where the driver is, finish at the last stop.
  const [open] = routeLinks('', ['A', 'B']);
  assert.equal(new URL(open.url).searchParams.get('origin'), null);
  assert.equal(new URL(open.url).searchParams.get('destination'), 'B');
});

test('staff see only their own store, and no keys', async () => {
  const invited = await staffUsers.invite({ email: 'kai@example.invalid', name: 'Kai', assignments: [{ place: `store:${other._id}`, role: 'staff' }] }, null);
  const { token } = await staffUsers.finishSetup(invited.token, `Pw-${crypto.randomBytes(6).toString('hex')}!9a`);
  const mine = await call('GET', '/deliveries', null, token);
  assert.equal(mine.status, 200, JSON.stringify(mine.body));
  assert.deepEqual(mine.body.runs.map((run) => run.storeId), [other._id]);
  assert.equal((await call('GET', `/maps/orders/${made.a._id}`, null, token)).status, 404);
  assert.equal((await call('POST', '/deliveries/route', { orderIds: [made.a._id] }, token)).status, 404);
  assert.equal((await call('GET', '/maps/settings', null, token)).status, 403);
  assert.equal((await call('PUT', '/maps/settings', { serverKey: SERVER_KEY }, token)).status, 403);
});

test("a route's line unpacks to points (Google's own example)", async () => {
  const { decodePolyline } = await import('../../client/src/lib/mapLinks.js');
  assert.deepEqual(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@'), [{ lat: 38.5, lng: -120.2 }, { lat: 40.7, lng: -120.95 }, { lat: 43.252, lng: -126.453 }]);
});
