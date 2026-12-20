// Rewards plans (earning on completed orders, multipliers, payouts as store credit
// or one-use codes, cancellations, staff changes, choosing a reward) and the
// "How was your order?" link and message.
// Run: node --test scripts/rewards.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-rewards-'));
process.env.MONGODB_URI = '';
delete process.env.NOTIFICATIONS_ENABLED;
const rewards = require('../lib/rewards');
const orders = require('../lib/orders');
const ratings = require('../lib/ratings');
const storeCredit = require('../lib/storeCredit');
const discounts = require('../lib/discounts');
const ratingRequests = require('../lib/ratingRequests');
const communicationStore = require('../lib/communicationStore');
const communications = require('../lib/communications');

communicationStore.useBackend('memory');

const customer = (email, extra = {}) => ({ firstName: 'Heather', lastName: 'McKee', fullName: 'Heather McKee', email, phone: '5555550100', ...extra });
const pint = (flavor, quantity = 1) => ({ productId: 'take-home', name: 'Pint', flavor, size: 'Pint', quantity, price: 7.95 });
// Wednesday, Dec 16 2026 at noon in Denver.
const WEDNESDAY = '2026-12-16T19:00:00.000Z';

async function completedOrder(email, items, extra = {}) {
  const subtotal = items.reduce((total, item) => total + item.price * item.quantity, 0);
  const { createdAt = WEDNESDAY, ...rest } = extra;
  const order = await orders.create({ customer: customer(email), items, subtotal, total: subtotal, status: 'Ready', paymentStatus: 'paid', ...rest });
  await orders.update(order._id, { createdAt });
  return orders.setStatus(order._id, 'Completed', 'Kai');
}

test('plan: cleaned, labels and checks', () => {
  const plan = rewards.cleanPlan({
    name: ' Scoop Club ',
    earn: [{ type: 'spend', amount: 1 }, { type: 'item', amount: 1, productId: 'take-home', size: 'Pint' }],
    levels: [{ cost: 100, reward: { kind: 'credit', amount: 5 } }, { cost: 10, auto: false, reward: { kind: 'code', benefit: { target: 'item', type: 'percent', value: 100, productId: 'take-home', size: 'Pint' } } }],
    multipliers: [{ days: [3], factor: 2 }]
  });
  assert.equal(plan.name, 'Scoop Club');
  assert.deepEqual(plan.levels.map((level) => level.cost), [10, 100]);
  assert.equal(rewards.rewardLabel(plan.levels[0]), 'Free pint');
  assert.equal(rewards.earnLabel(plan.earn[1]), '1 point for each pint');
  assert.equal(rewards.rewardLabel(plan.levels[1]), '$5 store credit');
  assert.throws(() => rewards.cleanPlan({ name: 'X', earn: [], levels: [] }), /at least one way to earn/);
  assert.throws(() => rewards.cleanPlan({ name: 'X', earn: [{ type: 'spend', amount: 1 }], levels: [] }), /at least one reward/);
  assert.throws(() => rewards.cleanPlan({ name: 'X', earn: [{ type: 'item', amount: 1 }], levels: [{ cost: 5, reward: { kind: 'credit', amount: 1 } }] }), /which items earn/);
  assert.throws(() => rewards.cleanPlan({ name: 'X', earn: [{ type: 'spend', amount: 1 }], levels: [{ cost: 5, reward: { kind: 'code', benefit: { target: 'order', type: 'percent', value: 150 } } }] }), /at most 100%/);
});

test('earning: points per $ with a Wednesday 2x, auto store credit, cancel takes points back', async () => {
  const plan = await rewards.savePlan('', {
    name: 'Points',
    earn: [{ type: 'spend', amount: 1 }, { type: 'first-order', amount: 10 }],
    multipliers: [{ days: [3], factor: 2 }],
    levels: [{ cost: 50, reward: { kind: 'credit', amount: 5 } }]
  }, 'Owner');
  const first = await completedOrder('heather@example.com', [pint('Honeycomb', 3)]); // $23.85 → 23 × 2 = 46, +10 first order
  let [mine] = await rewards.summaryFor(['heather@example.com']);
  assert.equal(mine.name, 'Points');
  // 56 earned, 50 turned into $5 credit automatically.
  assert.equal(mine.balance, 6);
  assert.equal(await storeCredit.balanceCents('heather@example.com'), 500);
  assert.equal(mine.rewards[0].title, '$5 store credit');
  assert.ok(mine.history.some((entry) => /2× Wed/.test(entry.reason)));

  // Completing again doesn't double count; a second order gets no first-order bonus.
  await orders.setStatus(first._id, 'Ready', 'Kai');
  await orders.setStatus(first._id, 'Completed', 'Kai');
  [mine] = await rewards.summaryFor(['heather@example.com']);
  assert.equal(mine.balance, 6);
  const second = await completedOrder('heather@example.com', [pint('Mint Chocolate Chip', 1)], { createdAt: '2026-12-17T19:00:00.000Z' }); // Thursday: 7 points
  [mine] = await rewards.summaryFor(['heather@example.com']);
  assert.equal(mine.balance, 13);

  // Cancelling takes its points back; credit already given stays.
  await orders.setStatus(second._id, 'Cancelled', 'Kai');
  [mine] = await rewards.summaryFor(['heather@example.com']);
  assert.equal(mine.balance, 6);
  assert.equal(await storeCredit.balanceCents('heather@example.com'), 500);
  await rewards.savePlan(plan._id, { ...plan, active: false }, 'Owner');
});

