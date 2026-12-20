// Message builder: built-in words can be changed and reset, automatic messages
// queue on a status change and are worded when they send, and they stop if the
// order moves on. Run: node --test scripts/message-templates.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-messages-'));
process.env.MONGODB_URI = '';
process.env.PUBLIC_SITE_URL = 'https://example.test';
delete process.env.NOTIFICATIONS_ENABLED;
const templates = require('../lib/messageTemplates');
const orders = require('../lib/orders');
const communicationStore = require('../lib/communicationStore');
const communications = require('../lib/communications');

communicationStore.useBackend('memory');

const customer = { firstName: 'Riley', lastName: 'Test', fullName: 'Riley Test', email: 'riley@example.com', phone: '4065550111' };
const items = [{ productId: 'take-home', name: 'Pint', flavor: 'Honeycomb', size: 'Pint', quantity: 2, price: 7.95 }];

test('built-in: defaults, change, fill-ins, reset', async () => {
  const before = await templates.getBuiltIn('password-reset');
  assert.equal(before.changed, false);
  assert.match((await templates.wordsFor('password-reset', { link: 'L' })).text, /48 hours: L$/);
  await templates.saveBuiltIn('password-reset', { email: { subject: 'New password, {first}?', text: 'Here: {link}' } }, 'Kai');
  const words = await templates.wordsFor('password-reset', { link: 'L', first: 'Riley' });
  assert.equal(words.subject, 'New password, Riley?');
  assert.equal(words.text, 'Here: L');
  await assert.rejects(templates.saveBuiltIn('password-reset', { email: { subject: 'x', mode: 'html', html: ' ' } }), /Paste the email HTML/);
  assert.equal((await templates.resetBuiltIn('password-reset')).changed, false);
});

test('texts always keep the opt-out line', () => {
  assert.equal(templates.smsWithOptOut('Hi'), 'Hi Reply STOP to opt out.');
  assert.equal(templates.smsWithOptOut('Hi. Reply STOP to quit'), 'Hi. Reply STOP to quit');
  assert.match(templates.smsWithOptOut('Welcome', { welcome: true }), /HELP.*STOP/);
});

test('changed confirmation text is used when the text goes out', async () => {
  const db = communicationStore.current();
  await db.prefs.create({ email: customer.email, phone: '+14065550111', orderEmail: true, orderSms: true });
  await templates.saveBuiltIn('order-confirmed', { email: { subject: 'Got it, {first}!', text: 'Thanks {first}' }, sms: { text: 'SB: #{order} for {total} is in.' } });
  const order = await orders.create({ customer, items, subtotal: 15.9, total: 15.9, status: 'Paid', paymentStatus: 'succeeded', fulfillmentMethod: 'pickup', communicationConsent: { orderSms: true } });
  const body = await communications.templatedSms({ kind: 'sms' }, order);
  assert.match(body, /^SB: #\w{6} for \$15\.90 is in\. Reply STOP to opt out\. Msg & data rates may apply\.$/);
  await templates.resetBuiltIn('order-confirmed');
});

test('automatic message: queued on status, worded at send, skipped once the order moves on', async () => {
  await assert.rejects(templates.saveAutomation('', { name: 'Ready', event: 'order.status', status: 'Ready' }), /Turn on the email/);
  const auto = await templates.saveAutomation('', {
    name: 'Ready for pickup', event: 'order.status', status: 'Ready', fulfillment: 'pickup',
    email: { on: true, subject: '#{order} is ready', headline: 'Come get it', text: 'Hi {first}, {items} are waiting.', buttonLink: 'link', buttonLabel: 'See order' },
    sms: { on: true, text: 'SB: {first}, #{order} is ready.' }
  }, 'Kai');
  const db = communicationStore.current();
  const order = await orders.create({ customer, items, subtotal: 15.9, total: 15.9, status: 'In Progress', paymentStatus: 'succeeded', fulfillmentMethod: 'pickup', communicationConsent: { orderSms: true } });
  await orders.setStatus(order._id, 'Ready', 'Kai');
  const queued = (await db.messages.list({}, 100)).filter((message) => message.automationId === String(auto._id) && message.orderId === String(order._id));
  assert.deepEqual(queued.map((message) => message.kind).sort(), ['auto-email', 'sms-auto']);

  // Dry run: the words are filled in from the order as it is when it sends.
  // At midday, so quiet hours don't hold the text.
  const noon = new Date('2026-12-16T19:00:00.000Z');
  for (const message of queued) await communications.processMessage(message, db, false, noon);
  const sent = (await db.messages.list({}, 100)).filter((message) => message.automationId === String(auto._id) && message.orderId === String(order._id));
  const email = sent.find((message) => message.kind === 'auto-email');
  const text = sent.find((message) => message.kind === 'sms-auto');
  assert.equal(email.status, 'dry-run');
  assert.match(email.subject, /is ready$/);
  assert.match(email.body, /Hi Riley, 2 × Honeycomb Pint are waiting\./);
  assert.match(text.body, /^SB: Riley, #\w{6} is ready\. Reply STOP to opt out\.$/);

  const rendered = await templates.renderAutomation(auto, await orders.get(order._id), { manageLink: 'https://example.test/account' });
  assert.match(rendered.html, /Come get/);
  assert.match(rendered.html, /SEE ORDER/);

  // Delivery orders don't match a pickup-only message; a moved-on order is skipped.
  const second = await orders.create({ customer, items, subtotal: 15.9, total: 15.9, status: 'In Progress', paymentStatus: 'succeeded', fulfillmentMethod: 'pickup' });
  await orders.setStatus(second._id, 'Ready', 'Kai');
  await orders.setStatus(second._id, 'Completed', 'Kai');
  const later = (await db.messages.list({}, 100)).find((message) => message.orderId === String(second._id) && message.kind === 'auto-email');
  await communications.processMessage(later, db, false);
  assert.equal((await db.messages.list({}, 100)).find((message) => message._id === later._id).reason, 'status-changed');

  const delivery = await orders.create({ customer, items, subtotal: 15.9, total: 15.9, status: 'In Progress', paymentStatus: 'succeeded', fulfillmentMethod: 'delivery' });
  await orders.setStatus(delivery._id, 'Ready', 'Kai');
  assert.equal((await db.messages.list({}, 100)).filter((message) => message.orderId === String(delivery._id) && message.automationId).length, 0);
});
