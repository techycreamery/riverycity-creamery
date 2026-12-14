// SMS queue, reminders, quiet hours, keywords and campaigns against the in-memory
// store. No provider is ever called: fetch throws if anything tries to send.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

process.env.BUSINESS_TIMEZONE = 'America/Denver';
delete process.env.NOTIFICATIONS_ENABLED;
const store = require('../lib/communicationStore');
const service = require('../lib/communications');
const schedule = require('../lib/smsSchedule');
const inMemoryOrders = require('../lib/inMemoryOrders');
const { buildWindows, resolveDeliveryWindow } = require('../routes/deliveryWindowsRoutes');

store.useBackend('memory');
global.fetch = async () => { throw new Error('Must not call a provider'); };
const db = store.current();

function order(overrides = {}) {
  return inMemoryOrders.createOrder({
    customer: { firstName: 'Test', lastName: 'Customer', fullName: 'Test Customer', email: `t${crypto.randomUUID()}@example.invalid`, phone: '(406) 555-0100' },
    fulfillmentMethod: 'pickup', pickupTime: '2030-07-04T15:00', items: [{ productId: 'p', name: 'Pint', quantity: 1, price: 9 }], total: 9,
    communicationConsent: { orderEmail: true, orderSms: true, marketingEmail: false, marketingSms: false },
    paymentStatus: 'succeeded', paymentTestMode: false, paymentIntentId: `pi_${crypto.randomUUID()}`,
    ...overrides
  });
}
const byKind = async (orderId) => Object.fromEntries((await db.messages.list({ orderId: String(orderId) })).map(m => [m.kind, m]));
beforeEach(() => { store.resetMemory(); delete process.env.NOTIFICATIONS_ALLOW_TEST; });

test('zoned times and quiet hours use the shop time zone', () => {
  const noon = schedule.zonedDate(2030, 7, 4, 12, 0);
  assert.equal(noon.toISOString(), '2030-07-04T18:00:00.000Z'); // MDT = UTC-6
  assert.equal(schedule.inQuietHours(schedule.zonedDate(2030, 7, 4, 22, 0)), true);
  assert.equal(schedule.inQuietHours(noon), false);
  assert.equal(schedule.nextAllowedTime(schedule.zonedDate(2030, 7, 4, 22, 0)).toISOString(), schedule.zonedDate(2030, 7, 5, 8, 0).toISOString());
  assert.equal(schedule.nextAllowedTime(schedule.zonedDate(2030, 7, 5, 3, 0)).toISOString(), schedule.zonedDate(2030, 7, 5, 8, 0).toISOString());
});

test('delivery window labels resolve back to their start time', () => {
  const now = schedule.zonedDate(2030, 7, 5, 9, 0);
  const windows = buildWindows(now);
  assert.equal(windows[0].startsAt.toISOString(), schedule.zonedDate(2030, 7, 5, 12, 0).toISOString());
  assert.match(windows[0].label, /Fri, Jul 5 • 12:00 PM - 2:00 PM/);
  assert.equal(resolveDeliveryWindow(windows[3].label, now).startsAt.toISOString(), windows[3].startsAt.toISOString());
  assert.equal(resolveDeliveryWindow('not a window', now), null);
});

test('paid order with text consent queues a confirmation and a reminder before pickup', async () => {
  const o = order();
  await service.queueOrder(o);
  const messages = await byKind(o._id);
  assert.equal(messages.sms.status, 'queued');
  assert.equal(messages.sms.category, 'transactional');
  assert.equal(messages['sms-reminder'].sendAfter.toISOString(), schedule.zonedDate(2030, 7, 4, 14, 0).toISOString());
  assert.equal(messages['sms-welcome'], undefined, 'no marketing text without marketing consent');
  assert.equal(inMemoryOrders.getOrderById(o._id).communicationsQueued, true);
  await service.queueOrder(o); // idempotent
  assert.equal((await db.messages.list({ orderId: String(o._id) })).length, 3);
});

test('without text consent no SMS is queued', async () => {
  const o = order({ communicationConsent: { orderEmail: true, orderSms: false, marketingSms: false } });
  await service.queueOrder(o);
  assert.deepEqual(Object.keys(await byKind(o._id)), ['email']);
});

