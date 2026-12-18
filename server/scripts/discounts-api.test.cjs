// End to end over HTTP: an admin creates a code, checkout prices with it, Stripe is
// charged the discounted total, and the paid order records the code.
// Run: node --test scripts/discounts-api.test.cjs
// Price as on a normal day after launch (not party night, delivery open).
process.env.STEEL_BARREL_CLOCK = '2026-12-20T12:00:00-07:00';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');

// Test-only admin login for this process; the real one in .env is never read.
process.env.ADMIN_EMAIL = 'test-admin@example.invalid';
process.env.ADMIN_PASSWORD = `test-${crypto.randomBytes(8).toString('hex')}`;
process.env.ADMIN_TOKEN_SECRET = crypto.randomBytes(24).toString('hex');
process.env.MONGODB_URI = '';

const created = [];
const stripeModule = require('../lib/stripe');
stripeModule.getStripeClient = () => ({
  paymentIntents: {
    create: async (args) => {
      created.push(args);
      return { id: `pi_test_${created.length}`, client_secret: 'secret_test' };
    },
    retrieve: async (id) => ({
      id,
      status: 'succeeded',
      livemode: false,
      amount_received: created[Number(id.split('_').pop()) - 1].amount,
      latest_charge: null
    })
  }
});
require('../lib/communications').notifyOrder = () => {};

const express = require('express');
const { DELIVERY_FEES_BY_ZIP } = require('../lib/delivery');

function request(server, method, path, body, token) {
  const { port } = server.address();
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      path,
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null }));
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

test('admin creates a code; checkout, payment and the saved order all use it', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/admin', require('../routes/adminRoutes'));
  app.use('/api/payments', require('../routes/paymentRoutes'));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  try {
    const refused = await request(server, 'POST', '/api/admin/discounts', { code: 'NOPE', benefits: [] });
    assert.equal(refused.status, 401);

    const login = await request(server, 'POST', '/api/admin/login', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
    assert.equal(login.status, 200);
    const token = login.body.token;

    const made = await request(server, 'POST', '/api/admin/discounts', {
      code: 'partylist',
      description: 'Party signups',
      benefits: [
        { target: 'delivery', type: 'percent', value: 100 },
        { target: 'order', type: 'percent', value: 10 }
      ]
    }, token);
    assert.equal(made.status, 201);
    assert.equal(made.body.code, 'PARTYLIST');

    const duplicate = await request(server, 'POST', '/api/admin/discounts', { code: 'PARTYLIST', benefits: [{ target: 'order', type: 'percent', value: 5 }] }, token);
    assert.equal(duplicate.status, 400);

    const list = await request(server, 'GET', '/api/admin/discounts', undefined, token);
    assert.equal(list.body.codes.length, 1);
    assert.ok(list.body.options.categories.length > 3);

    const zip = Object.keys(DELIVERY_FEES_BY_ZIP)[0];
    const fee = DELIVERY_FEES_BY_ZIP[zip] / 100;
    const order = {
      items: [{ productId: 'take-home', size: 'Quart', flavor: 'Chocolate', quantity: 2, price: 0.01 }], // 2 x 11.95
      fulfillmentMethod: 'delivery',
      deliveryZip: zip,
      discountCode: 'partylist'
    };
    const quote = await request(server, 'POST', '/api/payments/price-cart', order);
    assert.equal(quote.status, 200);
    assert.equal(quote.body.subtotal, 23.9);
    assert.equal(quote.body.deliveryFee, fee);
    assert.equal(quote.body.total, 21.51); // 23.90 - 2.39, delivery free
    assert.deepEqual(quote.body.discounts.map((line) => line.label), ['10% off your order', 'Free delivery']);

    const badCode = await request(server, 'POST', '/api/payments/price-cart', { ...order, discountCode: 'MADEUP' });
    assert.equal(badCode.status, 400);
    assert.equal(badCode.body.code, 'DISCOUNT_CODE');

    const badZip = await request(server, 'POST', '/api/payments/price-cart', { ...order, deliveryZip: '90210' });
    assert.equal(badZip.status, 400);
    assert.equal(badZip.body.code, 'DELIVERY_ZIP');

    const lowball = await request(server, 'POST', '/api/payments/create-intent', { ...order, total: 1 });
    assert.equal(lowball.status, 409);

    const intent = await request(server, 'POST', '/api/payments/create-intent', { ...order, total: 21.51 });
    assert.equal(intent.status, 200);
    assert.equal(created.at(-1).amount, 2151);
    assert.equal(created.at(-1).metadata.discountCode, 'PARTYLIST');

    // The admin turns the code off after the customer paid: the order still saves.
    const off = await request(server, 'PATCH', '/api/admin/discounts/PARTYLIST', { active: false }, token);
    assert.equal(off.status, 200);
    assert.equal(off.body.active, false);

    const confirmed = await request(server, 'POST', '/api/payments/confirm-order', {
      ...order,
      total: 21.51,
      paymentIntentId: intent.body.paymentIntentId,
      deliveryWindow: 'Tomorrow 2-4 PM',
      customer: { firstName: 'Test', lastName: 'Customer', email: 'fan@example.invalid', phone: '4065550100', address: '1 Main St' }
    });
    assert.equal(confirmed.status, 201, JSON.stringify(confirmed.body));
    assert.equal(confirmed.body.total, 21.51);
    assert.equal(confirmed.body.discountCode, 'PARTYLIST');
    assert.equal(confirmed.body.deliveryFee, fee);
    assert.equal(confirmed.body.deliveryZip, zip);

    const after = await request(server, 'GET', '/api/admin/discounts', undefined, token);
    assert.equal(after.body.codes[0].timesUsed, 1);

    const nowOff = await request(server, 'POST', '/api/payments/price-cart', order);
    assert.equal(nowOff.status, 400);
  } finally {
    server.close();
  }
});

