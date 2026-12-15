// Ice cream party night: 25% off, pickup only, saved without a card.
// Run: node --test scripts/party-night.test.cjs
process.env.STEEL_BARREL_CLOCK = '2026-12-12T19:30:00-07:00';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const logPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'party-')), 'party-orders.jsonl');
process.env.PARTY_ORDER_LOG = logPath;
process.env.MONGODB_URI = '';
// Test-only admin login for this process; the real one in .env is never read.
process.env.ADMIN_EMAIL = 'test-admin@example.invalid';
process.env.ADMIN_PASSWORD = `test-${require('crypto').randomBytes(8).toString('hex')}`;
process.env.ADMIN_TOKEN_SECRET = require('crypto').randomBytes(24).toString('hex');

const launch = require('../lib/launch');
const { priceOrder } = require('../lib/orderPayload');
const express = require('express');

const quart = { productId: 'take-home', size: 'Quart', flavor: 'Chocolate', quantity: 2, price: 11.95 }; // $23.90

function request(server, method, urlPath, body, token) {
  const { port } = server.address();
  return new Promise((resolve, reject) => {
    const headers = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method, headers }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null }));
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
}

test('the party window and the delivery start date', () => {
  assert.equal(launch.partyNightActive(new Date('2026-12-12T19:30:00-07:00')), true);
  assert.equal(launch.partyNightActive(new Date('2026-12-11T23:59:00-07:00')), false);
  assert.equal(launch.partyNightActive(new Date('2026-12-13T05:00:00-07:00')), false);
  assert.equal(launch.deliveryOpen(new Date('2026-12-17T23:59:00-07:00')), false);
  assert.equal(launch.deliveryOpen(new Date('2026-12-18T00:00:00-07:00')), true);
});

