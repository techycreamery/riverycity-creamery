const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const security = require('../lib/communicationSecurity');
const service = require('../lib/communications');
const { Preference, Suppression, Message } = require('../models/Communication');
const Order = require('../models/Order');
// These tests stub the Mongoose models, so pin the MongoDB-backed store.
require('../lib/communicationStore').useBackend('mongodb');
const originalFetch = global.fetch;
const originalEnv = { ...process.env };
const originals = { preferenceFind: Preference.findOne, suppressionFind: Suppression.findOne, messageUpdate: Message.updateOne, orderFind: Order.findById };
afterEach(() => {
  global.fetch = originalFetch;
  for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
  Object.assign(process.env, originalEnv);
  Preference.findOne = originals.preferenceFind; Suppression.findOne = originals.suppressionFind;
  Message.updateOne = originals.messageUpdate; Order.findById = originals.orderFind;
});
test('consent defaults to no texts or marketing; truthy strings do not opt in', () => {
  assert.deepEqual(security.choices({ orderSms: 'true', marketingEmail: 'true' }), { orderEmail: true, orderSms: false, marketingEmail: false, marketingSms: false, version: security.VERSION });
  assert.equal(security.choices({ orderEmail: false }).orderEmail, false);
});
test('email and US phone identities normalize consistently', () => {
  assert.equal(security.emailAddress(' A@EXAMPLE.COM '), 'a@example.com');
  assert.equal(security.phoneNumber('(406) 555-0123'), '+14065550123');
  assert.equal(security.phoneNumber('123'), '');
});
test('preference tokens reject tampering, expiration, wrong purpose and missing secrets', () => {
  process.env.COMMUNICATION_TOKEN_SECRET = 'a'.repeat(40);
  const token = security.signToken('A@example.com');
  assert.equal(security.verifyToken(token).email, 'a@example.com');
  assert.equal(security.verifyToken(token + 'x'), null);
  assert.equal(security.verifyToken(security.signToken('a@example.com', 'preferences', -1)), null);
  assert.equal(security.verifyToken(token, 'unsubscribe'), null);
  delete process.env.COMMUNICATION_TOKEN_SECRET;
  assert.equal(security.verifyToken(token), null);
});
test('Twilio signatures bind the exact public URL and fields', () => {
  const url = 'https://example.com/api/communications/twilio';
  const body = { From: '+14065550123', OptOutType: 'STOP' };
  const signature = crypto.createHmac('sha1', 'secret').update(url + 'From+14065550123OptOutTypeSTOP').digest('base64');
  assert.equal(security.verifyTwilio(url, body, signature, 'secret'), true);
  assert.equal(security.verifyTwilio(url, { ...body, OptOutType: 'START' }, signature, 'secret'), false);
  assert.equal(security.verifyTwilio(url + '/', body, signature, 'secret'), false);
});
test('SendGrid signature verifies raw bytes and rejects changed bodies and old requests', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const key = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const body = Buffer.from('[{"event":"unsubscribe"}]');
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = crypto.sign('sha256', Buffer.concat([Buffer.from(timestamp), body]), privateKey).toString('base64');
  assert.equal(security.verifySendGrid(body, timestamp, signature, key), true);
  assert.equal(security.verifySendGrid(Buffer.from('[]'), timestamp, signature, key), false);
  assert.equal(security.verifySendGrid(body, '100', signature, key), false);
});
test('marketing requires verified opt-in and respects all email suppressions', () => {
  const profile = { marketingEmail: true, verifiedAt: new Date(), orderEmail: true, orderSms: true };
  assert.equal(security.eligible(profile, 'marketing'), true);
  for (const override of [{ marketingEmail: false }, { verifiedAt: null }, { emailBlocked: true }, { marketingBlocked: true }]) assert.equal(security.eligible({ ...profile, ...override }, 'marketing'), false);
  assert.equal(security.eligible(profile, 'sms', true), false);
  assert.equal(security.eligible({ ...profile, orderEmail: false }, 'email'), false);
});
test('the queue chooses distinct order, support and marketing from addresses and isolates unsubscribe settings', async () => {
  delete process.env.SENDGRID_FROM_EMAIL;
  Object.assign(process.env, {
    SENDGRID_API_KEY: 'test', SENDGRID_FROM_EMAIL_ORDERS: 'orders@example.invalid',
    SENDGRID_FROM_EMAIL_SUPPORT: 'hello@example.invalid', SENDGRID_FROM_EMAIL_MARKETING: 'promotions@example.invalid',
    COMMUNICATION_TOKEN_SECRET: 'a'.repeat(40), PUBLIC_SITE_URL: 'https://example.invalid',
    SENDGRID_MARKETING_GROUP_ID: '24', BUSINESS_POSTAL_ADDRESS: 'Example postal address'
  });
  const db = {
    prefs: { get: async () => ({ orderEmail: true, marketingEmail: true, verifiedAt: new Date() }) },
    orders: { get: async () => ({ _id: 'order1', paymentStatus: 'succeeded', total: 9, pickupTime: 'Tomorrow', items: [] }) },
    messages: { update: async (_, fields) => assert.equal(fields.status, 'accepted') }
  };
  const sent = [];
  global.fetch = async (url, options) => {
    assert.equal(url, 'https://api.sendgrid.com/v3/mail/send');
    assert.equal(options.headers.Authorization, 'Bearer test');
    sent.push(JSON.parse(options.body));
    return new Response(null, { status: 202 });
  };
  for (const kind of ['email', 'access', 'marketing']) {
    await service.processMessage({ kind, email: 'recipient@example.invalid', orderId: kind === 'email' ? 'order1' : null, subject: 'News', text: 'New flavors' }, db, true);
  }
  assert.deepEqual(sent.map(p => p.from.email), ['orders@example.invalid', 'hello@example.invalid', 'promotions@example.invalid']);
  assert.deepEqual(sent.map(p => p.asm?.group_id), [undefined, undefined, 24]);
  assert.match(sent[0].content[0].value, /order #ORDER1 is confirmed/i);
  assert.match(sent[0].content[0].value, /Your Pickup Details\nTomorrow/);
  assert.match(sent[1].content[0].value, /communication-preferences#token=/);
  assert.match(sent[2].content[0].value, /asm_group_unsubscribe_raw_url/);
  for (const payload of sent) {
    for (const part of payload.content) assert.equal((part.value.match(/Unsubscribe(?=:| from|<\/a>)/g) || []).length, 1);
  }
  assert.equal(sent[0].content[1].type, 'text/html');
  assert.match(sent[0].content[1].value, /#unsubscribe=[^"]+&amp;type=orders">Unsubscribe<\/a>/);
  const token = sent[0].content[0].value.match(/#unsubscribe=([^&]+)/)[1];
  assert.equal(security.verifyToken(token, 'unsubscribe').email, 'recipient@example.invalid');
  assert.equal(security.verifyToken(token), null);
  assert.match(sent[1].content[0].value, /#unsubscribe=.+&type=marketing$/);
});
test('order thumbnails prefer scoops, fall back to containers and never substitute another flavor', () => {
  const order = {
    _id: 'order3', createdAt: '2026-12-13T03:00:00Z', fulfillmentMethod: 'delivery',
    deliveryWindow: '12:00 PM - 2:00 PM', customer: { firstName: '<Test>', address: '2nd & Main' },
    paymentStatus: 'pay-at-pickup', subtotal: 32, deliveryFee: 7, total: 31, discounts: [{ label: 'Discount', amount: 8 }],
    items: ['Honeycomb', 'Chocolate Peppermint Bark', 'Honeycomb', 'Unknown <script>'].map(flavor =>
      ({ name: 'Prepacked', price: 8, flavor, size: 'Quart', quantity: 1 }))
  };
  const { html, attachments } = service.orderConfirmation(order);
  assert.deepEqual(attachments.map(a => a.filename), ['creamery-logo.png', 'honeycomb-scoop.png', 'chocolate_peppermint_bark-container.png']);
  assert.equal((html.match(/cid:honeycomb-scoop/g) || []).length, 2);
  for (const image of attachments) {
    assert.ok(html.includes('cid:' + image.content_id));
    assert.equal(Buffer.from(image.content, 'base64').subarray(1, 4).toString(), 'PNG');
  }
  assert.match(html, /Your Delivery Details/);
  assert.match(html, /Total due/);
  assert.match(html, /2nd &amp; Main/);
  assert.match(html, /Unknown &lt;script&gt;/);
  assert.doesNotMatch(html, /<Test>|<script>|undefined|Total paid|{{/);
  assert.match(html, />Unsubscribe<\/a>/);
});
test('order email uses the selected method even when both schedules are present', async () => {
  const order = {
    _id: 'order2', paymentStatus: 'succeeded', total: 9, items: [{ name: 'Pint', quantity: 1 }],
    pickupTime: '2026-12-19T13:00', deliveryWindow: 'Dec 20, 2–4 PM', customer: { address: '9 Elm St' }
  };
  const db = {
    prefs: { get: async () => ({ orderEmail: true }) },
    orders: { get: async () => order },
    messages: { update: async (_, fields) => fields.body }
  };
  const render = () => service.processMessage({ kind: 'email', orderId: order._id, email: 'test@example.invalid' }, db, false);
  order.fulfillmentMethod = 'pickup';
  const pickup = await render();
  assert.match(pickup, /Your Pickup Details\nSat, Dec 19, 1:00 PM/);
  assert.doesNotMatch(pickup, /delivery|Dec 20|Elm St/i);
  order.fulfillmentMethod = 'delivery';
  const delivery = await render();
  assert.match(delivery, /Your Delivery Details\nDec 20, 2–4 PM\n9 Elm St/);
  assert.doesNotMatch(delivery, /pickup|Dec 19/i);
  assert.match(delivery, /Manage your communication preferences/);
});
test('branded confirmation previews match the selected method, including inbox preview text', () => {
  const { renderPreview } = require('./order-confirmation-preview.cjs');
  const pickup = renderPreview('pickup');
  const delivery = renderPreview('delivery');
  assert.match(pickup, />Your Pickup Details<\/div>/);
  assert.match(pickup, /Your pickup details and/);
  assert.match(pickup, /Bring your name or order number/);
  assert.doesNotMatch(pickup, /delivery|Example Lane/i);
  assert.match(delivery, />Your Delivery Details<\/div>/);
  assert.match(delivery, /Your delivery details and/);
  assert.match(delivery, /4:00–6:00 PM/);
  assert.match(delivery, /123 Example Lane/);
  assert.doesNotMatch(delivery, /pickup|when you arrive/i);
});
test('an incomplete marketing setup cannot send a promotion as transactional mail', async () => {
  Object.assign(process.env, { SENDGRID_API_KEY: 'test', SENDGRID_FROM_EMAIL_MARKETING: 'promotions@example.invalid', SENDGRID_MARKETING_GROUP_ID: '42' });
  delete process.env.BUSINESS_POSTAL_ADDRESS;
  global.fetch = async () => assert.fail('No outbound request expected');
  await assert.rejects(service.sendEmail('recipient@example.invalid', 'News', 'New flavors', 'marketing'), /postal address/);
});
test('marketing messages include provider unsubscribe group and mailing address', async () => {
  Object.assign(process.env, { SENDGRID_API_KEY: 'test', SENDGRID_FROM_EMAIL: 'shop@example.invalid', SENDGRID_MARKETING_GROUP_ID: '42', BUSINESS_POSTAL_ADDRESS: 'Example postal address' });
  let payload;
  global.fetch = async (url, args) => { payload = JSON.parse(args.body); return { ok: true, headers: new Headers({ 'x-message-id': 'message1' }) }; };
  assert.equal(await service.sendEmail('recipient@example.invalid', 'News', 'New flavors', true), 'message1');
  assert.equal(payload.asm.group_id, 42);
  assert.match(payload.content[0].value, /asm_group_unsubscribe_raw_url/);
  assert.match(payload.content[0].value, /Example postal address/);
});
test('provider failures are errors, never reported as accepted', async () => {
  Object.assign(process.env, { SENDGRID_API_KEY: 'test', SENDGRID_FROM_EMAIL: 'shop@example.invalid' });
  global.fetch = async () => ({ ok: false, status: 429 });
  await assert.rejects(service.sendEmail('recipient@example.invalid', 'Order', 'Receipt'), /429/);
});
test('worker rechecks opt-out before sending queued marketing', async () => {
  Preference.findOne = async () => ({ marketingEmail: false, verifiedAt: new Date() });
  let status;
  Message.updateOne = async (_, update) => { status = update.$set.status; };
  global.fetch = async () => { throw new Error('Must not call provider'); };
  await service.processMessage({ _id: 'job1', email: 'a@example.invalid', kind: 'marketing' });
  assert.equal(status, 'suppressed');
});
test('test-payment verification emails are suppressed unless explicitly enabled', async () => {
  Preference.findOne = async () => ({ orderEmail: true });
  Order.findById = async () => ({ paymentStatus: 'succeeded', paymentTestMode: true });
  let status;
  Message.updateOne = async (_, update) => { status = update.$set.status; };
  global.fetch = async () => { throw new Error('Must not call provider'); };
  await service.processMessage({ _id: 'job1', orderId: 'order1', email: 'a@example.invalid', kind: 'access' });
  assert.equal(status, 'suppressed');
});
test('notifications are disabled by default', () => {
  delete process.env.NOTIFICATIONS_ENABLED;
  assert.equal(service.enabled(), false);
});

test('signed SMS STOP saves suppression and account opt-out; forged requests fail', async () => {
  const router = require('../routes/communicationRoutes');
  const handler = router.stack.find(l => l.route?.path === '/twilio').route.stack.at(-1).handle;
  const oldS = Suppression.updateOne, oldP = Preference.updateMany;
  try {
    process.env.TWILIO_AUTH_TOKEN = 'secret';
    process.env.TWILIO_INBOUND_WEBHOOK_URL = 'https://example.invalid/api/communications/twilio';
    const body = { From: '+14065550123', MessageSid: 'SM_TEST', OptOutType: 'STOP' };
    const sig = crypto.createHmac('sha1', 'secret').update(process.env.TWILIO_INBOUND_WEBHOOK_URL + Object.keys(body).sort().map(k => k + body[k]).join('')).digest('base64');
    Suppression.findOne = async () => null;
    let suppression, preference;
    Suppression.updateOne = async (_, u) => { suppression = u; };
    Preference.updateMany = async (_, u) => { preference = u; };
    const res = { type() { return this; }, send(v) { this.body = v; }, sendStatus(v) { this.code = v; }, status() { return this; }, json() {} };
    await handler({ body, get: () => sig }, res);
    assert.equal(suppression.$set.blocked, true);
    assert.equal(preference.$set.orderSms, false);
    assert.equal(preference.$push.history.source, 'twilio:SM_TEST');
    assert.equal(res.body, '<Response/>');
    suppression = null;
    await handler({ body, get: () => 'forged' }, res);
    assert.equal(res.code, 403);
    assert.equal(suppression, null);
  } finally { Suppression.updateOne = oldS; Preference.updateMany = oldP; }
});
test('signed marketing unsubscribe saves audit history without disabling order email', async () => {
  const handler = require('../routes/communicationRoutes').stack.find(l => l.route?.path === '/sendgrid').route.stack.at(-1).handle;
  const old = Preference.updateOne;
  try {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    process.env.SENDGRID_WEBHOOK_PUBLIC_KEY = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
    process.env.SENDGRID_MARKETING_GROUP_ID = '42';
    const body = [{ email: 'a@example.invalid', event: 'group_unsubscribe', asm_group_id: 42, sg_event_id: 'event1' }];
    const rawBody = Buffer.from(JSON.stringify(body)), timestamp = String(Math.floor(Date.now() / 1000));
    const sig = crypto.sign('sha256', Buffer.concat([Buffer.from(timestamp), rawBody]), privateKey).toString('base64');
    const updates = [];
    Preference.updateOne = async (filter, update) => { updates.push({ filter, update }); };
    const res = { sendStatus(v) { this.code = v; }, status() { return this; }, json() {} };
    await handler({ body, rawBody, get: n => n.endsWith('Timestamp') ? timestamp : sig }, res);
    assert.equal(res.code, 204);
    assert.deepEqual(updates[1].update.$set, { marketingBlocked: true, marketingEmail: false });
    assert.equal(updates[1].filter['history.source'].$ne, 'sendgrid:event1');
  } finally { Preference.updateOne = old; }
});
test('payment and scheduling emails use the branded layout with the link as a button', () => {
  const order = {
    _id: 'order9', reference: 'ABC123', createdAt: '2026-12-13T03:00:00Z', fulfillmentMethod: 'pickup', pickupTime: '2026-12-19T13:00',
    customer: { firstName: 'Sam' }, paymentStatus: 'unpaid', subtotal: 15.9, total: 15.9,
    items: [{ name: 'Prepacked', flavor: 'Honeycomb', size: 'Pint', price: 7.95, quantity: 2 }]
  };
  const pay = 'https://steelbarrelcreamery.com/pay/tok_1';
  const payment = service.linkEmail('payment-link', order, pay, `Hi <Sam>, the total is $15.90. Pay here: ${pay}`);
  assert.equal(payment.attachments[0].filename, 'creamery-logo.png');
  assert.match(payment.html, /PAYMENT NEEDED TO CONFIRM/);
  assert.match(payment.html, /PAY \$15\.90 SECURELY/);
  assert.equal((payment.html.match(/href="https:\/\/steelbarrelcreamery\.com\/pay\/tok_1"/g) || []).length, 2);
  assert.match(payment.html, /Hi &lt;Sam&gt;, the total is \$15\.90\. Pay here:<\/p>/);
  assert.match(payment.html, /Total due/);
  assert.doesNotMatch(payment.html, /{{|undefined|<Sam>/);
  const link = 'https://steelbarrelcreamery.com/schedule/tok_2';
  const schedule = service.linkEmail('schedule-link', order, link, '');
  assert.match(schedule.html, /CHOOSE A TIME/);
  assert.match(schedule.html, /Currently scheduled pickup/);
  assert.match(schedule.html, /href="https:\/\/steelbarrelcreamery\.com\/schedule\/tok_2"/);
  assert.doesNotMatch(schedule.html, /{{|undefined|Total due/);
});