test('punch card: a pint stamp each; customer picks a free-pint code; staff adjust', async () => {
  const plan = await rewards.savePlan('', {
    name: 'Pint Card', unit: 'stamps',
    earn: [{ type: 'item', amount: 1, productId: 'take-home', size: 'Pint' }, { type: 'rating', amount: 1, maxPerOrder: 2 }],
    levels: [{ cost: 5, auto: false, reward: { kind: 'code', expiresDays: 30, benefit: { target: 'item', type: 'percent', value: 100, productId: 'take-home', size: 'Pint' } } }]
  }, 'Owner');
  const order = await completedOrder('phil@example.com', [pint('Honeycomb', 2), pint('Mint Chocolate Chip', 1), pint('Vanilla Sweet Cream', 1)]);
  let [card] = await rewards.summaryFor(['phil@example.com']);
  assert.equal(card.balance, 4);
  assert.equal(card.levels[0].canRedeem, false);
  assert.equal(card.next.toGo, 1);

  // Rating earns a stamp per flavor, up to 2 per order, once each.
  await ratings.rate(order, 'take-home:Honeycomb', 5, 'link');
  await ratings.rate(order, 'take-home:Honeycomb', 4, 'link');
  await ratings.rate(order, 'take-home:Mint Chocolate Chip', 5, 'link');
  await ratings.rate(order, 'take-home:Vanilla Sweet Cream', 5, 'link');
  [card] = await rewards.summaryFor(['phil@example.com']);
  assert.equal(card.balance, 6);
  assert.equal(card.levels[0].canRedeem, true);

  const given = await rewards.redeem(plan._id, card.levels[0].id, { email: 'phil@example.com' });
  assert.match(given.code, /^RW-[0-9A-F]{8}$/);
  const code = await discounts.findCode(given.code);
  assert.deepEqual(code.allowedEmails, ['phil@example.com']);
  assert.equal(code.maxUses, 1);
  assert.ok(code.endsAt);
  assert.equal(code.benefits[0].value, 100);
  [card] = await rewards.summaryFor(['phil@example.com']);
  assert.equal(card.balance, 1);
  await assert.rejects(() => rewards.redeem(plan._id, card.levels[0].id, { email: 'phil@example.com' }), /You need 5 stamps/);

  await rewards.adjust(plan._id, 'phil@example.com', 2, 'Missed stamp at the counter', 'Kai');
  card = (await rewards.summaryFor(['phil@example.com'], { staff: true })).find((entry) => entry.planId === plan._id);
  assert.equal(card.balance, 3);
  assert.equal(card.history[0].by, 'Kai');
  await assert.rejects(() => rewards.adjust(plan._id, 'phil@example.com', 2, '', 'Kai'), /Say why/);
  await rewards.savePlan(plan._id, { ...plan, active: false }, 'Owner');
});

test('plans for tagged customers skip everyone else', async () => {
  const plan = await rewards.savePlan('', { name: 'VIP', audience: 'tagged', tags: ['VIP'], earn: [{ type: 'order', amount: 5 }], levels: [{ cost: 100, reward: { kind: 'credit', amount: 10 } }] }, 'Owner');
  await completedOrder('someone@example.com', [pint('Mint Chocolate Chip')]);
  assert.equal(await rewards.balance(plan._id, ['someone@example.com']), 0);
  await rewards.savePlan(plan._id, { ...plan, active: false }, 'Owner');
});

test('rating link and "How was your order?" message', async () => {
  await rewards.savePlan('', { name: 'Raters', earn: [{ type: 'rating', amount: 10 }], levels: [{ cost: 100, reward: { kind: 'credit', amount: 5 } }] }, 'Owner');
  await ratingRequests.saveSettings({ enabled: true, delayHours: 24, email: true, sms: true }, 'Owner');
  const order = await completedOrder('dana@example.com', [pint('Honeycomb'), pint('Mint Chocolate Chip')], { communicationConsent: { orderEmail: true, orderSms: true } });

  // The token opens that order, and only that order.
  const link = ratingRequests.linkFor(order);
  const token = link.split('#t=')[1];
  assert.equal(String((await ratingRequests.orderForToken(token))._id), String(order._id));
  assert.equal(await ratingRequests.orderForToken(`${token}x`), null);

  // Completing queued an email and a text for tomorrow, with the link and the offer.
  const queued = await communicationStore.current().messages.list({ orderId: String(order._id) });
  const email = queued.find((message) => message.kind === 'rate-email');
  const text = queued.find((message) => message.kind === 'sms-rate');
  assert.ok(email && text);
  assert.ok(email.text.includes('/rate#t=') && email.text.includes('Earn 10 points for each flavor you rate.'));
  assert.ok(new Date(email.sendAfter).getTime() > Date.now() + 23 * 3600000);
  assert.match(email.text, /^Hi Heather,/);

  // With sending off, processing records what would go (dry run) for an opted-in customer.
  const db = communicationStore.current();
  await db.prefs.create({ email: 'dana@example.com', phone: '5555550100', orderEmail: true, orderSms: true, history: [] });
  await communications.processMessage(email, db, false, new Date(Date.now() + 25 * 3600000));
  assert.equal((await db.messages.list({ key: email.key }))[0].status, 'dry-run');

  // Once everything's rated, the ask isn't sent.
  await ratings.rate(order, 'take-home:Honeycomb', 5, 'link');
  await ratings.rate(order, 'take-home:Mint Chocolate Chip', 4, 'link');
  await communications.processMessage(text, db, false, new Date('2026-12-21T19:00:00.000Z'));
  const after = (await db.messages.list({ key: text.key }))[0];
  assert.equal(after.status, 'suppressed');
  assert.equal(after.reason, 'already-rated');

  // Settings must keep the link.
  await assert.rejects(() => ratingRequests.saveSettings({ emailText: 'Rate us!' }), /Keep \{link\}/);
});