test('dry run renders the exact text, marks it dry-run and sends nothing', async () => {
  const o = order({ communicationConsent: { orderEmail: false, orderSms: true, marketingSms: true } });
  await service.queueOrder(o);
  await service.tick();
  const messages = await byKind(o._id);
  assert.equal(messages.sms.status, 'dry-run');
  assert.match(messages.sms.body, /^Steel Barrel Creamery: Order #\w{6} is confirmed\. Total \$9\.00\. Pickup: Thu, Jul 4, 3:00 PM\. Reply STOP/);
  assert.equal(messages['sms-welcome'].status, 'dry-run');
  assert.match(messages['sms-welcome'].body, /up to 4 msgs\/mo.*Reply HELP for help, STOP to cancel/);
  assert.equal(messages['sms-reminder'].status, 'queued', 'reminder waits until its time');
});

test('test-mode payments are suppressed unless NOTIFICATIONS_ALLOW_TEST', async () => {
  const o = order({ paymentTestMode: true });
  await service.queueOrder(o);
  await service.tick();
  assert.equal((await byKind(o._id)).sms.reason, 'test-payment');
});

test('reminders and marketing wait out quiet hours; expired reminders are dropped', async () => {
  const o = order();
  await service.queueOrder(o);
  const reminder = (await byKind(o._id))['sms-reminder'];
  await db.messages.update(reminder._id, { status: 'sending' });
  await service.processMessage(reminder, db, false, schedule.zonedDate(2030, 7, 3, 23, 0));
  let saved = (await byKind(o._id))['sms-reminder'];
  assert.equal(saved.status, 'queued');
  assert.equal(saved.sendAfter.toISOString(), schedule.zonedDate(2030, 7, 4, 8, 0).toISOString());
  await service.processMessage(saved, db, false, schedule.zonedDate(2030, 7, 4, 16, 0));
  assert.equal((await byKind(o._id))['sms-reminder'].reason, 'expired');
});

test('a pickup too soon for a reminder is logged as skipped', async () => {
  const soon = new Date(Date.now() + 10 * 60000);
  const p = schedule.localParts(soon);
  const pad = n => String(n).padStart(2, '0');
  const o = order({ pickupTime: `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}` });
  await service.queueOrder(o);
  const reminder = (await byKind(o._id))['sms-reminder'];
  assert.equal(reminder.status, 'suppressed');
  assert.equal(reminder.reason, 'ordered-within-reminder-lead');
});

test('STOP blocks every text to that phone; START lifts the block only; HELP replies', async () => {
  const o = order({ communicationConsent: { orderSms: true, marketingSms: true } });
  await service.queueOrder(o);
  assert.equal((await service.smsAudience()).size, 1);
  assert.deepEqual(await service.handleInboundSms({ From: '+14065550100', Body: ' stop ', MessageSid: 'SM1' }), { event: 'STOP', reply: null });
  assert.equal((await service.smsAudience()).size, 0);
  await service.tick();
  assert.equal((await byKind(o._id)).sms.reason, 'phone-opted-out');
  await service.handleInboundSms({ From: '+14065550100', Body: 'START', MessageSid: 'SM2' });
  assert.equal((await db.suppressions.get('+14065550100')).blocked, false);
  assert.equal((await service.smsAudience()).size, 0, 'START does not silently re-enable marketing');
  const help = await service.handleInboundSms({ From: '+14065550100', Body: 'help', MessageSid: 'SM3' });
  assert.match(help.reply, /Steel Barrel Creamery.*STOP/);
  const handled = await service.handleInboundSms({ From: '+14065550100', Body: 'help', OptOutType: 'HELP', MessageSid: 'SM4' });
  assert.equal(handled.reply, null, 'Twilio Advanced Opt-Out already replied');
});

test('campaigns go only to opted-in, unsuppressed phones, once per phone', async () => {
  await service.queueOrder(order({ communicationConsent: { orderSms: false, marketingSms: true } }));
  await service.queueOrder(order({ customer: { firstName: 'B', lastName: 'B', fullName: 'B B', email: 'b@example.invalid', phone: '406-555-0101' }, communicationConsent: { orderSms: true, marketingSms: false } }));
  await service.queueOrder(order({ customer: { firstName: 'C', lastName: 'C', fullName: 'C C', email: 'c@example.invalid', phone: '406-555-0102' }, communicationConsent: { marketingSms: true } }));
  await service.handleInboundSms({ From: '+14065550102', Body: 'STOP', MessageSid: 'SM9' });
  const result = await service.queueSmsCampaign({ campaignId: 'c1', text: 'Huckleberry is back!' }, db, schedule.zonedDate(2030, 7, 4, 22, 0));
  assert.equal(result.queued, 1);
  assert.equal(result.sendAfter.toISOString(), schedule.zonedDate(2030, 7, 5, 8, 0).toISOString());
  assert.equal(result.body, 'Steel Barrel Creamery: Huckleberry is back! Reply STOP to opt out.');
  const again = await service.queueSmsCampaign({ campaignId: 'c1', text: 'Huckleberry is back!' }, db);
  assert.equal(again.queued, 1);
  assert.equal((await db.messages.list({ kind: 'sms-marketing' })).length, 1, 'same campaign never duplicates');
});

test('sender routing: messaging service per category, From number only as a test-credential fallback', async () => {
  const saved = { ...process.env };
  const blocked = global.fetch;
  const sent = [];
  global.fetch = async (url, init) => { sent.push(Object.fromEntries(init.body)); return { ok: true, json: async () => ({ sid: 'SMfake' }) }; };
  try {
    Object.assign(process.env, { TWILIO_ACCOUNT_SID: `AC${'0'.repeat(32)}`, TWILIO_AUTH_TOKEN: 'x', TWILIO_MESSAGING_SERVICE_SID: 'MGmain', TWILIO_MARKETING_MESSAGING_SERVICE_SID: 'MGmarketing' });
    await service.sendSms('+14065550100', 'a');
    await service.sendSms('+14065550100', 'b', 'marketing');
    delete process.env.TWILIO_MESSAGING_SERVICE_SID; delete process.env.TWILIO_MARKETING_MESSAGING_SERVICE_SID;
    process.env.TWILIO_FROM_NUMBER = '+15005550006';
    await service.sendSms('+14065550100', 'c');
    assert.deepEqual(sent.map(p => p.MessagingServiceSid || p.From), ['MGmain', 'MGmarketing', '+15005550006']);
  } finally {
    global.fetch = blocked;
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
});
