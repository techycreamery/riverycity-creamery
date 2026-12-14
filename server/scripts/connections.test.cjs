// Connections: API connections (saved keys, tests, events) and QuickBooks.
// Outside services are faked; nothing leaves this computer.
// Run: node --test scripts/connections.test.cjs
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-connections-'));
process.env.MONGODB_URI = '';
process.env.ADMIN_EMAIL = 'test-owner@example.invalid';
process.env.ADMIN_PASSWORD = `test-${crypto.randomBytes(8).toString('hex')}`;
process.env.ADMIN_TOKEN_SECRET = crypto.randomBytes(24).toString('hex');
process.env.QUICKBOOKS_CLIENT_ID = 'test-client';
process.env.QUICKBOOKS_CLIENT_SECRET = 'test-secret';
process.env.QUICKBOOKS_ENVIRONMENT = 'sandbox';
process.env.QUICKBOOKS_REDIRECT_URI = 'https://example.invalid/api/quickbooks/callback';

// Fake outside world. Requests to the test server itself go through for real.
const realFetch = global.fetch;
const outside = [];
const replies = [];
global.fetch = async (url, options = {}) => {
  const href = String(url);
  outside.push({ url: href, method: options.method || 'GET', headers: options.headers || {}, body: options.body });
  const reply = replies.find((entry) => entry.match(href, options));
  const { status = 200, body = {} } = reply ? reply.reply(href, options) : {};
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
};
const on = (match, reply) => replies.unshift({ match, reply });

const express = require('express');
const inMemoryOrders = require('../lib/inMemoryOrders');
const connections = require('../lib/connections');

let server;
let ownerToken;
function call(method, url, body, token = ownerToken, follow = false) {
  const { port } = server.address();
  return new Promise((resolve, reject) => {
    const headers = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
    const req = http.request({ host: '127.0.0.1', port, path: url, method, headers }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data && res.headers['content-type']?.includes('json') ? JSON.parse(data) : data }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/admin', require('../routes/adminRoutes'));
  app.use('/api/admin', require('../routes/officeRoutes'));
  const routes = require('../routes/connectionRoutes');
  app.use('/api/admin', routes.admin);
  app.use('/api', routes.publicRoutes);
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const login = await call('POST', '/api/admin/login', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }, null);
  ownerToken = login.body.token;
});
after(() => {
  server.close();
  global.fetch = realFetch;
});

test('owner sees the orders sender when SendGrid uses separate addresses, without exposing credentials', async () => {
  const saved = { ...process.env };
  try {
    delete process.env.SENDGRID_FROM_EMAIL;
    process.env.SENDGRID_API_KEY = 'example-private-sendgrid-key';
    process.env.SENDGRID_FROM_EMAIL_ORDERS = 'orders@example.invalid';
    const result = await call('GET', '/api/admin/connections');
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.builtIn.sendgrid, { connected: true, from: 'orders@example.invalid' });
    assert.equal(JSON.stringify(result.body).includes(process.env.SENDGRID_API_KEY), false);
  } finally {
    for (const key of ['SENDGRID_API_KEY', 'SENDGRID_FROM_EMAIL', 'SENDGRID_FROM_EMAIL_ORDERS']) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});

