// Message builder events: refunds, store credit, points, rewards and reminders.
// Run: node --test scripts/message-events.test.cjs
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-events-'));
process.env.MONGODB_URI = '';
process.env.PUBLIC_SITE_URL = 'https://example.test';
process.env.BUSINESS_POSTAL_ADDRESS = '1 Test St, Missoula, MT';
delete process.env.NOTIFICATIONS_ENABLED;
const templates = require('../lib/messageTemplates');
const orders = require('../lib/orders');
const refunds = require('../lib/refunds');
const rewards = require('../lib/rewards');
const storeCredit = require('../lib/storeCredit');
const communicationStore = require('../lib/communicationStore');
const communications = require('../lib/communications');

communicationStore.useBackend('memory');
const db = communicationStore.current();
const NOON = new Date('2026-12-16T19:00:00.000Z');
const DAY = 86400000;
let count = 0;
const nextEmail = () => `person${(count += 1)}@example.com`;
beforeEach(() => communicationStore.resetMemory());

const makeOrder = (email, extra = {}) => orders.create({
  customer: { firstName: 'Riley', lastName: 'Test', fullName: 'Riley Test', email, phone: '4065550111' },
  items: [{ productId: 'take-home', name: 'Pint', flavor: 'Honeycomb', size: 'Pint', quantity: 2, price: 10 }],
  subtotal: 20, total: 20, amountPaid: 20, status: 'Paid', paymentStatus: 'succeeded', fulfillmentMethod: 'pickup', ...extra
});
const messages = (filter = {}) => db.messages.list(filter, 200);
const optIn = (email, extra = {}) => db.prefs.create({ email, phone: '+14065550111', marketingEmail: true, verifiedAt: new Date(), ...extra });
// Runs a queued message as a dry run and returns how it ended up.
async function deliver(message, now = NOON) {
  await communications.processMessage(message, db, false, now);
  return (await messages()).find((entry) => entry._id === message._id);
}
const setOn = (id, on = true) => templates.saveBuiltIn(id, { enabled: on });
// One picked-by-the-customer reward at 20 points, $1 = 1 point.
let plan;
async function usePlan(levels = [{ cost: 20, auto: false, reward: { kind: 'credit', amount: 5 } }]) {
  for (const old of await rewards.listPlans()) await rewards.savePlan(old._id, { ...old, active: false });
  plan = await rewards.savePlan('', { name: 'Scoop Club', active: true, earn: [{ type: 'spend', amount: 1 }], levels });
  return plan;
}

test('every message shows its trigger; sign-in ones are locked on; marketing ones start off', async () => {
  const list = await templates.listBuiltIns();
  for (const entry of list) assert.ok(entry.trigger && entry.timing && entry.audience, entry.id);
  const byId = Object.fromEntries(list.map((entry) => [entry.id, entry]));
  for (const id of ['signin-link', 'signin-code', 'password-reset', 'sms-welcome']) {
    assert.ok(byId[id].locked, id);
    assert.equal((await templates.saveBuiltIn(id, { enabled: false })).enabled, true);
  }
  for (const id of ['points-available', 'reward-available', 'rewards-reminder']) {
    assert.equal(byId[id].enabled, false, id);
    assert.equal(byId[id].marketing, true, id);
  }
  assert.equal(byId['refund-given'].enabled, true);
  assert.equal(byId['store-credit-added'].enabled, true);
});

test('switching on or off keeps the words and channels', async () => {
  await templates.saveBuiltIn('refund-given', { email: { on: false }, sms: { on: true, text: 'SB: {refund} back.' } });
  let now = await templates.saveBuiltIn('refund-given', { enabled: false });
  assert.deepEqual([now.enabled, now.email.on, now.sms.on, now.sms.text], [false, false, true, 'SB: {refund} back.']);
  now = await templates.resetBuiltIn('refund-given');
  assert.deepEqual([now.enabled, now.email.on, now.changed], [false, true, false]);
  await templates.saveBuiltIn('order-confirmed', { email: { subject: 'Mine', text: 'Words' } });
  assert.equal((await templates.saveBuiltIn('order-confirmed', { enabled: false })).email.subject, 'Mine');
  await templates.resetBuiltIn('order-confirmed');
  await setOn('order-confirmed');
  await setOn('refund-given');
  await assert.rejects(templates.saveBuiltIn('refund-given', { email: { on: false }, sms: { on: false } }), /turn it off instead/);
});

