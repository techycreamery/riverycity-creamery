// Referral codes: made once per customer, checked at checkout, and paid to the
// referrer when the friend's order is completed.
// Run: node --test scripts/referrals.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-referrals-'));
process.env.MONGODB_URI = '';
delete process.env.NOTIFICATIONS_ENABLED;
const rewards = require('../lib/rewards');
const referrals = require('../lib/referrals');
const orders = require('../lib/orders');
const refunds = require('../lib/refunds');
const discounts = require('../lib/discounts');
const orderEdits = require('../lib/orderEdits');
const templates = require('../lib/messageTemplates');
const communicationStore = require('../lib/communicationStore');
const { priceOrder, normalizeOrderPayload } = require('../lib/orderPayload');

communicationStore.useBackend('memory');
const credit = (cost, auto = true) => ({ cost, auto, reward: { kind: 'credit', amount: 5 } });
const pints = (quantity = 2) => [{ productId: 'take-home', name: 'Pint', flavor: 'Vanilla', size: 'Pint', quantity }];
let count = 0;
const friendly = (extra = {}) => {
  count += 1;
  return { firstName: 'Fran', lastName: 'Friend', fullName: 'Fran Friend', email: `friend${count}@example.com`, phone: `406555${1000 + count}`, ...extra };
};
let plan;
async function usePlan(rule = {}, extra = {}) {
  for (const old of await rewards.listPlans()) await rewards.savePlan(old._id, { ...old, active: false });
  plan = await rewards.savePlan('', { name: 'Club', earn: [{ type: 'spend', amount: 1 }, { type: 'referral', amount: 3, ...rule }], levels: [credit(1000)], ...extra });
  return plan;
}
let people = 0;
async function referrer(first = 'Riley') {
  people += 1;
  const key = `riley${people}@example.com`;
  return { key, code: (await referrals.summaryFor([key], { firstName: first })).code };
}
const price = (code, customer, extra = {}) => priceOrder({ items: pints(), fulfillmentMethod: 'pickup', discountCode: code, customer, ...extra });
async function place(code, customer, extra = {}) {
  const priced = await price(code, customer);
  return orders.create({ customer, items: priced.items, subtotal: priced.subtotal, total: priced.total, amountPaid: priced.total, discountCode: priced.discountCode, discountTotal: priced.discountTotal, referral: priced.referral, status: 'Paid', paymentStatus: 'paid', fulfillmentMethod: 'pickup', ...extra });
}
const points = (key) => rewards.balance(plan._id, [key]);

test('plan rules: checked and described', async () => {
  const base = { name: 'x', levels: [credit(10)] };
  assert.throws(() => rewards.cleanPlan({ ...base, earn: [{ type: 'referral', amount: 3 }] }), /needs a way to earn on orders/);
  assert.throws(() => rewards.cleanPlan({ ...base, earn: [{ type: 'referral', basis: 'flat', amount: 3 }, { type: 'referral', basis: 'flat', amount: 3 }] }), /one way to earn/);
  assert.throws(() => rewards.cleanPlan({ ...base, earn: [{ type: 'referral', basis: 'flat', amount: 3, friend: { type: 'percent', value: 150 } }] }), /up to 100%/);
  const [rule] = rewards.cleanPlan({ ...base, earn: [{ type: 'referral', basis: 'flat', amount: 50 }] }).earn;
  assert.equal(rule.firstOrderOnly, true);
  assert.equal(rewards.earnLabel(rule), '50 points for a friend’s first order with your code');
});