test('API connections: keys are encrypted and never sent back; private addresses refused', async () => {
  assert.equal((await call('GET', '/api/admin/connections', null, null)).status, 401);
  assert.equal((await call('POST', '/api/admin/connections', { name: 'Local', baseUrl: 'https://127.0.0.1', authType: 'none' })).status, 400);
  assert.equal((await call('POST', '/api/admin/connections', { name: 'Local', baseUrl: 'https://localhost/x', authType: 'none' })).status, 400);
  assert.equal((await call('POST', '/api/admin/connections', { name: 'Plain', baseUrl: 'http://93.184.216.34', authType: 'none' })).status, 400);
  assert.equal((await call('POST', '/api/admin/connections', { name: 'No key', baseUrl: 'https://93.184.216.34', authType: 'bearer' })).status, 400);

  const made = await call('POST', '/api/admin/connections', {
    name: 'Bakery partner',
    baseUrl: 'https://93.184.216.34/v1/',
    authType: 'header',
    headerName: 'X-API-Key',
    secret: 'super-secret-key-1234',
    testPath: '/ping',
    eventPath: '/hooks',
    events: ['order.paid', 'nonsense']
  });
  assert.equal(made.status, 201);
  const connection = made.body.connection;
  assert.equal(connection.baseUrl, 'https://93.184.216.34/v1');
  assert.deepEqual(connection.events, ['order.paid']);
  assert.equal(connection.hasSecret, true);
  assert.equal(connection.secretHint, '•••• 1234');
  assert.equal(JSON.stringify(made.body).includes('super-secret'), false);
  const saved = fs.readFileSync(path.join(process.env.DATA_DIR, 'connections.json'), 'utf8');
  assert.equal(saved.includes('super-secret'), false, 'the key is encrypted on disk');

  // Test: sends the key in the chosen header.
  on((url) => url.endsWith('/v1/ping'), () => ({ status: 200, body: { ok: true } }));
  const tested = await call('POST', `/api/admin/connections/${connection._id}/test`);
  assert.equal(tested.body.result.ok, true);
  const ping = outside.find((entry) => entry.url.endsWith('/v1/ping'));
  assert.equal(ping.headers['X-API-Key'], 'super-secret-key-1234');

  // Editing without retyping the key keeps it.
  const edited = await call('PATCH', `/api/admin/connections/${connection._id}`, { name: 'Bakery partner 2' });
  assert.equal(edited.body.connection.hasSecret, true);

  // Events: a paid order is posted to it.
  const order = inMemoryOrders.createOrder({
    customer: { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.invalid', phone: '' },
    items: [{ productId: 'take-home', name: 'Prepacked', flavor: 'Mint', size: 'Quart', quantity: 1, price: 11.95 }],
    subtotal: 11.95, total: 11.95, fulfillmentMethod: 'pickup', paymentStatus: 'pending', status: 'Pending'
  });
  on((url) => url.endsWith('/v1/hooks'), () => ({ status: 202 }));
  const paid = await call('POST', `/api/admin/orders/${order._id}/mark-paid`, { method: 'Cash' });
  assert.equal(paid.status, 200);
  await settle();
  const hook = outside.find((entry) => entry.url.endsWith('/v1/hooks'));
  assert.ok(hook, 'the paid order was sent');
  const sent = JSON.parse(hook.body);
  assert.equal(sent.event, 'order.paid');
  assert.equal(sent.data.order.total, 11.95);
  assert.equal(sent.data.order.customer.email, 'ada@example.invalid');
  const listed = await call('GET', '/api/admin/connections');
  assert.equal(listed.body.connections[0].deliveries[0].ok, true);

  assert.equal((await call('DELETE', `/api/admin/connections/${connection._id}`)).status, 200);
});

test('QuickBooks: connect, send paid orders as sales receipts, disconnect', async () => {
  const before = await call('GET', '/api/admin/connections');
  assert.equal(before.body.quickbooks.configured, true);
  assert.equal(before.body.quickbooks.connected, false);

  const start = await call('POST', '/api/admin/connections/quickbooks/connect');
  const authorize = new URL(start.body.url);
  assert.equal(authorize.host, 'appcenter.intuit.com');
  assert.equal(authorize.searchParams.get('redirect_uri'), process.env.QUICKBOOKS_REDIRECT_URI);
  const state = authorize.searchParams.get('state');

  // A forged return is refused.
  const forged = await call('GET', '/api/quickbooks/callback?code=x&state=wrong&realmId=123', null, null);
  assert.match(forged.headers.location, /quickbooks=failed/);

  on((url) => url.includes('oauth2/v1/tokens/bearer'), (url, options) => {
    const params = new URLSearchParams(String(options.body));
    return { body: { access_token: `access-${params.get('grant_type')}`, refresh_token: 'refresh-1', expires_in: 3600, x_refresh_token_expires_in: 8726400 } };
  });
  on((url) => url.includes('/companyinfo/'), () => ({ body: { CompanyInfo: { CompanyName: 'Steel Barrel Test Co' } } }));
  const back = await call('GET', `/api/quickbooks/callback?code=abc&state=${state}&realmId=9130`, null, null);
  assert.match(back.headers.location, /quickbooks=connected#Connections$/);
  let status = (await call('GET', '/api/admin/connections')).body.quickbooks;
  assert.equal(status.connected, true);
  assert.equal(status.companyName, 'Steel Barrel Test Co');
  assert.equal(JSON.stringify(status).includes('access-'), false, 'tokens never reach the browser');

  // A reused sign-in link doesn't work twice.
  assert.match((await call('GET', `/api/quickbooks/callback?code=abc&state=${state}&realmId=9130`, null, null)).headers.location, /failed/);

  // Paid orders are sent as sales receipts that add up to the total.
  await call('PATCH', '/api/admin/connections/quickbooks', { syncSince: '', autoSync: false });
  const receipts = [];
  on((url) => url.includes('/query?'), (url) => {
    const text = decodeURIComponent(url.replace(/\+/g, " "));
    if (text.includes('from Item')) return { body: { QueryResponse: {} } };
    if (text.includes('from Account')) return { body: { QueryResponse: { Account: [{ Id: '79', Name: 'Sales' }] } } };
    return { body: { QueryResponse: {} } };
  });
  on((url, options) => url.includes('/item?') && options.method === 'POST', () => ({ body: { Item: { Id: '33', Name: 'Steel Barrel Creamery sales' } } }));
  on((url, options) => url.includes('/salesreceipt?') && options.method === 'POST', (url, options) => {
    receipts.push(JSON.parse(options.body));
    return { body: { SalesReceipt: { Id: String(100 + receipts.length), DocNumber: JSON.parse(options.body).DocNumber } } };
  });
  const order = inMemoryOrders.createOrder({
    customer: { firstName: 'Grace', lastName: 'Hopper', email: 'grace@example.invalid', phone: '406-555-0123' },
    items: [
      { productId: 'take-home', name: 'Prepacked', flavor: 'Chocolate', size: 'Pint', quantity: 2, price: 7.95 },
      { productId: 'ice-cream-sandwiches', name: 'Ice Cream Sandwiches', flavor: 'Vanilla', size: 'Pack of 6', quantity: 1, price: 12.95 }
    ],
    subtotal: 28.85, deliveryFee: 7, discounts: [{ label: 'XMAST: 25% off', amount: 7.21 }], total: 28.64,
    fulfillmentMethod: 'delivery', paymentStatus: 'paid', amountPaid: 28.64, status: 'Paid', paidAt: '2026-12-14T18:00:00.000Z'
  });
  inMemoryOrders.createOrder({ customer: { firstName: 'Not', lastName: 'Paid' }, items: [], total: 5, paymentStatus: 'pending', status: 'Pending' });

  status = (await call('GET', '/api/admin/connections')).body.quickbooks;
  const pendingBefore = status.pending;
  assert.ok(pendingBefore >= 1);
  const sync = await call('POST', '/api/admin/connections/quickbooks/sync');
  assert.equal(sync.status, 200);
  assert.deepEqual(sync.body.result.failed, []);
  assert.equal(sync.body.quickbooks.pending, 0);
  const receipt = receipts.find((entry) => entry.DocNumber === `SB-${String(order._id).slice(-6).toUpperCase()}`);
  assert.ok(receipt, 'the order was sent');
  assert.equal(receipt.TxnDate, '2026-12-14');
  assert.deepEqual(receipt.Line.map((line) => line.Description), ['Chocolate Pint', 'Ice Cream Sandwiches (Vanilla) Pack of 6', 'Delivery fee', 'XMAST: 25% off']);
  const sum = receipt.Line.reduce((total, line) => total + (line.DetailType === 'DiscountLineDetail' ? -line.Amount : line.Amount), 0);
  assert.equal(Math.round(sum * 100) / 100, 28.64);
  assert.equal(receipt.Line[0].SalesItemLineDetail.ItemRef.value, '33');
  assert.match(receipt.PrivateNote, /Grace Hopper/);
  const synced = await call('GET', `/api/admin/orders`);
  assert.equal(synced.body.orders.find((entry) => entry._id === order._id).quickbooks.id, receipts.length > 0 ? String(100 + receipts.indexOf(receipt) + 1) : '');

  // Sending again doesn't make a duplicate.
  const count = receipts.length;
  await call('POST', '/api/admin/connections/quickbooks/sync');
  assert.equal(receipts.length, count);

  // With "send automatically" on, a newly paid order goes over by itself.
  await call('PATCH', '/api/admin/connections/quickbooks', { autoSync: true });
  const later = inMemoryOrders.createOrder({ customer: { firstName: 'Later' }, items: [{ name: 'Prepacked', flavor: 'Mint', size: 'Pint', quantity: 1, price: 7.95 }], total: 7.95, paymentStatus: 'pending', status: 'Pending' });
  await call('POST', `/api/admin/orders/${later._id}/mark-paid`, { method: 'Card' });
  await settle();
  await settle();
  assert.equal(receipts.length, count + 1);

  const off = await call('POST', '/api/admin/connections/quickbooks/disconnect');
  assert.equal(off.body.quickbooks.connected, false);
  assert.ok(outside.some((entry) => entry.url.includes('tokens/revoke')));
});

test('site setup: lists every service and what to do, without exposing secret values', async () => {
  assert.equal((await call('GET', '/api/admin/site-setup', null, null)).status, 401);
  const saved = { ...process.env };
  try {
    process.env.STRIPE_SECRET_KEY = 'sk_test_example-private-stripe-value';
    process.env.SENDGRID_API_KEY = 'example-private-sendgrid-value';
    process.env.PUBLIC_SITE_URL = 'https://steelbarrel-creamery.com';
    const result = await call('GET', '/api/admin/site-setup');
    assert.equal(result.status, 200);
    const ids = result.body.items.map((entry) => entry.id);
    for (const id of ['vercel', 'render', 'domain', 'mongodb', 'github', 'stripe', 'sendgrid', 'twilio', 'sending', 'quickbooks', 'aws', 'secrets']) assert.ok(ids.includes(id), id);
    const text = JSON.stringify(result.body);
    assert.equal(text.includes('example-private-stripe-value'), false);
    assert.equal(text.includes('example-private-sendgrid-value'), false);
    const stripe = result.body.items.find((entry) => entry.id === 'stripe');
    assert.match(stripe.details[0], /test mode/);
    assert.ok(result.body.items.find((entry) => entry.id === 'domain').todo.some((step) => step.includes('steelbarrel-creamery.com')));
  } finally {
    for (const key of ['STRIPE_SECRET_KEY', 'SENDGRID_API_KEY', 'PUBLIC_SITE_URL']) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});