test('order confirmation turned off is not sent', async () => {
  const email = nextEmail();
  await db.prefs.create({ email, orderEmail: true });
  const order = await makeOrder(email);
  await setOn('order-confirmed', false);
  const message = await db.messages.queue({ key: `c:${order._id}`, kind: 'email', email, orderId: String(order._id) });
  const store = { ...db, orders: { ...db.orders, get: async () => order } };
  await communications.processMessage(message, store, false, NOON);
  assert.equal((await messages())[0].reason, 'message-removed');
  await setOn('order-confirmed');
});

test('refund: one email, worded from the refund, even with no saved preferences or a cancelled order', async () => {
  const email = nextEmail();
  let order = await makeOrder(email);
  order = await refunds.refund(order, { amountCents: 500, method: 'cash', reason: 'Melted', by: 'Kai', customerKey: email });
  await orders.setStatus(order._id, 'Cancelled', 'Kai');
  const [message, ...rest] = await messages({ event: 'refund.given' });
  assert.equal(rest.length, 0);
  const sent = await deliver(message);
  assert.equal(sent.status, 'dry-run');
  assert.match(sent.subject, /Your refund for order #\w{6}/);
  assert.match(sent.body, /We’ve refunded \$5\.00 for order #\w{6} in cash\./);
  // A second refund on the same order is its own message.
  await new Promise((resolve) => setTimeout(resolve, 5));
  await refunds.refund(await orders.get(order._id), { amountCents: 500, method: 'cash', reason: 'Again', by: 'Kai', customerKey: email });
  assert.equal((await messages({ event: 'refund.given' })).length, 2);
});

test('a store credit refund sends the refund message only', async () => {
  const email = nextEmail();
  await refunds.refund(await makeOrder(email), { amountCents: 700, method: 'store-credit', reason: 'Oops', by: 'Kai', customerKey: email });
  const list = await messages();
  assert.deepEqual(list.map((entry) => entry.event), ['refund.given']);
  assert.match((await deliver(list[0])).body, /as store credit/);
});

test('refund: turned off order emails, switched off, or a queue problem', async () => {
  const email = nextEmail();
  await db.prefs.create({ email, orderEmail: false });
  await refunds.refund(await makeOrder(email), { amountCents: 100, method: 'cash', reason: 'x', by: 'Kai', customerKey: email });
  assert.equal((await deliver((await messages())[0])).reason, 'no-consent');
  communicationStore.resetMemory();
  await setOn('refund-given', false);
  await refunds.refund(await makeOrder(email), { amountCents: 100, method: 'cash', reason: 'x', by: 'Kai', customerKey: email });
  assert.equal((await messages()).length, 0);
  await setOn('refund-given');
  const { queue } = db.messages;
  const { error } = console;
  db.messages.queue = async () => { throw new Error('down'); };
  console.error = () => {};
  try {
    const order = await refunds.refund(await makeOrder(email), { amountCents: 100, method: 'cash', reason: 'x', by: 'Kai', customerKey: email });
    assert.equal(order.refunds.length, 1);
  } finally {
    db.messages.queue = queue;
    console.error = error;
  }
});

test('refund text only where they said yes to order texts', async () => {
  await templates.saveBuiltIn('refund-given', { email: { on: true }, sms: { on: true, text: 'SB: {refund} back.' } });
  const email = nextEmail();
  const refund = async (extra) => refunds.refund(await makeOrder(email, extra), { amountCents: 100, method: 'cash', reason: 'x', by: 'Kai', customerKey: email });
  await refund({});
  assert.deepEqual((await messages()).map((entry) => entry.kind), ['notice-email']);
  await db.prefs.create({ email, phone: '+14065550111', orderSms: true });
  await refund({ communicationConsent: { orderSms: true } });
  const [text] = await messages({ kind: 'sms-auto' });
  assert.equal((await deliver(text)).body, 'SB: $1.00 back. Reply STOP to opt out.');
  await templates.resetBuiltIn('refund-given');
});

test('store credit: added by staff only, with the balance as it is at send', async () => {
  const email = nextEmail();
  const credit = await storeCredit.add(email, { amountCents: 500, reason: 'Sorry', by: 'Kai' });
  await templates.onStoreCredit(credit);
  await templates.onStoreCredit(credit);
  assert.equal((await messages()).length, 1, 'no duplicates');
  await storeCredit.add(email, { amountCents: 250, reason: 'More', by: 'Kai' });
  assert.match((await deliver((await messages())[0])).body, /added \$5\.00 of store credit.*balance is \$7\.50/s);
  assert.equal(await templates.onStoreCredit(await storeCredit.add(email, { amountCents: -100, reason: 'Fix', by: 'Kai' })), 0);
  assert.equal(await templates.onStoreCredit(await storeCredit.add('phone:4065550111', { amountCents: 100, reason: 'x', by: 'Kai' })), 0);
  const spent = nextEmail();
  await templates.onStoreCredit(await storeCredit.add(spent, { amountCents: 300, reason: 'Hi', by: 'Kai' }));
  await storeCredit.add(spent, { amountCents: -300, reason: 'Used', by: 'Customer' });
  assert.equal((await deliver((await messages({ customerKey: spent }))[0])).reason, 'claimed');
});

test('points and rewards: off by default, then only with confirmed marketing consent', async () => {
  await usePlan();
  const quiet = nextEmail();
  await optIn(quiet);
  await rewards.adjust(plan._id, quiet, 25, 'Hello', 'Kai');
  assert.equal((await messages()).length, 0, 'ships off');

  await setOn('points-available');
  await setOn('reward-available');
  const none = nextEmail();
  const unverified = nextEmail();
  await optIn(unverified, { verifiedAt: null });
  for (const key of [none, unverified, 'phone:4065550111']) await rewards.adjust(plan._id, key, 25, 'Hello', 'Kai');
  assert.equal((await messages()).length, 0);
});

test('reward available: once per level reached, not once claimed, instead of the points message', async () => {
  await usePlan();
  const email = nextEmail();
  await optIn(email);
  const order = await makeOrder(email);
  await orders.setStatus(order._id, 'Completed', 'Kai');
  const list = await messages({ customerKey: email });
  assert.deepEqual(list.map((entry) => [entry.event, entry.kind, entry.category]), [['reward.available', 'auto-marketing', 'marketing']]);
  const sent = await deliver(list[0]);
  assert.match(sent.subject, /\$5 store credit/);
  assert.match(sent.body, /Log in to your account to claim it/);
  assert.match(sent.body, /1 Test St/);
  await rewards.adjust(plan._id, email, 5, 'More', 'Kai');
  assert.equal((await messages({ event: 'reward.available', customerKey: email })).length, 1, 'already over the level');

  const claimer = nextEmail();
  await optIn(claimer);
  await rewards.adjust(plan._id, claimer, 20, 'Hi', 'Kai');
  const [waiting] = await messages({ customerKey: claimer });
  await rewards.redeem(plan._id, plan.levels[0].id, { email: claimer });
  assert.equal((await deliver(waiting)).reason, 'claimed');
});

test('reward available: an automatic code is included; consent withdrawn before sending stops it', async () => {
  await usePlan([{ cost: 10, auto: true, reward: { kind: 'code', benefit: { target: 'order', type: 'amount', value: 3 } } }]);
  const email = nextEmail();
  await optIn(email);
  await rewards.adjust(plan._id, email, 10, 'Hi', 'Kai');
  const [message] = await messages({ customerKey: email });
  const sent = await deliver(message);
  assert.equal(sent.status, 'dry-run');
  assert.match(sent.body, /Your code: RW-[0-9A-F]{8}/);
  await rewards.adjust(plan._id, email, 10, 'Again', 'Kai');
  await db.prefs.record(email, { marketingEmail: false }, 'test');
  const [second] = await messages({ customerKey: email, status: 'queued' });
  assert.equal((await deliver(second)).reason, 'no-consent');
});

test('points available: at most once per gap', async () => {
  await usePlan([{ cost: 100, auto: false, reward: { kind: 'credit', amount: 5 } }]);
  const email = nextEmail();
  await optIn(email);
  await rewards.adjust(plan._id, email, 10, 'Hi', 'Kai');
  await rewards.adjust(plan._id, email, 11, 'Hi', 'Kai');
  const list = await messages({ customerKey: email });
  assert.deepEqual(list.map((entry) => entry.event), ['points.available']);
  const sent = await deliver(list[0]);
  assert.match(sent.subject, /You have 21 points/);
  assert.match(sent.body, /Only 79 more points until \$5 store credit/);
});

test('reminder: after the wait, spaced out, up to the limit, and stops once claimed', async () => {
  await setOn('points-available', false);
  await setOn('reward-available', false);
  await usePlan();
  const email = nextEmail();
  await optIn(email);
  await rewards.adjust(plan._id, email, 20, 'Hi', 'Kai');
  const start = Date.now();
  const at = (days) => new Date(start + days * DAY + 60000);
  const mine = () => messages({ event: 'rewards.reminder', customerKey: email });
  assert.equal(await templates.remindUnclaimed(at(20)), 0, 'off');
  await templates.saveBuiltIn('rewards-reminder', { enabled: true, afterDays: 14, everyDays: 7, maxTimes: 2 });
  await templates.remindUnclaimed(at(13));
  assert.equal((await mine()).length, 0);
  await templates.remindUnclaimed(at(14));
  // The queue stamps today's date, so move the first one to when it "went".
  await db.messages.update((await mine())[0]._id, { createdAt: at(14) });
  await templates.remindUnclaimed(at(14));
  assert.equal((await mine()).length, 1, 'no duplicates');
  await templates.remindUnclaimed(at(20));
  assert.equal((await mine()).length, 1, 'too soon');
  await templates.remindUnclaimed(at(21.1));
  assert.equal((await mine()).length, 2);
  for (const message of await mine()) await db.messages.update(message._id, { createdAt: at(15) });
  await templates.remindUnclaimed(at(60));
  assert.equal((await mine()).length, 2, 'limit reached');

  const [message] = await mine();
  assert.match((await deliver({ ...message, expiresAt: null })).body, /You still have 20 points[\s\S]*\$5 store credit/);
  await rewards.redeem(plan._id, plan.levels[0].id, { email });
  assert.equal((await deliver({ ...message, expiresAt: null })).reason, 'claimed');
  communicationStore.resetMemory();
  await optIn(email);
  assert.equal(await templates.remindUnclaimed(at(90)), 0, 'nothing left');
});

test('staff can add their own message for a new event; rewards messages are email only', async () => {
  const input = { name: 'Credit note', event: 'credit.added', delayMinutes: 60, email: { on: true, subject: '{credit} for you', text: 'Balance {creditBalance}' } };
  const saved = templates.describeAutomation(await templates.saveAutomation('', input, 'Kai'));
  assert.match(saved.trigger, /Store credit is added/);
  assert.equal(saved.timing, '1 hour later');
  const email = nextEmail();
  await templates.onStoreCredit(await storeCredit.add(email, { amountCents: 400, reason: 'Hi', by: 'Kai' }));
  const own = (await messages()).find((entry) => entry.automationId === String(saved._id));
  assert.equal((await deliver(own)).subject, '$4.00 for you');
  await templates.removeAutomation(saved._id);
  await assert.rejects(templates.saveAutomation('', { name: 'x', event: 'reward.available', sms: { on: true, text: 'hi' } }), /email only/);
});

test('marketing HTML always has an unsubscribe link and the address', async () => {
  const unsubscribe = '<%asm_group_unsubscribe_raw_url%>';
  for (const email of [{ mode: 'html', html: '<html><body><p>Hi {first}</p></body></html>' }, { mode: 'text', text: 'Hi {first}' }]) {
    const out = await templates.renderAutomation({ event: 'points.available', email: { on: true, subject: 's', headline: '', text: '', ...email } }, null, { vars: await templates.sampleVars('points.available', { customer: {} }), links: { unsubscribe } });
    assert.ok(out.html.includes(unsubscribe));
    assert.ok(out.html.includes('1 Test St'));
  }
});
