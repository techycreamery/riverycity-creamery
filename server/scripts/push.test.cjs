// Push notifications to the phone app.
// Run: node --test scripts/push.test.cjs
const { test, after } = require('node:test');
const assert = require('node:assert/strict');

process.env.MONGODB_URI = '';
process.env.NOTIFICATIONS_ENABLED = '';
const express = require('express');
const customers = require('../lib/customers');
const orders = require('../lib/orders');
const push = require('../lib/push');

const app = express();
app.use(express.json());
app.use('/api', require('../routes/customerLinkRoutes'));
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());

const token = (name) => `ExponentPushToken[${name.padEnd(12, 'x')}]`;

async function signedIn(contact) {
  const record = await customers.accountForContact(contact);
  const code = await customers.newSignInCode(record, { via: contact.email ? 'email' : 'sms' });
  return customers.signInWithCode({ ...contact, code });
}

const call = (path, session, method = 'POST', body) =>
  fetch(`${base}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session.token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });

const newOrder = (customer, extra = {}) =>
  orders.create({
    customer: { firstName: 'Pat', lastName: 'Push', email: '', phone: '', ...customer },
    fulfillmentMethod: 'pickup',
    storeName: 'Test Store',
    items: [{ productId: 'take-home', name: 'Prepacked', flavor: 'Chocolate', size: 'Pint', quantity: 1, price: 7.95 }],
    subtotal: 7.95,
    total: 7.95,
    status: 'Paid',
    paymentStatus: 'paid',
    ...extra
  });

const sentTo = (to) => push.sent.filter((message) => message.to === to);

test('a signed-in phone registers, and only real tokens are taken', async () => {
  const session = await signedIn({ email: 'push.one@example.invalid' });
  assert.equal((await call('/account/push-device', null, 'POST', { token: token('nosession') })).status, 401);
  const bad = await call('/account/push-device', session, 'POST', { token: 'not-a-token' });
  assert.equal(bad.status, 400);
  const ok = await call('/account/push-device', session, 'POST', { token: token('one'), platform: 'ios' });
  assert.equal(ok.status, 200);
  assert.deepEqual((await ok.json()).device, { orderUpdates: true });
  const read = await (await fetch(`${base}/api/account/push-device?token=${encodeURIComponent(token('one'))}`, { headers: { Authorization: `Bearer ${session.token}` } })).json();
  assert.deepEqual(read.device, { orderUpdates: true });
});

test('their order moving along sends a push (a dry run while notifications are off)', async () => {
  await signedIn({ email: 'push.two@example.invalid' });
  const session = await signedIn({ email: 'push.two@example.invalid' });
  await call('/account/push-device', session, 'POST', { token: token('two') });
  const order = await newOrder({ email: 'Push.Two@example.invalid' });

  await orders.setStatus(order._id, 'In Progress', 'Staff');
  await orders.setStatus(order._id, 'Ready', 'Staff');
  const messages = sentTo(token('two'));
  assert.equal(messages.length, 2);
  assert.equal(messages[0].title, "We're making your order");
  assert.equal(messages[1].title, 'Ready for pickup');
  assert.match(messages[1].body, /ready at Test Store/);
  assert.equal(messages[1].data.orderId, String(order._id));
  assert.equal(messages[1].status, 'dry-run');

  // Completed sends nothing.
  await orders.setStatus(order._id, 'Completed', 'Staff');
  assert.equal(sentTo(token('two')).length, 2);
});

test('a phone-only account gets pushes for orders placed with that phone', async () => {
  const session = await signedIn({ phone: '406-555-0177' });
  await call('/account/push-device', session, 'POST', { token: token('phoneonly') });
  const order = await newOrder({ email: 'someone.else@example.invalid', phone: '(406) 555-0177', }, { fulfillmentMethod: 'delivery' });
  await orders.setStatus(order._id, 'Out for Delivery', 'Staff');
  const [message] = sentTo(token('phoneonly'));
  assert.equal(message.title, 'On its way');
});

test('order updates turned off, or signed out: nothing sent', async () => {
  const session = await signedIn({ email: 'push.three@example.invalid' });
  await call('/account/push-device', session, 'POST', { token: token('three'), orderUpdates: false });
  const order = await newOrder({ email: 'push.three@example.invalid' });
  await orders.setStatus(order._id, 'In Progress', 'Staff');
  assert.equal(sentTo(token('three')).length, 0);
  // The app registering again on launch keeps it off.
  await call('/account/push-device', session, 'POST', { token: token('three') });
  assert.equal((await push.devices.findOne({ token: token('three') })).orderUpdates, false);

  await call('/account/push-device', session, 'POST', { token: token('three'), orderUpdates: true });
  await call('/account/push-device', session, 'DELETE', { token: token('three') });
  await orders.setStatus(order._id, 'Ready', 'Staff');
  assert.equal(sentTo(token('three')).length, 0);
});

test("someone else can't take a phone off another account", async () => {
  const owner = await signedIn({ email: 'push.owner@example.invalid' });
  const other = await signedIn({ email: 'push.other@example.invalid' });
  await call('/account/push-device', owner, 'POST', { token: token('owned') });
  await call('/account/push-device', other, 'DELETE', { token: token('owned') });
  assert.ok(await push.devices.findOne({ token: token('owned') }));
});

test('test-mode orders send nothing', async () => {
  const session = await signedIn({ email: 'push.test@example.invalid' });
  await call('/account/push-device', session, 'POST', { token: token('testmode') });
  const order = await newOrder({ email: 'push.test@example.invalid' }, { paymentTestMode: true });
  await orders.setStatus(order._id, 'In Progress', 'Staff');
  assert.equal(sentTo(token('testmode')).length, 0);
});

test('live sends go to Expo, and uninstalled phones are dropped', async () => {
  const calls = [];
  push.setTransport(async (messages) => {
    calls.push(messages);
    return messages.map((message) => (message.to === token('gone') ? { status: 'error', details: { error: 'DeviceNotRegistered' } } : { status: 'ok', id: 'ticket' }));
  });
  const session = await signedIn({ email: 'push.live@example.invalid' });
  await call('/account/push-device', session, 'POST', { token: token('gone') });
  const results = await push.send([{ to: token('gone'), title: 'Hi', body: 'There' }], { dryRun: false });
  assert.equal(calls.length, 1);
  assert.equal(results[0].status, 'error');
  assert.equal(await push.devices.findOne({ token: token('gone') }), null);
});

test('what each status says', () => {
  const order = { _id: 'abc123def456', storeName: 'Downtown', fulfillmentMethod: 'pickup' };
  assert.equal(push.orderMessage(order, 'Paid'), null);
  assert.equal(push.orderMessage(order, 'Completed'), null);
  assert.match(push.orderMessage(order, 'Ready').body, /#DEF456 is ready at Downtown/);
  assert.equal(push.orderMessage({ ...order, fulfillmentMethod: 'delivery' }, 'Ready').title, 'Your order is ready');
  assert.equal(push.orderMessage(order, 'Cancelled').title, 'Order cancelled');
});