test('a code per customer: made once, never a discount code, only while a plan offers it', async () => {
  await usePlan();
  const mine = await referrer('Zoë');
  assert.match(mine.code, /^ZOE-[A-Z2-9]{4}$/);
  assert.equal((await referrals.summaryFor([mine.key], { firstName: 'Other' })).code, mine.code);
  const [a, b] = await Promise.all([1, 2].map(() => referrals.codeFor(['same@example.com'], 'Sam')));
  assert.equal(a, b);
  await assert.rejects(discounts.createCode({ code: mine.code.toLowerCase(), benefits: [{ target: 'order', type: 'percent', value: 5 }] }), /referral code/);
  await rewards.savePlan(plan._id, { ...plan, active: false });
  assert.equal(await referrals.summaryFor([mine.key]), null);
  await assert.rejects(price(mine.code, friendly()), /isn't active right now/);
});

test('3× the friend’s points, once, when completed; taken back when cancelled', async () => {
  await usePlan();
  const { key, code } = await referrer();
  const friend = friendly();
  const order = await place(code.toLowerCase(), friend);
  assert.deepEqual(order.referral, { code, benefit: null });
  assert.equal(await points(key), 0, 'nothing until completed');
  await orders.setStatus(order._id, 'Completed', 'Kai');
  const earned = await points(friend.email);
  assert.ok(earned > 0);
  assert.equal(await points(key), earned * 3);
  await orders.setStatus(order._id, 'Ready', 'Kai');
  await orders.setStatus(order._id, 'Completed', 'Kai');
  assert.equal(await points(key), earned * 3, 'once per order');
  assert.equal((await referrals.summaryFor([key])).friends, 1);
  const [plans] = await rewards.summaryFor([key]);
  assert.ok(!JSON.stringify(plans).includes(order._id.slice(-6).toUpperCase()), 'the friend’s order number stays private');
  await orders.setStatus(order._id, 'Cancelled', 'Kai');
  assert.equal(await points(key), 0);
  assert.equal(await points(friend.email), 0);
  assert.equal((await referrals.summaryFor([key])).friends, 0);
});

test('a full refund takes it back; a part refund doesn’t; refunded before completion earns nothing', async () => {
  await usePlan({ basis: 'flat', amount: 50 });
  const { key, code } = await referrer();
  const refund = async (order, amountCents) => refunds.refund(await orders.get(order._id), { amountCents, method: 'cash', reason: 'x', by: 'Kai' });
  const order = await place(code, friendly());
  await orders.setStatus(order._id, 'Completed', 'Kai');
  assert.equal(await points(key), 50);
  await refund(order, 100);
  assert.equal(await points(key), 50);
  await refund(order, Math.round(order.total * 100) - 100);
  assert.equal(await points(key), 0);
  await orders.setStatus(order._id, 'Cancelled', 'Kai');
  assert.equal(await points(key), 0, 'not taken back twice');
  const second = await place(code, friendly());
  await refund(second, Math.round(second.total * 100));
  await orders.setStatus(second._id, 'Completed', 'Kai');
  assert.equal(await points(key), 0);
});

test('not your own code, by email or phone', async () => {
  await usePlan();
  const { key, code } = await referrer();
  await assert.rejects(price(code, friendly({ email: key.toUpperCase() })), /your own code/);
  await orders.create({ customer: friendly({ email: key, phone: '(406) 555-7777' }), items: pints(1), subtotal: 5, total: 5, status: 'Paid' });
  await assert.rejects(price(code, friendly({ phone: '+1 406 555 7777' })), /your own code/);
  await assert.rejects(price(code, {}), /Enter your email or phone/);
  // Someone who gets around checkout still earns nothing.
  const order = await orders.create({ customer: friendly({ phone: '4065557777' }), items: pints(), subtotal: 20, total: 20, referral: { code }, status: 'Paid' });
  await orders.setStatus(order._id, 'Completed', 'Kai');
  assert.equal((await rewards.summaryFor([key]))[0].history.filter((entry) => entry.kind === 'referral').length, 0);
});

test('first order only, unless the plan allows every order', async () => {
  await usePlan({ basis: 'flat', amount: 10 });
  const { key, code } = await referrer();
  const friend = friendly();
  const first = await place(code, friend);
  await assert.rejects(price(code, friend), /first order/);
  await assert.rejects(price(code, friendly({ phone: friend.phone })), /first order/);
  await orders.setStatus(first._id, 'Completed', 'Kai');
  assert.equal(await points(key), 10);
  await rewards.savePlan(plan._id, { ...plan, earn: plan.earn.map((rule) => (rule.type === 'referral' ? { ...rule, firstOrderOnly: false } : rule)) });
  const again = await place(code, friend);
  await orders.setStatus(again._id, 'Completed', 'Kai');
  assert.equal(await points(key), 20);
});

test('the friend’s discount: applied, kept through edits, and never blocks a paid order', async () => {
  await usePlan({ friend: { type: 'percent', value: 10 }, minSubtotal: 10 });
  const { code } = await referrer();
  const friend = friendly();
  const priced = await price(code, friend);
  assert.equal(priced.discountTotal, Math.round(priced.subtotal * 10) / 100);
  assert.equal(priced.discounts[0].label, 'From a friend: 10% off');
  await assert.rejects(priceOrder({ items: pints(1), fulfillmentMethod: 'pickup', discountCode: code, customer: friend }), /\$10 or more/);

  const order = await place(code, friend);
  await rewards.savePlan(plan._id, { ...plan, active: false });
  const { priced: edited } = await orderEdits.priceEdit(order, { items: pints(3) }, { by: 'staff' });
  assert.equal(edited.discountTotal, Math.round(edited.subtotal * 10) / 100);
  assert.equal(edited.referral.code, code);

  // Charged with the discount, then the plan ended (or the email changed) before saving.
  const body = { items: pints(), fulfillmentMethod: 'pickup', discountCode: code, customer: friendly({ email: friend.email }), total: priced.total };
  assert.equal((await normalizeOrderPayload(body, { paid: true })).computedTotal, priced.total);
  assert.equal((await normalizeOrderPayload({ ...body, total: priced.subtotal }, { paid: true })).computedTotal, priced.subtotal);
});

test('it doesn’t use up the referrer’s own first-order bonus, and tells them about the reward', async () => {
  await usePlan({ basis: 'flat', amount: 20 }, { earn: [{ type: 'referral', basis: 'flat', amount: 20 }, { type: 'first-order', amount: 7 }], levels: [credit(20, false)] });
  const { key, code } = await referrer();
  await communicationStore.current().prefs.create({ email: key, marketingEmail: true, verifiedAt: new Date() });
  await templates.saveBuiltIn('reward-available', { enabled: true });
  await orders.setStatus((await place(code, friendly()))._id, 'Completed', 'Kai');
  const queued = await communicationStore.current().messages.list({ customerKey: key }, 10);
  assert.deepEqual(queued.map((message) => message.event), ['reward.available']);
  const own = await orders.create({ customer: friendly({ email: key }), items: pints(), subtotal: 20, total: 20, status: 'Paid' });
  await orders.setStatus(own._id, 'Completed', 'Kai');
  assert.equal(await points(key), 27);
});