test('tonight the code XMAST takes 25% off; without it the order is full price', async () => {
  const full = await priceOrder({ items: [quart], fulfillmentMethod: 'pickup' });
  assert.equal(full.partyNight, true);
  assert.equal(full.total, 23.9);
  assert.deepEqual(full.discounts, []);

  const priced = await priceOrder({ items: [quart], fulfillmentMethod: 'pickup', discountCode: 'xmast' });
  assert.equal(priced.discountCode, 'XMAST');
  assert.deepEqual(priced.discounts, [{ label: 'XMAST: 25% off', amount: 5.98 }]);
  assert.equal(priced.total, 17.92);

  await assert.rejects(() => priceOrder({ items: [quart], discountCode: 'NOTREAL' }), /isn't valid/);
});

test('XMAST stops working when the party ends', async () => {
  process.env.STEEL_BARREL_CLOCK = '2026-12-13T06:00:00-07:00';
  try {
    await assert.rejects(() => priceOrder({ items: [quart], fulfillmentMethod: 'pickup', discountCode: 'XMAST' }), /isn't valid/);
  } finally {
    process.env.STEEL_BARREL_CLOCK = '2026-12-12T19:30:00-07:00';
  }
});

test('tonight delivery is a flat $7, and XMAST removes it as well as taking 25% off', async () => {
  const delivery = await priceOrder({ items: [quart], fulfillmentMethod: 'delivery', deliveryZip: '59803' });
  assert.equal(delivery.deliveryFee, 7);
  assert.equal(delivery.total, 30.9);

  const withCode = await priceOrder({ items: [quart], fulfillmentMethod: 'delivery', deliveryZip: '59801', discountCode: 'XMAST' });
  assert.deepEqual(withCode.discounts, [
    { label: 'XMAST: 25% off', amount: 5.98 },
    { label: 'XMAST: free delivery', amount: 7 }
  ]);
  assert.equal(withCode.total, 17.92);
});

test('outside party night, delivery is refused before December 18', async () => {
  process.env.STEEL_BARREL_CLOCK = '2026-12-14T12:00:00-07:00';
  try {
    await assert.rejects(
      () => priceOrder({ items: [quart], fulfillmentMethod: 'delivery', deliveryZip: '59801' }),
      (error) => error.code === 'DELIVERY_CLOSED' && /December 18/.test(error.message)
    );
  } finally {
    process.env.STEEL_BARREL_CLOCK = '2026-12-12T19:30:00-07:00';
  }
});

test('delivery times start on December 18', () => {
  const { buildWindows } = require('../routes/deliveryWindowsRoutes');
  const windows = buildWindows(new Date('2026-12-12T19:30:00-07:00'));
  assert.ok(windows.length > 0);
  assert.ok(windows.every((window) => window.startsAt >= new Date('2026-12-18T00:00:00-07:00')));
});

test('delivery runs noon to 10 PM, about three months out, with no Christmas Eve or Christmas deliveries', () => {
  const { buildWindows, resolveDeliveryWindow } = require('../routes/deliveryWindowsRoutes');
  const now = new Date('2026-12-12T19:30:00-07:00');
  const windows = buildWindows(now);
  const days = [...new Set(windows.map((window) => window.day))];
  assert.ok(!days.includes('2026-12-24'));
  assert.ok(!days.includes('2026-12-25'));
  assert.ok(days.includes('2027-01-01'));
  assert.ok(days.includes('2027-03-17'));
  assert.ok(!days.includes('2027-03-28'), 'Easter 2027');
  // A far-off window still resolves for reminders.
  const late = windows.at(-1);
  assert.equal(resolveDeliveryWindow(late.label, now).startsAt.toISOString(), late.startsAt.toISOString());
  const firstDay = windows.filter((window) => window.day === '2026-12-18');
  assert.deepEqual(firstDay.map((window) => window.time), [
    '12:00 PM - 2:00 PM', '2:00 PM - 4:00 PM', '4:00 PM - 6:00 PM', '6:00 PM - 8:00 PM', '8:00 PM - 10:00 PM'
  ]);
  const { holidayOn } = require('../lib/holidays');
  assert.equal(holidayOn({ year: 2026, month: 11, day: 26 }), 'Thanksgiving');
  assert.equal(holidayOn({ year: 2027, month: 3, day: 28 }), 'Easter');
  assert.equal(holidayOn({ year: 2027, month: 5, day: 31 }), 'Memorial Day');
  assert.equal(holidayOn({ year: 2027, month: 9, day: 6 }), 'Labor Day');
});

test('a party order is saved without a card, marked pay at pickup, and copied to the log file', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/orders', require('../routes/orderRoutes'));
  app.use('/api/payments', require('../routes/paymentRoutes'));
  app.use('/api/admin', require('../routes/adminRoutes'));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  const order = {
    customer: { firstName: 'Party', lastName: 'Guest', email: 'guest@example.invalid', phone: '4065550100' },
    fulfillmentMethod: 'pickup',
    pickupTime: '2026-12-18T15:00',
    communicationPreferences: { orderEmail: true, orderSms: false, marketingEmail: true, marketingSms: true },
    items: [quart],
    discountCode: 'XMAST',
    termsAccepted: true,
    total: 17.92
  };

  try {
    const noCard = await request(server, 'POST', '/api/payments/create-intent', order);
    assert.equal(noCard.status, 409);
    assert.equal(noCard.body.code, 'PARTY_NIGHT');

    const fullPrice = await request(server, 'POST', '/api/orders/party', { ...order, total: 23.9 });
    assert.equal(fullPrice.status, 409);

    const delivery = await request(server, 'POST', '/api/orders/party', {
      ...order,
      fulfillmentMethod: 'delivery',
      deliveryZip: '59801',
      deliveryWindow: 'Fri, Dec 18 • 2:00 PM - 4:00 PM',
      customer: { ...order.customer, address: '1 Main St' }
    });
    assert.equal(delivery.status, 201, JSON.stringify(delivery.body));
    assert.equal(delivery.body.deliveryFee, 7);
    assert.equal(delivery.body.total, 17.92);

    const noTerms = await request(server, 'POST', '/api/orders/party', { ...order, termsAccepted: false });
    assert.equal(noTerms.status, 400);
    assert.match(noTerms.body.error, /Terms of Service/);

    const saved = await request(server, 'POST', '/api/orders/party', order);
    assert.equal(saved.status, 201, JSON.stringify(saved.body));
    assert.ok(saved.body.termsAcceptedAt);
    assert.equal(saved.body.total, 17.92);
    assert.equal(saved.body.paymentStatus, 'pay-at-pickup');
    assert.equal(saved.body.source, 'party-night');

    const lines = fs.readFileSync(logPath, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).slice(-1);
    assert.equal(lines[0]._id, saved.body._id);
    assert.equal(lines[0].customer.email, 'guest@example.invalid');
    assert.equal(lines[0].communicationConsent.marketingEmail, true);
    assert.equal(lines[0].communicationConsent.marketingSms, true);
    assert.equal(lines[0].communicationConsent.orderSms, false);

    // The live orders list is admin only, and reads the log file.
    const anonymous = await request(server, 'GET', '/api/admin/party-orders');
    assert.equal(anonymous.status, 401);
    const login = await request(server, 'POST', '/api/admin/login', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
    const live = await request(server, 'GET', '/api/admin/party-orders', undefined, login.body.token);
    assert.equal(live.status, 200);
    assert.equal(live.body.orders.length, 2);
    assert.equal(live.body.orders[0].total, 17.92);
    assert.equal(live.body.orders[0].customer.phone, '4065550100');
    assert.equal(live.body.orders[0].communication.marketingEmail, true);
    assert.equal(live.body.orders[0].reference, saved.body._id.slice(-6).toUpperCase());

    process.env.STEEL_BARREL_CLOCK = '2026-12-13T06:00:00-07:00';
    const closed = await request(server, 'POST', '/api/orders/party', order);
    assert.equal(closed.status, 400);
    assert.match(closed.body.error, /closed/);
  } finally {
    process.env.STEEL_BARREL_CLOCK = '2026-12-12T19:30:00-07:00';
    server.close();
  }
});

test('pickup times: start December 16, every 30 minutes noon to 9:30 PM, no holidays', async () => {
  const { buildPickupTimes } = require('../routes/deliveryWindowsRoutes');
  const times = await buildPickupTimes(new Date('2026-12-12T19:50:00-07:00'));
  assert.equal(times[0].value, '2026-12-16T12:00');
  const first = times.filter((t) => t.day === '2026-12-16');
  assert.equal(first.length, 20);
  assert.equal(first.at(-1).time, '9:30 PM');
  const days = new Set(times.map((t) => t.day));
  assert.ok(!days.has('2026-12-24'));
  assert.ok(!days.has('2026-12-25'));
  assert.ok(days.has('2027-01-01'));
  // Once the shop is open, the 30-minute lead time applies.
  const later = await buildPickupTimes(new Date('2026-12-20T15:10:00-07:00'));
  assert.equal(later[0].value, '2026-12-20T16:00');

  // The server refuses a pickup before December 16.
  const { normalizeOrderPayload } = require('../lib/orderPayload');
  await assert.rejects(
    normalizeOrderPayload({
      customer: { firstName: 'A', lastName: 'B', email: 'a@example.invalid', phone: '4065550100' },
      fulfillmentMethod: 'pickup',
      pickupTime: '2026-12-13T14:00',
      items: [{ productId: 'take-home', size: 'Pint', flavor: 'Chocolate', quantity: 1 }],
      total: 7.95
    }),
    /Pickup starts December 16/
  );
});