test('a code that covers the whole order: no card, the order is placed for $0', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/admin', require('../routes/adminRoutes'));
  app.use('/api/payments', require('../routes/paymentRoutes'));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const login = await request(server, 'POST', '/api/admin/login', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
    const token = login.body.token;
    const made = await request(server, 'POST', '/api/admin/discounts', {
      code: 'ONTHEHOUSE',
      benefits: [{ target: 'delivery', type: 'percent', value: 100 }, { target: 'order', type: 'percent', value: 100 }]
    }, token);
    assert.equal(made.status, 201);

    const zip = Object.keys(DELIVERY_FEES_BY_ZIP)[0];
    const order = {
      items: [{ productId: 'take-home', size: 'Quart', flavor: 'Chocolate', quantity: 1, price: 11.95 }],
      fulfillmentMethod: 'delivery',
      deliveryZip: zip,
      discountCode: 'onthehouse',
      deliveryWindow: 'Tomorrow 2-4 PM',
      customer: { firstName: 'Free', lastName: 'Scoop', email: 'free@example.invalid', phone: '4065550101', address: '2 Main St' }
    };
    const quote = await request(server, 'POST', '/api/payments/price-cart', order);
    assert.equal(quote.body.total, 0);

    const intentsBefore = created.length;
    const intent = await request(server, 'POST', '/api/payments/create-intent', { ...order, total: 0 });
    assert.equal(intent.status, 409);
    assert.equal(intent.body.code, 'NO_PAYMENT_NEEDED');
    assert.equal(created.length, intentsBefore, 'Stripe is never asked for a $0 payment');

    const placed = await request(server, 'POST', '/api/payments/free-order', { ...order, total: 0 });
    assert.equal(placed.status, 201, JSON.stringify(placed.body));
    assert.equal(placed.body.total, 0);
    assert.equal(placed.body.paymentStatus, 'paid');
    assert.equal(placed.body.status, 'Paid');
    assert.equal(placed.body.amountPaid, 0);
    assert.equal(placed.body.discountCode, 'ONTHEHOUSE');
    assert.match(placed.body.statusHistory[0].text, /ONTHEHOUSE/);

    // Without the code there's a balance, so a free order is refused.
    const notFree = await request(server, 'POST', '/api/payments/free-order', { ...order, discountCode: '', total: 0 });
    assert.equal(notFree.status, 409);
    const lied = await request(server, 'POST', '/api/payments/price-cart', { ...order, discountCode: '' });
    const paying = await request(server, 'POST', '/api/payments/free-order', { ...order, discountCode: '', total: lied.body.total });
    assert.equal(paying.status, 400);
  } finally {
    server.close();
  }
});
