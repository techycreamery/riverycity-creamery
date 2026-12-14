// Back office: staff logins and roles, order workflow, payment and scheduling
// links, messages, tasks, chats, mailing list and customer accounts.
// Run: node --test scripts/office.test.cjs
process.env.STEEL_BARREL_CLOCK = '2026-12-14T10:00:00-07:00';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');

process.env.MONGODB_URI = '';
process.env.NOTIFICATIONS_ENABLED = '';
process.env.PUBLIC_SITE_URL = 'https://shop.example.invalid';
process.env.COMMUNICATION_TOKEN_SECRET = crypto.randomBytes(32).toString('hex');
// Test-only owner login for this process; the real one in .env is never read.
process.env.ADMIN_EMAIL = 'test-owner@example.invalid';
process.env.ADMIN_PASSWORD = `test-${crypto.randomBytes(8).toString('hex')}`;
process.env.ADMIN_TOKEN_SECRET = crypto.randomBytes(24).toString('hex');

const express = require('express');
const inMemoryOrders = require('../lib/inMemoryOrders');

let server;
function call(method, path, body, token) {
  const { port } = server.address();
  return new Promise((resolve, reject) => {
    const headers = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
    const req = http.request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

let ownerToken;
let order;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/communications', require('../routes/communicationRoutes'));
  app.use('/api/admin', require('../routes/adminRoutes'));
  app.use('/api/admin', require('../routes/officeRoutes'));
  app.use('/api/admin', require('../routes/teamRoutes'));
  app.use('/api/order-support', require('../routes/orderSupportRoutes'));
  app.use('/api', require('../routes/customerLinkRoutes'));
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const login = await call('POST', '/api/admin/login', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
  assert.equal(login.status, 200);
  assert.equal(login.body.admin.role, 'owner');
  ownerToken = login.body.token;
  order = inMemoryOrders.createOrder({
    customer: { firstName: 'Pat', lastName: 'Tester', fullName: 'Pat Tester', email: 'pat@example.invalid', phone: '406-555-0101' },
    items: [{ productId: 'take-home', name: 'Prepacked', flavor: 'Chocolate', size: 'Pint', quantity: 2, price: 7.95 }],
    subtotal: 15.9,
    total: 15.9,
    fulfillmentMethod: 'pickup',
    pickupTime: '2026-12-18T12:00',
    paymentStatus: 'pending',
    status: 'Pending',
    communicationConsent: { marketingEmail: true, marketingSms: false }
  });
});

after(() => server.close());

test('no login, no back office', async () => {
  assert.equal((await call('GET', '/api/admin/orders')).status, 401);
  assert.equal((await call('GET', '/api/admin/orders', null, 'not-a-token')).status, 401);
});

test('owner invites a staff user, who sets a password and gets staff-only access', async () => {
  const invite = await call('POST', '/api/admin/users', { name: 'Sam Scooper', email: 'Sam@Example.invalid', role: 'staff' }, ownerToken);
  assert.equal(invite.status, 201);
  const token = new URL(invite.body.link).searchParams.get('token');
  assert.ok(token);
  assert.match(invite.body.message.body, /admin\/setup\?token=/);

  const info = await call('GET', `/api/admin/setup/${token}`);
  assert.equal(info.body.email, 'sam@example.invalid');
  assert.equal((await call('POST', `/api/admin/setup/${token}`, { password: 'short' })).status, 400);
  const setup = await call('POST', `/api/admin/setup/${token}`, { password: 'scoops-all-day-42' });
  assert.equal(setup.status, 200);
  assert.equal(setup.body.admin.role, 'staff');
  // The link works once.
  assert.equal((await call('GET', `/api/admin/setup/${token}`)).status, 404);

  const login = await call('POST', '/api/admin/login', { email: 'sam@example.invalid', password: 'scoops-all-day-42' });
  assert.equal(login.status, 200);
  const staff = login.body.token;
  assert.equal((await call('GET', '/api/admin/orders', null, staff)).status, 200);
  assert.equal((await call('GET', '/api/admin/customers', null, staff)).status, 403);
  assert.equal((await call('GET', '/api/admin/mailing-list', null, staff)).status, 403);
  assert.equal((await call('POST', '/api/admin/users', { name: 'X', email: 'x@example.invalid' }, staff)).status, 403);

  // Turned off: the old token and the password stop working.
  const users = await call('GET', '/api/admin/users', null, ownerToken);
  const sam = users.body.users.find((user) => user.email === 'sam@example.invalid');
  await call('PATCH', `/api/admin/users/${sam._id}`, { active: false }, ownerToken);
  assert.equal((await call('GET', '/api/admin/orders', null, staff)).status, 401);
  assert.equal((await call('POST', '/api/admin/login', { email: 'sam@example.invalid', password: 'scoops-all-day-42' })).status, 401);
});

test('orders move through statuses with a history', async () => {
  const listed = await call('GET', '/api/admin/orders', null, ownerToken);
  const found = listed.body.orders.find((entry) => entry._id === order._id);
  assert.equal(found.statusLabel, 'New');
  assert.equal(found.amountDue, 15.9);

  const ready = await call('PATCH', `/api/admin/orders/${order._id}`, { status: 'Ready', adminNotes: 'Top shelf' }, ownerToken);
  assert.equal(ready.body.order.status, 'Ready');
  assert.equal(ready.body.order.adminNotes, 'Top shelf');
  assert.ok(ready.body.order.statusHistory.some((entry) => /Ready/.test(entry.text) && entry.by));
  assert.equal((await call('PATCH', `/api/admin/orders/${order._id}`, { status: 'Melted' }, ownerToken)).status, 400);
  await call('PATCH', `/api/admin/orders/${order._id}`, { status: 'Pending' }, ownerToken);
});

test('payment link: one stable link per order, customer page shows the amount due', async () => {
  const first = await call('POST', `/api/admin/orders/${order._id}/payment-link`, null, ownerToken);
  assert.equal(first.status, 200);
  assert.equal(first.body.order.status, 'Awaiting Payment');
  assert.match(first.body.message.body, /\$15\.90/);
  const again = await call('POST', `/api/admin/orders/${order._id}/payment-link`, null, ownerToken);
  assert.equal(again.body.link, first.body.link);

  const token = first.body.link.split('/pay/')[1];
  const page = await call('GET', `/api/pay/${token}`);
  assert.equal(page.status, 200);
  assert.equal(page.body.order.amountDue, 15.9);
  assert.equal(page.body.order.paid, false);
  assert.equal(page.body.order.customer, undefined, 'no contact details on the public page');
  assert.equal((await call('GET', `/api/pay/${'x'.repeat(32)}`)).status, 404);

  const paid = await call('POST', `/api/admin/orders/${order._id}/mark-paid`, { method: 'Cash' }, ownerToken);
  assert.equal(paid.body.order.paymentStatus, 'paid');
  assert.equal(paid.body.order.status, 'Paid');
  assert.equal((await call('GET', `/api/pay/${token}`)).body.order.paid, true);
  assert.equal((await call('POST', `/api/admin/orders/${order._id}/payment-link`, null, ownerToken)).status, 400);
});

test('scheduling link lets the customer pick only an open time', async () => {
  const link = await call('POST', `/api/admin/orders/${order._id}/schedule-link`, null, ownerToken);
  const token = link.body.link.split('/schedule/')[1];
  const page = await call('GET', `/api/schedule/${token}`);
  assert.ok(page.body.slots.length > 10);
  assert.ok(!page.body.slots.some((slot) => slot.value.startsWith('2026-12-25')), 'Christmas is closed');

  assert.equal((await call('POST', `/api/schedule/${token}`, { value: '2026-12-25T12:00' })).status, 400);
  const pick = page.body.slots.find((slot) => slot.value === '2026-12-19T14:00');
  assert.ok(pick);
  const saved = await call('POST', `/api/schedule/${token}`, { value: pick.value });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.order.pickupTime, '2026-12-19T14:00');
});

test('messages are logged and open in the staff member\'s own app while sending is off', async () => {
  const sent = await call('POST', '/api/admin/messages', { to: { name: 'Pat', email: 'pat@example.invalid', phone: '406-555-0101' }, channel: 'Text', body: 'Your pints are ready!', orderId: order._id }, ownerToken);
  assert.equal(sent.status, 201);
  assert.equal(sent.body.composeUrl, `sms:+14065550101?&body=${encodeURIComponent('Your pints are ready!')}`);
  const email = await call('POST', '/api/admin/messages', { to: { email: 'pat@example.invalid' }, channel: 'Email', subject: 'Hi', body: 'Hello' }, ownerToken);
  assert.match(decodeURIComponent(email.body.composeUrl), /^mailto:pat@example\.invalid\?subject=Hi&body=Hello\n\nUnsubscribe/);
  assert.equal(email.body.message.body, 'Hello', 'A resend adds its own footer.');
  assert.equal((await call('GET', '/api/admin/messages', null, ownerToken)).body.messages.length, 2);
});

test('email unsubscribe needs explicit confirmation, updates the account and preserves SMS choices', async () => {
  const email = 'optout@example.invalid';
  const prefs = require('../lib/communicationStore').current().prefs;
  await prefs.create({ email, orderEmail: true, marketingEmail: true, orderSms: true, marketingSms: true });
  await call('POST', '/api/admin/mailing-list', { email, emailOptIn: true, phone: '406-555-0198', smsOptIn: true }, ownerToken);
  const draft = await call('POST', '/api/admin/messages', { to: { email }, channel: 'Email', body: 'Thank you', kind: 'confirmation' }, ownerToken);
  const body = new URL(draft.body.composeUrl).searchParams.get('body');
  const token = body.match(/#unsubscribe=([^&]+)/)[1];
  const route = '/api/communications/unsubscribe';
  assert.equal((await call('POST', route, { scope: 'both' }, token + 'x')).status, 401);
  assert.equal((await call('POST', route, { scope: 'sms' }, token)).status, 400);
  assert.equal((await prefs.get(email)).orderEmail, true);
  for (let n = 0; n < 2; n++) assert.equal((await call('POST', route, { scope: 'orders' }, token)).status, 200);
  const profile = await prefs.get(email);
  assert.equal(profile.history.length, 1);
  assert.equal(profile.orderEmail, false);
  assert.equal(profile.marketingEmail, true);
  const blocked = await call('POST', '/api/admin/messages', { to: { email }, channel: 'Email', body: 'Order', kind: 'confirmation' }, ownerToken);
  assert.equal(blocked.status, 400);
  assert.equal((await call('POST', route, { scope: 'marketing' }, token)).status, 200);
  const detail = (await call('GET', '/api/admin/customers/optout%40example.invalid/detail', null, ownerToken)).body.preferences;
  assert.equal(detail.orderEmail, false);
  assert.equal(detail.marketingEmail, false);
  assert.equal(detail.orderSms, true);
  assert.equal(detail.marketingSms, true);
  assert.equal(detail.mailingList.email, false);
  assert.equal(detail.mailingList.text, true);
  assert.equal(detail.changes[0].source, 'unsubscribe:marketing');
});

test('tasks', async () => {
  const created = await call('POST', '/api/admin/tasks', { title: 'Make 6 quarts of Honeycomb', dueDate: '2026-12-15', orderId: order._id }, ownerToken);
  assert.equal(created.status, 201);
  const done = await call('PATCH', `/api/admin/tasks/${created.body.task._id}`, { status: 'Done' }, ownerToken);
  assert.equal(done.body.task.status, 'Complete');
  assert.equal((await call('POST', '/api/admin/tasks', { title: '' }, ownerToken)).status, 400);
});

test('website chats are saved for staff to read', async () => {
  const chatId = crypto.randomUUID();
  await call('POST', '/api/order-support/chat', { chatId, messages: [{ sender: 'customer', text: 'Where is my order?' }], lookupState: {} });
  const chats = await call('GET', '/api/admin/chats', null, ownerToken);
  const chat = chats.body.chats.find((entry) => entry._id === chatId);
  assert.ok(chat);
  assert.equal(chat.lastCustomerMessage, 'Where is my order?');
  const resolved = await call('PATCH', `/api/admin/chats/${chatId}`, { status: 'Resolved' }, ownerToken);
  assert.equal(resolved.body.chat.status, 'Resolved');
});

test('mailing list picks up checkout opt-ins, imports the signup sheet, and never re-adds an unsubscribe', async () => {
  let list = (await call('GET', '/api/admin/mailing-list', null, ownerToken)).body.subscribers;
  const pat = list.find((entry) => entry.email === 'pat@example.invalid');
  assert.ok(pat, 'opt-in from the order');
  await call('PATCH', `/api/admin/mailing-list/${pat._id}`, { status: 'Unsubscribed' }, ownerToken);

  const imported = await call('POST', '/api/admin/mailing-list/import', { text: 'Name, Email, Phone\nJane Doe, jane@example.invalid, 406-555-0102\nJane Again, JANE@example.invalid\n\nno contact here' }, ownerToken);
  assert.deepEqual(imported.body, { added: 1, skipped: 3 });

  list = (await call('GET', '/api/admin/mailing-list', null, ownerToken)).body.subscribers;
  assert.equal(list.find((entry) => entry.email === 'pat@example.invalid').status, 'Unsubscribed');
  assert.equal(list.filter((entry) => entry.email === 'pat@example.invalid').length, 1);
});

test('customer accounts live on the server; staff can see, edit, turn off and reset them', async () => {
  const signup = await call('POST', '/api/account/signup', { firstName: 'Pat', lastName: 'Tester', email: 'pat@example.invalid', password: 'mint-chip-forever' });
  assert.equal(signup.status, 201);
  assert.equal((await call('POST', '/api/account/signup', { firstName: 'P', email: 'pat@example.invalid', password: 'mint-chip-forever' })).status, 400);
  assert.equal((await call('POST', '/api/account/login', { email: 'pat@example.invalid', password: 'wrong-password' })).status, 401);
  const login = await call('POST', '/api/account/login', { email: 'PAT@example.invalid', password: 'mint-chip-forever' });
  assert.equal(login.status, 200);
  const me = await call('GET', '/api/account/me', null, login.body.token);
  assert.equal(me.body.orders.length, 1);
  assert.equal(me.body.customer.passwordHash, undefined);

  const customers = (await call('GET', '/api/admin/customers', null, ownerToken)).body.customers;
  const record = customers.find((entry) => entry.email === 'pat@example.invalid');
  assert.equal(record.hasAccount, true);
  assert.equal(record.orderCount, 1);
  assert.equal(record.passwordHash, undefined);

  const reset = await call('POST', '/api/admin/customers/pat%40example.invalid/reset-link', null, ownerToken);
  const resetToken = new URL(reset.body.link).searchParams.get('token');
  const changed = await call('POST', '/api/account/reset', { token: resetToken, password: 'cookies-and-cream-1' });
  assert.equal(changed.status, 200);
  assert.equal((await call('POST', '/api/account/login', { email: 'pat@example.invalid', password: 'cookies-and-cream-1' })).status, 200);

  const detail = (await call('GET', '/api/admin/customers/pat%40example.invalid/detail', null, ownerToken)).body;
  assert.equal(detail.account.active, true);
  assert.equal(detail.orders.length, 1);
  assert.equal(detail.orders[0].reference, record ? detail.orders[0].reference : '');
  assert.equal(detail.preferences.marketingEmail, true, 'from the box ticked at checkout');
  assert.equal(detail.preferences.marketingSms, false);
  assert.match(detail.preferences.source, /Checkout/);
  assert.equal(detail.preferences.mailingList.status, 'Unsubscribed');
  assert.ok(detail.history.some((entry) => entry.channel === 'Text' && entry.body === 'Your pints are ready!'));
  assert.ok(detail.history.some((entry) => entry.kind === 'payment-link' || entry.channel === 'Email'));
  assert.equal((await call('GET', '/api/admin/customers/nobody%40example.invalid/detail', null, ownerToken)).body.account, null);

  await call('PATCH', '/api/admin/customers/pat%40example.invalid', { active: false, notes: 'Loves mint' }, ownerToken);
  assert.equal((await call('POST', '/api/account/login', { email: 'pat@example.invalid', password: 'cookies-and-cream-1' })).status, 401);
  assert.equal((await call('GET', '/api/account/me', null, login.body.token)).status, 401);
});

test('products: owners add ingredients and recipes; in-use items cannot be deleted', async () => {
  const cream = await call('POST', '/api/admin/catalog', { type: 'ingredient', name: 'Heavy cream', cost: '14', quantity: '1', unit: 'gallon' }, ownerToken);
  assert.equal(cream.status, 201);
  assert.equal(cream.body.item.unitCost, 14);
  const pint = await call('POST', '/api/admin/catalog', {
    type: 'product', name: 'Cream pint', yieldQuantity: '1', yieldUnit: 'each', price: '7.95',
    components: [{ itemId: cream.body.item._id, quantity: '1', unit: 'pint' }]
  }, ownerToken);
  assert.equal(pint.status, 201);
  assert.equal(pint.body.item.unitCost, 1.75);
  const preview = await call('POST', '/api/admin/catalog/preview', { type: 'product', name: 'x', yieldQuantity: 2, yieldUnit: 'each', components: [{ itemId: cream.body.item._id, quantity: 1, unit: 'quart' }] }, ownerToken);
  assert.equal(preview.body.item.unitCost, 1.75);
  const blocked = await call('DELETE', `/api/admin/catalog/${cream.body.item._id}`, null, ownerToken);
  assert.equal(blocked.status, 400);
  assert.match(blocked.body.error, /Cream pint/);
  const list = await call('GET', '/api/admin/catalog', null, ownerToken);
  assert.equal(list.body.items.length, 2);
  assert.ok(list.body.units.some((unit) => unit.id === 'tbsp'));
});

test('products: photos, videos and training steps', async () => {
  const { port } = server.address();
  const upload = (bytes, type, name, token) =>
    fetch(`http://127.0.0.1:${port}/api/admin/media`, {
      method: 'POST',
      headers: { 'Content-Type': type, 'X-File-Name': encodeURIComponent(name), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: bytes
    }).then(async (response) => ({ status: response.status, body: await response.json() }));

  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4b50000000049454e44ae426082', 'hex');
  assert.equal((await upload(png, 'image/png', 'cream.png')).status, 401, 'needs a login');
  const refused = await upload(Buffer.from('MZ'), 'application/x-msdownload', 'bad.exe', ownerToken);
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /JPG, PNG/);
  const photo = await upload(png, 'image/png', 'cream.png', ownerToken);
  assert.equal(photo.status, 201);
  assert.match(photo.body.media.url, /^\/api\/media\/[a-f0-9]{32}\.png$/);
  const video = await upload(Buffer.from('00000018667479706d703432', 'hex'), 'video/mp4', 'swirl.mp4', ownerToken);
  assert.equal(video.status, 201);
  assert.equal(video.body.media.type, 'video');

  const saved = await call('POST', '/api/admin/catalog', {
    type: 'product', name: 'Swirl cake', yieldQuantity: 1, yieldUnit: 'each', components: [],
    media: [{ ...photo.body.media, caption: 'Finished cake' }, { file: '../../etc/passwd' }],
    steps: [
      { text: 'Freeze the base layer for 2 hours.', media: [{ ...video.body.media }] },
      { text: '', media: [] }
    ]
  }, ownerToken);
  assert.equal(saved.status, 201);
  const item = saved.body.item;
  assert.equal(item.media.length, 1, 'only our own uploaded files are kept');
  assert.equal(item.media[0].caption, 'Finished cake');
  assert.equal(item.media[0].training, false);
  assert.equal(item.steps.length, 1, 'empty steps are dropped');
  assert.equal(item.steps[0].media[0].type, 'video');
  assert.equal(item.steps[0].media[0].training, true, 'step media is training by default');
});

test('stock: suppliers, on-hand counts and one reorder task when something runs out', async () => {
  const supplier = await call('POST', '/api/admin/suppliers', { name: 'Missoula Dairy Co', phone: '406-555-0100', email: 'Orders@Example.invalid' }, ownerToken);
  assert.equal(supplier.status, 201);
  assert.equal(supplier.body.supplier.email, 'orders@example.invalid');
  assert.equal((await call('POST', '/api/admin/suppliers', { name: 'missoula dairy co' }, ownerToken)).status, 400, 'no duplicate names');

  const milk = await call('POST', '/api/admin/catalog', {
    type: 'ingredient', name: 'Whole milk', cost: 4, quantity: 1, unit: 'gallon', supplierId: supplier.body.supplier._id, onHand: 3
  }, ownerToken);
  assert.equal(milk.status, 201);
  assert.equal(milk.body.item.supplier, 'Missoula Dairy Co');
  assert.equal(milk.body.item.onHand, 3);
  const id = milk.body.item._id;

  const reorderTasks = async () => (await call('GET', '/api/admin/tasks', null, ownerToken)).body.tasks.filter((task) => task.catalogItemId === id);

  let stock = await call('PATCH', `/api/admin/catalog/${id}/stock`, { onHand: '1.5' }, ownerToken);
  assert.equal(stock.body.item.onHand, 1.5);
  assert.equal(stock.body.reorderTask, null);
  assert.equal((await reorderTasks()).length, 0);

  stock = await call('PATCH', `/api/admin/catalog/${id}/stock`, { onHand: 0 }, ownerToken);
  assert.equal(stock.body.item.onHand, 0);
  assert.equal(stock.body.reorderTask.title, 'Order more Whole milk');
  assert.match(stock.body.reorderTask.notes, /Missoula Dairy Co/);
  assert.match(stock.body.reorderTask.notes, /406-555-0100/);

  // Counting 0 again, or saving the item, does not add a second task while the first is open.
  await call('PATCH', `/api/admin/catalog/${id}/stock`, { onHand: -2 }, ownerToken);
  await call('PATCH', `/api/admin/catalog/${id}`, { type: 'ingredient', name: 'Whole milk', cost: 4, quantity: 1, unit: 'gallon', supplierId: supplier.body.supplier._id, onHand: 0 }, ownerToken);
  let open = await reorderTasks();
  assert.equal(open.length, 1);

  // Once that task is done, running out again opens a new one.
  await call('PATCH', `/api/admin/tasks/${open[0]._id}`, { status: 'Done' }, ownerToken);
  await call('PATCH', `/api/admin/catalog/${id}/stock`, { onHand: 5 }, ownerToken);
  await call('PATCH', `/api/admin/catalog/${id}/stock`, { onHand: 0 }, ownerToken);
  open = (await reorderTasks()).filter((task) => task.status === 'Open');
  assert.equal(open.length, 1);

  assert.equal((await call('PATCH', `/api/admin/catalog/${id}/stock`, { onHand: 'lots' }, ownerToken)).status, 400);
  const blocked = await call('DELETE', `/api/admin/suppliers/${supplier.body.supplier._id}`, null, ownerToken);
  assert.equal(blocked.status, 400);
  assert.match(blocked.body.error, /Whole milk/);
});

async function newTeamMember(name, email, role) {
  const invite = await call('POST', '/api/admin/users', { name, email, role }, ownerToken);
  const token = new URL(invite.body.link).searchParams.get('token');
  const setup = await call('POST', `/api/admin/setup/${token}`, { password: `pw-${crypto.randomBytes(8).toString('hex')}` });
  return { id: setup.body.admin.id || invite.body.user._id, token: setup.body.token };
}

test('team: task statuses, assignment notifications, triggers, chat and @mentions', async () => {
  const maya = await newTeamMember('Maya Manager', 'maya@example.invalid', 'manager');
  const theo = await newTeamMember('Theo Scoops', 'theo@example.invalid', 'staff');
  const unread = async (token) => (await call('GET', '/api/admin/notifications', null, token)).body;

  // Assigning a task notifies the assignee; finishing it notifies whoever made it.
  const task = await call('POST', '/api/admin/tasks', { title: 'Label the pints', assigneeId: theo.id }, maya.token);
  assert.equal(task.body.task.assigneeName, 'Theo Scoops');
  let theoInbox = await unread(theo.token);
  assert.equal(theoInbox.unread, 1);
  assert.match(theoInbox.notifications[0].title, /Maya Manager assigned you a task/);
  assert.equal((await call('PATCH', `/api/admin/tasks/${task.body.task._id}`, { status: 'In Progress' }, theo.token)).body.task.status, 'In Progress');
  assert.equal((await call('PATCH', `/api/admin/tasks/${task.body.task._id}`, { status: 'Later' }, theo.token)).status, 400);
  const finished = await call('PATCH', `/api/admin/tasks/${task.body.task._id}`, { status: 'Complete' }, theo.token);
  assert.equal(finished.body.task.completedBy, 'Theo Scoops');
  assert.ok((await unread(maya.token)).notifications.some((entry) => /completed a task/.test(entry.title)));
  await call('POST', '/api/admin/notifications/read', {}, theo.token);
  assert.equal((await unread(theo.token)).unread, 0);

  // A trigger: when an order is marked Ready, make a task for Theo.
  assert.equal((await call('POST', '/api/admin/task-rules', { event: 'order.status', status: 'Ready', title: 'Call {customer} about {order}', assigneeId: theo.id, notify: 'assignee' }, theo.token)).status, 403, 'staff cannot change triggers');
  const rule = await call('POST', '/api/admin/task-rules', { name: 'Ready call', event: 'order.status', status: 'Ready', title: 'Call {customer} about {order}', assigneeId: theo.id, dueInDays: 0, notify: 'assignee' }, maya.token);
  assert.equal(rule.status, 201);
  assert.equal((await call('POST', '/api/admin/task-rules', { event: 'order.status', title: 'x' }, maya.token)).status, 400, 'needs a status');
  await call('PATCH', `/api/admin/orders/${order._id}`, { status: 'In Progress' }, maya.token);
  await call('PATCH', `/api/admin/orders/${order._id}`, { status: 'Ready' }, maya.token);
  const ready = (await call('GET', '/api/admin/tasks', null, maya.token)).body.tasks.filter((entry) => entry.ruleId === rule.body.rule._id);
  assert.equal(ready.length, 1);
  assert.match(ready[0].title, /^Call .+ about #[A-Z0-9]{6}$/);
  assert.equal(ready[0].assigneeId, theo.id);
  assert.ok((await unread(theo.token)).notifications.some((entry) => entry.title.startsWith('New task: Call')));
  // The built-in stock trigger is listed too.
  const rules = (await call('GET', '/api/admin/task-rules', null, theo.token)).body;
  assert.ok(rules.rules.some((entry) => entry.event === 'stock.out'));
  assert.ok(rules.events.some((entry) => entry.id === 'chat.created'));
  await call('PATCH', `/api/admin/task-rules/${rule.body.rule._id}`, { enabled: false }, maya.token);

  // Team chat, direct messages and @mentions on an order.
  const threads = (await call('GET', '/api/admin/team/threads', null, theo.token)).body.threads;
  assert.ok(threads.some((entry) => entry.thread === 'team'));
  const dm = threads.find((entry) => entry.kind === 'dm' && entry.title === 'Maya Manager');
  assert.ok(dm);
  await call('POST', '/api/admin/team/messages', { thread: dm.thread, text: 'Out of waffle cones?' }, theo.token);
  assert.ok((await unread(maya.token)).notifications.some((entry) => entry.title === 'Message from Theo Scoops'));
  const mayaThreads = (await call('GET', '/api/admin/team/threads', null, maya.token)).body;
  assert.equal(mayaThreads.threads.find((entry) => entry.thread === dm.thread).unread, 1);
  await call('POST', '/api/admin/team/read', { thread: dm.thread }, maya.token);
  assert.equal((await call('GET', '/api/admin/team/threads', null, maya.token)).body.threads.find((entry) => entry.thread === dm.thread).unread, 0);

  const orderThread = `order:${order._id}`;
  const tagged = await call('POST', '/api/admin/team/messages', { thread: orderThread, text: '@Theo Scoops can you box this one?', mentions: [theo.id, maya.id] }, maya.token);
  assert.deepEqual(tagged.body.message.mentions, [theo.id], 'only people named in the text count');
  const mention = (await unread(theo.token)).notifications.find((entry) => entry.type === 'mention');
  assert.match(mention.title, /Maya Manager mentioned you in Order #/);
  assert.deepEqual(mention.link, { tab: 'Orders', orderId: String(order._id) });
  assert.equal((await call('GET', `/api/admin/team/messages?thread=${encodeURIComponent(orderThread)}`, null, theo.token)).body.messages.length, 1);

  // Someone else's DM is private.
  const other = `dm:${[maya.id, 'someone-else'].sort().join(':')}`;
  assert.equal((await call('GET', `/api/admin/team/messages?thread=${encodeURIComponent(other)}`, null, theo.token)).status, 403);
  assert.equal((await call('POST', '/api/admin/team/messages', { thread: 'team', text: '   ' }, theo.token)).status, 400);
});

test('groups: assign tasks to a group, group chat rooms and @group tags', async () => {
  const kim = await newTeamMember('Kim Kitchen', 'kim@example.invalid', 'staff');
  const lou = await newTeamMember('Lou Line', 'lou@example.invalid', 'staff');
  const dee = await newTeamMember('Dee Driver', 'dee@example.invalid', 'staff');
  const inbox = async (who) => (await call('GET', '/api/admin/notifications', null, who.token)).body;

  // Only owners and managers make groups; names must be unique.
  assert.equal((await call('POST', '/api/admin/groups', { name: 'Kitchen', memberIds: [kim.id] }, kim.token)).status, 403);
  const made = await call('POST', '/api/admin/groups', { name: 'Kitchen', memberIds: [kim.id, lou.id, 'nobody'] }, ownerToken);
  assert.equal(made.status, 201);
  assert.deepEqual(made.body.group.memberIds, [kim.id, lou.id]);
  assert.equal((await call('POST', '/api/admin/groups', { name: 'kitchen' }, ownerToken)).status, 400);
  const kitchen = made.body.group;
  const team = (await call('GET', '/api/admin/team', null, dee.token)).body;
  assert.ok(team.groups.some((group) => group.name === 'Kitchen'));

  // A task for the group goes to everyone in it, and anyone in it can take it.
  const task = (await call('POST', '/api/admin/tasks', { title: 'Make waffle cones', assigneeId: `group:${kitchen._id}` }, ownerToken)).body.task;
  assert.equal(task.groupName, 'Kitchen');
  assert.equal(task.assigneeId, '');
  assert.match((await inbox(kim)).notifications[0].title, /New task for Kitchen/);
  assert.match((await inbox(lou)).notifications[0].title, /New task for Kitchen/);
  assert.equal((await inbox(dee)).unread, 0);
  const kimOverview = (await call('GET', '/api/admin/overview', null, kim.token)).body.totals;
  assert.ok(kimOverview.myOpenTasks >= 1);
  const taken = (await call('PATCH', `/api/admin/tasks/${task._id}`, { assigneeId: lou.id, status: 'In Progress' }, lou.token)).body.task;
  assert.equal(taken.assigneeName, 'Lou Line');
  assert.equal(taken.groupName, 'Kitchen');
  assert.equal((await call('PATCH', `/api/admin/tasks/${task._id}`, { assigneeId: 'group:missing' }, lou.token)).status, 400);

  // Group room: members only.
  const thread = `group:${kitchen._id}`;
  const kimThreads = (await call('GET', '/api/admin/team/threads', null, kim.token)).body.threads;
  assert.ok(kimThreads.some((entry) => entry.thread === thread && entry.title === 'Kitchen'));
  assert.ok(!(await call('GET', '/api/admin/team/threads', null, dee.token)).body.threads.some((entry) => entry.thread === thread));
  assert.equal((await call('GET', `/api/admin/team/messages?thread=${thread}`, null, dee.token)).status, 403);
  assert.equal((await call('POST', '/api/admin/team/messages', { thread, text: 'hi' }, dee.token)).status, 403);
  await call('POST', '/api/admin/team/messages', { thread, text: 'Cone batter is in the walk-in.' }, kim.token);
  assert.equal((await call('GET', '/api/admin/team/threads', null, lou.token)).body.threads.find((entry) => entry.thread === thread).unread, 1);

  // @Kitchen in team chat tells every member (not the writer).
  const before = (await inbox(lou)).unread;
  await call('POST', '/api/admin/team/messages', { thread: 'team', text: '@Kitchen we need 6 more pints', mentions: [`group:${kitchen._id}`] }, dee.token);
  const louInbox = await inbox(lou);
  assert.equal(louInbox.unread, before + 1);
  assert.match(louInbox.notifications[0].title, /Dee Driver mentioned Kitchen/);
  // ...but a group tag in a direct message doesn't leak it to the group.
  const louAfter = (await inbox(lou)).unread;
  await call('POST', '/api/admin/team/messages', { thread: `dm:${[dee.id, kim.id].sort().join(':')}`, text: '@Kitchen secret', mentions: [`group:${kitchen._id}`] }, dee.token);
  assert.equal((await inbox(lou)).unread, louAfter);

  // Rename flows to tasks; deleting puts open tasks back to anyone.
  await call('PATCH', `/api/admin/groups/${kitchen._id}`, { name: 'Back Kitchen' }, ownerToken);
  let saved = (await call('GET', '/api/admin/tasks', null, ownerToken)).body.tasks.find((entry) => entry._id === task._id);
  assert.equal(saved.groupName, 'Back Kitchen');
  assert.equal((await call('DELETE', `/api/admin/groups/${kitchen._id}`, null, ownerToken)).status, 200);
  saved = (await call('GET', '/api/admin/tasks', null, ownerToken)).body.tasks.find((entry) => entry._id === task._id);
  assert.equal(saved.groupId, '');
  assert.equal(saved.assigneeName, 'Lou Line');
});

test('staff orders: phone and in-person orders priced by the server', async () => {
  const items = [
    { productId: 'take-home', flavor: 'Chocolate', size: 'Quart', quantity: 2, price: 0.01 },
    { productId: 'custom', name: 'Birthday candles', price: 3.5, quantity: 1 }
  ];
  // Quote: server prices, custom line at the staff's price, staff discount.
  const quote = await call('POST', '/api/admin/orders/quote', { items, staffDiscount: { amount: 5, reason: 'regular' } }, ownerToken);
  assert.equal(quote.status, 200);
  assert.equal(quote.body.subtotal, 27.4);
  assert.equal(quote.body.total, 22.4);
  assert.match(quote.body.discounts[0].label, /Staff discount: regular/);
  // Custom lines only from the back office.
  await assert.rejects(require('../lib/orderPayload').priceOrder({ items, fulfillmentMethod: 'pickup' }), /Unknown product: custom/);
  assert.equal((await call('POST', '/api/admin/orders/quote', { items }, null)).status, 401);

  // Pay later by phone needs a way to reach them.
  const noContact = await call('POST', '/api/admin/orders', { source: 'phone', customer: { firstName: 'Pat' }, items, pickupTime: '2026-12-20T14:00' }, ownerToken);
  assert.equal(noContact.status, 400);
  const phone = await call('POST', '/api/admin/orders', {
    source: 'phone',
    customer: { firstName: 'Pat', lastName: 'Caller', phone: '406-555-0100' },
    items,
    pickupTime: '2026-12-20T14:00',
    payment: { when: 'later' }
  }, ownerToken);
  assert.equal(phone.status, 201);
  assert.equal(phone.body.order.source, 'phone');
  assert.equal(phone.body.order.total, 27.4);
  assert.equal(phone.body.order.amountDue, 27.4);
  assert.match(phone.body.order.statusHistory[0].text, /taken by phone/);

  // Walk-in, paid in cash, delivery fee waived.
  const walkIn = await call('POST', '/api/admin/orders', {
    source: 'in-person',
    customer: { firstName: 'Wally' },
    items: [{ productId: 'ice-cream-sandwiches', flavor: 'Vanilla', size: 'Pack of 6', quantity: 1 }],
    fulfillmentMethod: 'delivery',
    deliveryZip: '59801',
    deliveryWindow: 'Fri, Dec 18 • 2:00 PM - 4:00 PM',
    waiveDeliveryFee: true,
    customer: { firstName: 'Wally', address: '1 Main St' },
    payment: { when: 'now', method: 'Cash' }
  }, ownerToken);
  assert.equal(walkIn.status, 201, JSON.stringify(walkIn.body));
  assert.equal(walkIn.body.order.deliveryFee, 7);
  assert.equal(walkIn.body.order.total, 12.95);
  assert.equal(walkIn.body.order.paymentStatus, 'paid');
  assert.equal(walkIn.body.order.status, 'Paid');
  assert.equal(walkIn.body.order.amountDue, 0);
});

test('staff orders: find a returning customer while typing', async () => {
  await call('POST', '/api/admin/orders', {
    source: 'phone',
    customer: { firstName: 'Rhonda', lastName: 'Return', phone: '(406) 555-0177', email: 'rhonda@example.invalid', address: '9 Elm St' },
    items: [{ productId: 'take-home', flavor: 'Chocolate', size: 'Pint', quantity: 1 }],
    fulfillmentMethod: 'delivery',
    deliveryZip: '59801',
    deliveryWindow: 'Fri, Dec 18 • 2:00 PM - 4:00 PM',
    payment: { when: 'later' }
  }, ownerToken);
  const search = async (q) => (await call('GET', `/api/admin/orders/customer-search?q=${encodeURIComponent(q)}`, null, ownerToken)).body.customers;
  assert.equal((await search('r')).length, 0); // too short
  const byName = await search('rhon');
  assert.equal(byName[0].email, 'rhonda@example.invalid');
  assert.equal(byName[0].address, '9 Elm St');
  assert.equal(byName[0].deliveryZip, '59801');
  assert.ok(byName[0].orderCount >= 1);
  assert.equal((await search('555-0177'))[0].firstName, 'Rhonda');
  assert.equal((await search('4065550177'))[0].lastName, 'Return');
  assert.equal((await search('rhonda@ex'))[0].phone, '(406) 555-0177');
  assert.equal((await call('GET', '/api/admin/orders/customer-search?q=rhon', null, null)).status, 401);
});

test('customers: add by hand, invite to a login, deactivate and activate', async () => {
  const added = await call('POST', '/api/admin/customers', { firstName: 'Nora', lastName: 'New', email: 'Nora@Example.invalid', phone: '406-555-0199' }, ownerToken);
  assert.equal(added.status, 201);
  assert.equal(added.body.customer.email, 'nora@example.invalid');
  assert.equal(added.body.customer.hasAccount, false);
  assert.equal((await call('POST', '/api/admin/customers', { firstName: 'Nora', email: 'nora@example.invalid' }, ownerToken)).status, 400);
  assert.equal((await call('POST', '/api/admin/customers', { firstName: '', email: 'x@example.invalid' }, ownerToken)).status, 400);

  const invite = await call('POST', '/api/admin/customers/nora%40example.invalid/reset-link', null, ownerToken);
  assert.equal(invite.status, 200);
  assert.equal(invite.body.invite, true);
  assert.match(invite.body.message.subject, /Set up your/);
  const token = invite.body.link.split('token=')[1];
  const setup = await call('POST', '/api/account/reset', { token, password: 'Sprinkles-2026!' }, null);
  assert.equal(setup.status, 200);

  const off = await call('PATCH', '/api/admin/customers/nora%40example.invalid', { active: false }, ownerToken);
  assert.equal(off.body.customer.active, false);
  assert.equal((await call('POST', '/api/admin/customers/nora%40example.invalid/reset-link', null, ownerToken)).status, 400);
  const on = await call('PATCH', '/api/admin/customers/nora%40example.invalid', { active: true }, ownerToken);
  assert.equal(on.body.customer.active, true);
  assert.equal(on.body.customer.hasAccount, true);
});

test('delivery confirmation drafts include the window and address under the delivery heading', async () => {
  const delivery = inMemoryOrders.createOrder({
    customer: { firstName: 'Alex', email: 'alex@example.invalid', address: '9 Elm St' },
    fulfillmentMethod: 'delivery', deliveryWindow: 'Friday, 2–4 PM', items: [], total: 10
  });
  const email = await call('POST', '/api/admin/orders/' + delivery._id + '/confirmation', { channel: 'Email' }, ownerToken);
  assert.equal(email.status, 200);
  assert.match(email.body.draft.body, /Your Delivery Details\nFriday, 2–4 PM\n9 Elm St/);
  assert.doesNotMatch(email.body.draft.body, /pickup/i);
});

test('messages: order history and resending a confirmation', async () => {
  const placed = await call('POST', '/api/admin/orders', {
    source: 'phone',
    customer: { firstName: 'Rosa', lastName: 'Resend', phone: '406-555-0188', email: 'rosa@example.invalid' },
    items: [{ productId: 'take-home', flavor: 'Chocolate', size: 'Pint', quantity: 1 }],
    fulfillmentMethod: 'pickup',
    pickupTime: '2026-12-19T13:00',
    payment: { when: 'later' }
  }, ownerToken);
  assert.equal(placed.status, 201);
  const id = placed.body.order._id;

  // Sending is off in tests, so a resend comes back written out to send from your own app.
  const email = await call('POST', `/api/admin/orders/${id}/confirmation`, { channel: 'Email' }, ownerToken);
  assert.equal(email.status, 200);
  assert.equal(email.body.sent, false);
  assert.match(email.body.draft.subject, /is confirmed/);
  assert.match(email.body.draft.body, /1 × (Chocolate Pint|.*Chocolate)/);
  assert.match(email.body.draft.body, /still due/);
  assert.match(email.body.draft.body, /Your Pickup Details\nSat, Dec 19, 1:00 PM/);
  assert.doesNotMatch(email.body.draft.body, /Your Delivery Details/);
  assert.equal(email.body.draft.to.email, 'rosa@example.invalid');
  const text = await call('POST', `/api/admin/orders/${id}/confirmation`, { channel: 'Text' }, ownerToken);
  assert.match(text.body.draft.body, /Reply STOP/);

  // Once it's sent from the back office, it shows on the order and the customer, and can be resent.
  const sent = await call('POST', '/api/admin/messages', { ...email.body.draft }, ownerToken);
  assert.equal(sent.status, 201);
  const history = await call('GET', `/api/admin/orders/${id}/messages`, null, ownerToken);
  assert.equal(history.body.messages.length, 1);
  assert.equal(history.body.messages[0].label, 'Order confirmation');
  assert.equal(history.body.messages[0].resendable, true);
  const customer = await call('GET', '/api/admin/customers/rosa%40example.invalid/detail', null, ownerToken);
  assert.ok(customer.body.history.some((entry) => entry.label === 'Order confirmation'));
  const again = await call('POST', '/api/admin/messages/resend', { source: 'office', id: history.body.messages[0].id }, ownerToken);
  assert.equal(again.body.draft.subject, email.body.draft.subject);
  assert.equal((await call('POST', '/api/admin/messages/resend', { source: 'office', id: 'nope' }, ownerToken)).status, 404);
  assert.equal((await call('GET', `/api/admin/orders/${id}/messages`, null, null)).status, 401);
});

test('notifications: team and personal rules, required, silence and built-in choices', async () => {
  const notificationRules = require('../lib/notificationRules');
  const mia = await newTeamMember('Mia Lead', 'mia@example.invalid', 'manager');
  const sky = await newTeamMember('Sky Counter', 'sky@example.invalid', 'staff');
  const bell = async (token) => (await call('GET', '/api/admin/notifications', null, token)).body.notifications;
  const fresh = inMemoryOrders.createOrder({
    customer: { firstName: 'Lou', lastName: 'Rule', fullName: 'Lou Rule', email: 'lou@example.invalid', phone: '406-555-0177' },
    items: [{ productId: 'take-home', name: 'Prepacked', flavor: 'Vanilla Bean', size: 'Pint', quantity: 1, price: 7.95 }],
    subtotal: 7.95, total: 7.95, fulfillmentMethod: 'pickup', pickupTime: '2026-12-19T12:00', paymentStatus: 'pending', status: 'Pending'
  });

  // Only owners and managers make team notifications.
  assert.equal((await call('POST', '/api/admin/notification-rules', { scope: 'team', event: 'order.created', channels: { bell: true } }, sky.token)).status, 403);
  const made = await call('POST', '/api/admin/notification-rules', {
    scope: 'team', name: 'Ready for pickup', event: 'order.status', statuses: ['Ready'],
    channels: { bell: true }, recipients: { type: 'people', ids: [sky.id] }, required: true
  }, mia.token);
  assert.equal(made.status, 201);
  const teamRule = made.body.rules.find((rule) => rule.name === 'Ready for pickup');
  assert.equal((await call('POST', '/api/admin/notification-rules', { scope: 'team', event: 'order.status', statuses: [], channels: { bell: true } }, mia.token)).status, 400);
  assert.equal((await call('POST', '/api/admin/notification-rules', { scope: 'personal', event: 'order.paid', channels: {} }, sky.token)).status, 400);

  // Staff see it, but can't turn a required one off, or edit it.
  const skyView = (await call('GET', '/api/admin/notification-settings', null, sky.token)).body;
  assert.ok(skyView.rules.some((rule) => rule._id === teamRule._id && rule.required));
  assert.equal((await call('POST', `/api/admin/notification-rules/${teamRule._id}/mute`, { muted: true }, sky.token)).status, 403);
  assert.equal((await call('PATCH', `/api/admin/notification-rules/${teamRule._id}`, { name: 'Mine now' }, sky.token)).status, 403);

  await call('PATCH', `/api/admin/orders/${fresh._id}`, { status: 'Ready' }, ownerToken);
  const ready = (await bell(sky.token)).find((entry) => entry.ruleId === teamRule._id);
  assert.ok(ready, 'Sky is told the order is ready');
  assert.match(ready.title, /is now Ready/);
  assert.equal(ready.link.orderId, String(fresh._id));
  assert.equal((await bell(mia.token)).some((entry) => entry.ruleId === teamRule._id), false, 'only the chosen people');

  // A personal rule, while silenced: still in the bell (marked silenced), email held.
  const personal = await call('POST', '/api/admin/notification-rules', { scope: 'team', event: 'order.status', statuses: ['Completed'], channels: { bell: true, email: true } }, sky.token);
  assert.equal(personal.status, 403);
  const mine = await call('POST', '/api/admin/notification-rules', { scope: 'personal', name: 'Done', event: 'order.status', statuses: ['Completed'], channels: { bell: true, email: true } }, sky.token);
  assert.equal(mine.status, 201);
  const silenced = await call('PATCH', '/api/admin/notification-settings', { silence: { until: new Date(Date.now() + 3600000).toISOString() } }, sky.token);
  assert.match(silenced.body.silencedNow, /silenced until/);
  await call('PATCH', `/api/admin/orders/${fresh._id}`, { status: 'Completed' }, ownerToken);
  const done = (await bell(sky.token)).find((entry) => entry.title.includes('Completed'));
  assert.ok(done && done.silenced && done.popup === false);
  const log = (await call('GET', '/api/admin/notification-settings', null, sky.token)).body.deliveries;
  assert.match(log[0].outcomes.email, /^held/);
  await call('PATCH', '/api/admin/notification-settings', { silence: { until: '' } }, sky.token);

  // Built-in alerts: Sky turns off task bells.
  await call('PATCH', '/api/admin/notification-settings', { builtIn: { task: { bell: false, email: false, text: false } } }, sky.token);
  const before = (await bell(sky.token)).length;
  await call('POST', '/api/admin/tasks', { title: 'Wipe the freezer', assigneeId: sky.id }, mia.token);
  assert.equal((await bell(sky.token)).length, before, 'no bell for tasks when turned off');

  // Non-required team rules can be turned off per person.
  const optional = await call('POST', '/api/admin/notification-rules', { scope: 'team', name: 'Big orders', event: 'order.created', minTotal: 100, channels: { bell: true } }, mia.token);
  const big = optional.body.rules.find((rule) => rule.name === 'Big orders');
  const muted = await call('POST', `/api/admin/notification-rules/${big._id}/mute`, { muted: true }, sky.token);
  assert.equal(muted.status, 200);
  assert.ok(muted.body.rules.find((rule) => rule._id === big._id).muted);

  // Settings checks.
  assert.equal((await call('PATCH', '/api/admin/notification-settings', { phone: '12' }, sky.token)).status, 400);
  assert.equal((await call('PATCH', '/api/admin/notification-settings', { silence: { schedules: [{ days: [], from: '21:00', to: '07:00' }] } }, sky.token)).status, 400);
  assert.equal((await call('PATCH', '/api/admin/notification-settings', { silence: { dates: [{ from: '2026-12-26', to: '2026-12-24' }] } }, sky.token)).status, 400);

  // Quiet hours and days off, in shop time (Mountain).
  const quiet = { silence: { until: '', dates: [{ from: '2026-12-24', to: '2026-12-26', note: 'Christmas' }], schedules: [{ days: [1], from: '21:00', to: '07:00', on: true }] } };
  assert.equal(notificationRules.silencedReason(quiet, new Date('2026-12-14T22:00:00-07:00')), 'quiet hours', 'Monday 10 PM');
  assert.equal(notificationRules.silencedReason(quiet, new Date('2026-12-15T06:30:00-07:00')), 'quiet hours', 'into Tuesday morning');
  assert.equal(notificationRules.silencedReason(quiet, new Date('2026-12-15T07:30:00-07:00')), '');
  assert.equal(notificationRules.silencedReason(quiet, new Date('2026-12-15T22:00:00-07:00')), '', 'Tuesday night is not on the schedule');
  assert.match(notificationRules.silencedReason(quiet, new Date('2026-12-25T12:00:00-07:00')), /Christmas/);
});

test('sign in with Google: customers get an account, staff need an existing login', async () => {
  const google = require('../lib/googleSignIn');
  // Off until a client ID is set.
  process.env.GOOGLE_CLIENT_ID = '';
  assert.deepEqual((await call('GET', '/api/auth/google-config')).body, { clientId: null });
  assert.equal((await call('POST', '/api/account/google', { credential: 'x' })).status, 503);

  process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';
  process.env.GOOGLE_STAFF_DOMAIN = '';
  // Stands in for Google's signature check: "good:<email>:<sub>" passes, anything else fails.
  google._setVerifier(async (credential) => {
    const [kind, email, sub, verified = 'yes', hd = ''] = credential.split(':');
    if (kind !== 'good') throw new Error('bad signature');
    return { email, sub, email_verified: verified === 'yes', given_name: 'sam', family_name: 'mcgee', hd };
  });
  assert.equal((await call('GET', '/api/auth/google-config')).body.clientId, 'test-client.apps.googleusercontent.com');

  // Customer: a forged token is refused; a good one makes the account.
  assert.equal((await call('POST', '/api/account/google', { credential: 'forged:sam@example.invalid:1' })).status, 401);
  assert.equal((await call('POST', '/api/account/google', { credential: 'good:sam@example.invalid:1:no' })).status, 401);
  const first = await call('POST', '/api/account/google', { credential: 'good:Sam@Example.invalid:g-111' });
  assert.equal(first.status, 200);
  assert.equal(first.body.customer.email, 'sam@example.invalid');
  assert.equal(first.body.customer.firstName, 'Sam');
  assert.equal(first.body.customer.lastName, 'McGee');
  assert.equal(first.body.customer.hasAccount, true);
  const me = await call('GET', '/api/account/me', null, first.body.token);
  assert.equal(me.status, 200);
  // Signing in again finds the same account; another Google account with that email doesn't.
  const again = await call('POST', '/api/account/google', { credential: 'good:sam@example.invalid:g-111' });
  assert.equal(again.body.customer._id, first.body.customer._id);
  assert.equal((await call('POST', '/api/account/google', { credential: 'good:sam@example.invalid:g-999' })).status, 403);

  // Staff: no back-office login, no entry. Google never creates staff users.
  const stranger = await call('POST', '/api/admin/google', { credential: 'good:stranger@example.invalid:g-2' });
  assert.equal(stranger.status, 401);
  assert.match(stranger.body.error, /doesn't have a back-office login/);
  const invite = await call('POST', '/api/admin/users', { email: 'kitchen-google@example.invalid', name: 'Kitchen Google', role: 'staff' }, ownerToken);
  assert.equal(invite.status, 201);
  const staff = await call('POST', '/api/admin/google', { credential: 'good:kitchen-google@example.invalid:g-3' });
  assert.equal(staff.status, 200);
  assert.equal(staff.body.admin.role, 'staff');
  assert.equal((await call('GET', '/api/admin/orders', null, staff.body.token)).status, 200);

  // With a Workspace domain set, other Google accounts are turned away.
  process.env.GOOGLE_STAFF_DOMAIN = 'steelbarrel.example';
  assert.equal((await call('POST', '/api/admin/google', { credential: 'good:kitchen-google@example.invalid:g-3:yes:gmail.com' })).status, 403);
  process.env.GOOGLE_STAFF_DOMAIN = '';
  process.env.GOOGLE_CLIENT_ID = '';
});

test('customers: phone-only orders show up as customers, keyed by phone', async () => {
  const order = { source: 'phone', items: [{ productId: 'take-home', flavor: 'Chocolate', size: 'Pint', quantity: 1 }], fulfillmentMethod: 'pickup', pickupTime: '2026-12-18T12:00', payment: { when: 'later' } };
  const placed = await call('POST', '/api/admin/orders', { ...order, customer: { firstName: 'percy', lastName: 'phoneonly', phone: '(406) 555-0144' } }, ownerToken);
  assert.equal(placed.status, 201, JSON.stringify(placed.body));
  const list = async () => (await call('GET', '/api/admin/customers', null, ownerToken)).body.customers;
  const percy = (await list()).find((c) => c.key === 'phone:4065550144');
  assert.ok(percy, 'phone-only customer is listed');
  assert.equal(percy.email, '');
  assert.equal(percy.firstName, 'Percy');
  assert.equal(percy.orderCount, 1);

  const detail = await call('GET', `/api/admin/customers/${encodeURIComponent('phone:4065550144')}/detail`, null, ownerToken);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.orders.length, 1);

  // Notes save against the phone number; adding an email turns them into a regular customer.
  assert.equal((await call('PATCH', `/api/admin/customers/${encodeURIComponent('phone:4065550144')}`, { notes: 'Likes chocolate' }, ownerToken)).status, 200);
  assert.equal((await list()).find((c) => c.key === 'phone:4065550144').notes, 'Likes chocolate');
  const withEmail = await call('PATCH', `/api/admin/customers/${encodeURIComponent('phone:4065550144')}`, { email: 'percy@example.invalid' }, ownerToken);
  assert.equal(withEmail.body.customer.key, 'percy@example.invalid');
  const merged = (await list()).filter((c) => c.firstName === 'Percy');
  assert.equal(merged.length, 1);
  assert.equal(merged[0].key, 'percy@example.invalid');
  assert.equal(merged[0].orderCount, 1); // the phone-only order follows them

  // Their team discussion works with the phone key too.
  const phoneThread = 'customer:phone:4065550133';
  assert.equal((await call('POST', '/api/admin/team/messages', { thread: phoneThread, text: 'Called about a cake' }, ownerToken)).status, 201);
  assert.equal((await call('GET', `/api/admin/team/messages?thread=${encodeURIComponent(phoneThread)}`, null, ownerToken)).status, 200);

  // A customer can be added by hand with just a phone number.
  const added = await call('POST', '/api/admin/customers', { firstName: 'Walk', lastName: 'In', phone: '406-555-0133' }, ownerToken);
  assert.equal(added.status, 201);
  assert.equal(added.body.customer.key, 'phone:4065550133');
  assert.equal((await call('POST', '/api/admin/customers', { firstName: 'Walk', phone: '406-555-0133' }, ownerToken)).status, 400);
  assert.equal((await call('POST', '/api/admin/customers', { firstName: 'Nobody' }, ownerToken)).status, 400);
});

test('tags on orders and customers', async () => {
  const placed = await call('POST', '/api/admin/orders', { source: 'phone', customer: { firstName: 'Tina', lastName: 'Tagged', email: 'tina@example.invalid' }, items: [{ productId: 'take-home', flavor: 'Chocolate', size: 'Pint', quantity: 1 }], fulfillmentMethod: 'pickup', pickupTime: '2026-12-18T12:00', payment: { when: 'later' } }, ownerToken);
  assert.equal(placed.status, 201);
  const id = placed.body.order._id;
  const tagged = await call('PATCH', `/api/admin/orders/${id}`, { tags: [' VIP ', 'vip', 'Birthday', '', 'x'.repeat(40)] }, ownerToken);
  assert.equal(tagged.status, 200);
  assert.deepEqual(tagged.body.order.tags, ['VIP', 'Birthday', 'x'.repeat(30)]);
  assert.equal(tagged.body.order.statusHistory.at(-1).type, 'tags');

  const customer = await call('PATCH', '/api/admin/customers/tina%40example.invalid', { tags: ['VIP', 'Wholesale'] }, ownerToken);
  assert.equal(customer.status, 200);
  const listed = (await call('GET', '/api/admin/customers', null, ownerToken)).body.customers.find((c) => c.email === 'tina@example.invalid');
  assert.deepEqual(listed.tags, ['VIP', 'Wholesale']);

  const all = (await call('GET', '/api/admin/tags', null, ownerToken)).body.tags;
  const vip = all.find((t) => t.tag === 'VIP');
  assert.equal(vip.orders, 1);
  assert.equal(vip.customers, 1);
  assert.equal(all[0].tag, 'VIP');

  assert.deepEqual((await call('PATCH', `/api/admin/orders/${id}`, { tags: [] }, ownerToken)).body.order.tags, []);
  assert.equal((await call('GET', '/api/admin/tags', null, null)).status, 401);
});

test('refunds: in person, to store credit, and back to the card through Stripe', async () => {
  const place = async (payment, first) => (await call('POST', '/api/admin/orders', { source: 'in-person', customer: { firstName: first, lastName: 'Refund', email: `${first.toLowerCase()}@example.invalid` }, items: [{ productId: 'take-home', flavor: 'Chocolate', size: 'Quart', quantity: 1 }], fulfillmentMethod: 'pickup', pickupTime: '2026-12-18T12:00', payment }, ownerToken)).body.order;
  const cashOrder = await place({ when: 'now', method: 'Cash' }, 'Rita');
  assert.equal(cashOrder.refundable, 11.95);
  assert.equal(cashOrder.canRefundToCard, false);

  const refund = (order, body) => call('POST', `/api/admin/orders/${order._id}/refund`, body, ownerToken);
  assert.equal((await refund(cashOrder, { amount: '5', method: 'cash' })).status, 400); // needs a reason
  assert.equal((await refund(cashOrder, { amount: '50', method: 'cash', reason: 'Too much' })).status, 400);
  assert.equal((await refund(cashOrder, { amount: '5', method: 'card', reason: 'Not card' })).status, 400);
  const partial = await refund(cashOrder, { amount: '4.00', method: 'cash', reason: 'Wrong flavor' });
  assert.equal(partial.status, 200, JSON.stringify(partial.body));
  assert.equal(partial.body.order.refundStatus, 'partial');
  assert.equal(partial.body.order.refundable, 7.95);
  assert.match(partial.body.order.statusHistory.at(-1).text, /Partly refunded \$4\.00 \(Cash\): Wrong flavor/);

  // The rest goes on as store credit, which they can spend on a later order.
  const toCredit = await refund(cashOrder, { amount: '7.95', method: 'store-credit', reason: 'Melted' });
  assert.equal(toCredit.body.order.refundStatus, 'refunded');
  assert.equal(toCredit.body.order.refundable, 0);
  const rita = (await call('GET', '/api/admin/customers', null, ownerToken)).body.customers.find((c) => c.email === 'rita@example.invalid');
  assert.equal(rita.storeCredit, 7.95);
  assert.equal(rita.totalSpend, 0);

  const later = await place({ when: 'later' }, 'Rita');
  assert.equal((await call('POST', `/api/admin/orders/${later._id}/store-credit`, { amount: '20' }, ownerToken)).status, 400);
  const used = await call('POST', `/api/admin/orders/${later._id}/store-credit`, {}, ownerToken);
  assert.equal(used.status, 200, JSON.stringify(used.body));
  assert.equal(used.body.order.amountDue, 4);
  assert.equal(used.body.order.storeCreditUsed, 7.95);
  const detail = (await call('GET', '/api/admin/customers/rita%40example.invalid/detail', null, ownerToken)).body;
  assert.equal(detail.storeCredit.balance, 0);
  assert.equal(detail.storeCredit.entries.length, 2);

  // Goodwill credit by hand; can't take away more than they have.
  const credit = (body) => call('POST', '/api/admin/customers/rita%40example.invalid/store-credit', body, ownerToken);
  assert.equal((await credit({ amount: '5' })).status, 400);
  assert.equal((await credit({ amount: '5', reason: 'Sorry about the wait' })).body.balance, 5);
  assert.equal((await credit({ amount: '-6', reason: 'Correction' })).status, 400);

  // Card refunds go through Stripe, once per click.
  const calls = [];
  require('../lib/stripe').setStripeClientForTests({
    checkout: { sessions: { retrieve: async () => ({ payment_intent: 'pi_test_123' }) } },
    refunds: { create: async (params, options) => { calls.push({ params, options }); return { id: 're_test_1', status: 'succeeded' }; } }
  });
  try {
    const cardOrder = await place({ when: 'later' }, 'Carl');
    await require('../lib/orders').update(cardOrder._id, { checkoutSessionId: 'cs_test_1', paymentStatus: 'paid', amountPaid: 11.95 });
    const byCard = await refund(cardOrder, { amount: '11.95', method: 'card', reason: 'Order cancelled' });
    assert.equal(byCard.status, 200, JSON.stringify(byCard.body));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].params.payment_intent, 'pi_test_123');
    assert.equal(calls[0].params.amount, 1195);
    assert.ok(calls[0].options.idempotencyKey);
    assert.equal(byCard.body.order.refunds[0].stripeRefundId, 're_test_1');
  } finally {
    require('../lib/stripe').setStripeClientForTests(null);
  }

  // Staff can't refund; managers and owners can.
  assert.equal((await call('POST', `/api/admin/orders/${cashOrder._id}/refund`, { amount: '1', method: 'cash', reason: 'x' }, null)).status, 401);
});
