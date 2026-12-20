// Suppliers (account details, encrypted website password, delivery days and
// cutoffs) and orders to suppliers (drafts filled by low stock, sending,
// receiving into stock).
// Run: node --test scripts/suppliers.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-suppliers-'));
process.env.MONGODB_URI = '';
delete process.env.NOTIFICATIONS_ENABLED;
const store = require('../lib/store');
const catalog = require('../lib/catalog');
const suppliers = require('../lib/suppliers');
const supplierOrders = require('../lib/supplierOrders');
const inventory = require('../lib/inventory');

const items = store.collection('catalog_items');

test('supplier: details cleaned; password encrypted, kept, replaced, removed; never in the public view', () => {
  const saved = suppliers.clean({ name: ' Sysco ', orderEmail: 'Orders@Sysco.example', accountNumber: 'A-123', deliveryDays: [2, 5, 5, 9], cutoffDays: 1, cutoffTime: '14:00', minimumOrder: '150', password: 'hunter2', loginUser: 'creamery' }, {}, 'Kai');
  assert.equal(saved.name, 'Sysco');
  assert.equal(saved.orderEmail, 'orders@sysco.example');
  assert.deepEqual(saved.deliveryDays, [2, 5]);
  assert.equal(saved.minimumOrder, 150);
  assert.ok(saved.loginSecret.startsWith('v1:') && !saved.loginSecret.includes('hunter2'));
  assert.equal(suppliers.decrypt(saved.loginSecret), 'hunter2');
  assert.equal(saved.passwordSetBy, 'Kai');
  const view = suppliers.publicView(saved);
  assert.equal(view.hasPassword, true);
  assert.equal('loginSecret' in view, false);
  assert.ok(!JSON.stringify(view).includes('hunter2'));
  assert.equal(suppliers.decrypt(suppliers.clean({ name: 'Sysco', orderEmail: 'o@s.example' }, saved).loginSecret), 'hunter2');
  assert.equal(suppliers.decrypt(suppliers.clean({ name: 'Sysco', orderEmail: 'o@s.example', password: 'new-one' }, saved).loginSecret), 'new-one');
  assert.equal(suppliers.clean({ name: 'Sysco', orderEmail: 'o@s.example', removePassword: true }, saved).loginSecret, '');
  assert.throws(() => suppliers.clean({ name: 'X', orderMethod: 'email' }), /email address orders go to/);
  assert.throws(() => suppliers.clean({ name: 'X', orderMethod: 'api' }), /API connection/);
  assert.throws(() => suppliers.clean({ name: 'X', orderMethod: 'phone', minimumOrder: -1 }), /Minimum order/);
});

test('revealing a password is recorded', async () => {
  const saved = await suppliers.collection.insert(suppliers.clean({ name: 'Dairy', orderMethod: 'phone', password: 'moo' }, {}, 'Kai'));
  assert.equal(await suppliers.reveal(saved._id, { id: 'u1', name: 'Owner' }), 'moo');
  const log = await suppliers.revealLog(saved._id);
  assert.equal(log.length, 1);
  assert.equal(log[0].by, 'Owner');
  const none = await suppliers.collection.insert(suppliers.clean({ name: 'No login', orderMethod: 'phone' }));
  await assert.rejects(suppliers.reveal(none._id, {}), /No password is saved/);
});

test('next delivery: the first delivery day whose cutoff (shop time) is still ahead', () => {
  process.env.BUSINESS_TIMEZONE = 'America/Denver';
  const supplier = { deliveryDays: [2, 5], cutoffDays: 1, cutoffTime: '14:00' };
  // Mon Dec 21, 11:00 shop time: Tuesday's cutoff (Mon 14:00) is ahead.
  assert.equal(suppliers.nextDelivery(supplier, new Date('2026-12-21T18:00:00Z')).date, '2026-12-22');
  // Mon 15:00: missed it, so Friday.
  assert.equal(suppliers.nextDelivery(supplier, new Date('2026-12-21T22:00:00Z')).date, '2026-12-25');
  assert.equal(suppliers.nextDelivery({ deliveryDays: [] }), null);
});

test('low stock fills the draft; sending is off; mark ordered; receive into stock', async () => {
  const supplier = await suppliers.collection.insert(suppliers.clean({ name: 'Cups Co', orderEmail: 'orders@cups.example', accountNumber: 'C-9', deliveryDays: [1, 2, 3, 4, 5], minimumOrder: 50 }));
  const cups = await items.insert(catalog.cleanItem({ type: 'ingredient', name: 'Pint cups', cost: 20, quantity: 100, unit: 'each', onHand: 30, reorderAt: 20, fillTo: 200, supplierId: supplier._id }, []));
  // Made here things never go on a supplier order.
  assert.equal(await supplierOrders.addLow({ type: 'product', supplierId: supplier._id }, null, {}), null);

  await inventory.adjust({ itemId: cups._id, change: -15, reason: 'used', by: 'Kai' });
  let [draft] = (await supplierOrders.list()).filter((order) => order.supplierId === supplier._id);
  assert.equal(draft.status, 'draft');
  assert.deepEqual(draft.lines.map((line) => [line.name, line.quantity, line.unit, line.unitCost]), [['Pint cups', 185, 'each', 0.2]]);
  assert.equal(draft.total, 37);
  assert.equal(draft.belowMinimum, true); // $37 < $50 minimum
  assert.ok(draft.deliveryDate);
  // A task says it's on the draft.
  const task = (await store.collection('tasks').list()).find((entry) => entry.catalogItemId === cups._id);
  assert.match(task.notes, /Added to the draft order for Cups Co/);
  assert.match(task.notes, /Account: C-9/);

  // Changed by hand: low stock doesn't change it again.
  draft = await supplierOrders.save(draft._id, { lines: [{ itemId: cups._id, quantity: 300 }], notes: 'Leave at back door' }, 'Kai');
  await inventory.adjust({ itemId: cups._id, change: -10, reason: 'used', by: 'Kai' });
  assert.equal((await supplierOrders.collection.get(draft._id)).lines[0].quantity, 300);

  const text = supplierOrders.orderText(draft, supplier);
  assert.match(text, /account C-9/);
  assert.match(text, /- 300 each Pint cups/);
  assert.match(text, /Notes: Leave at back door/);

  // Email with sending off: refused, nothing changes.
  await assert.rejects(supplierOrders.send(draft._id, 'email', 'Kai'), /Sending is turned off/);
  assert.equal((await supplierOrders.collection.get(draft._id)).status, 'draft');
  const ordered = await supplierOrders.send(draft._id, 'phone', 'Kai');
  assert.equal(ordered.status, 'ordered');
  await assert.rejects(supplierOrders.save(draft._id, { notes: 'x' }, 'Kai'), /Only a draft/);
  // The next low-stock alert starts a new draft rather than changing a sent order.

  // 200 came in, then the rest.
  let received = await supplierOrders.receive(draft._id, [{ index: 0, quantity: 200 }], 'Kai');
  assert.equal(received.status, 'ordered');
  assert.equal((await items.get(cups._id)).onHand, 205); // 5 + 200
  received = await supplierOrders.receive(draft._id, [], 'Kai');
  assert.equal(received.status, 'received');
  assert.equal((await items.get(cups._id)).onHand, 305);
  const moves = await inventory.history({ itemId: cups._id });
  assert.deepEqual(moves.slice(0, 2).map((entry) => [entry.reason, entry.change]), [['received', 100], ['received', 200]]);
  await assert.rejects(supplierOrders.cancel(draft._id, 'Kai'), /closed/);
});

test('order lines: checked, no duplicates', async () => {
  const supplier = (await suppliers.collection.list()).find((entry) => entry.name === 'Cups Co');
  const cups = (await items.list()).find((entry) => entry.name === 'Pint cups');
  await assert.rejects(supplierOrders.cleanLines([{ itemId: cups._id, quantity: 1 }, { itemId: cups._id, quantity: 2 }], supplier._id), /on the order twice/);
  await assert.rejects(supplierOrders.cleanLines([{ itemId: cups._id, quantity: 0 }], supplier._id), /how much Pint cups/);
  await assert.rejects(supplierOrders.cleanLines([{ itemId: 'nope', quantity: 1 }], supplier._id), /choose an ingredient/);
});

test('auto-send: goes out in its lead time before the cutoff; held, under minimum and missed cases', async () => {
  process.env.BUSINESS_TIMEZONE = 'America/Denver';
  const communications = require('../lib/communications');
  const sent = [];
  const realSend = communications.sendEmail;
  communications.sendEmail = async (to, subject, text) => { sent.push({ to, subject, text }); return 'id'; };
  try {
    // Delivers Tuesdays; order by Monday 14:00; send an hour before.
    const supplier = await suppliers.collection.insert(suppliers.clean({ name: 'Auto Dairy', orderEmail: 'orders@auto.example', deliveryDays: [2], cutoffDays: 1, cutoffTime: '14:00', autoSend: true, autoSendMinutes: 60, minimumOrder: 10 }));
    assert.equal(supplier.autoSend, true);
    assert.equal(suppliers.clean({ name: 'P', orderMethod: 'phone', autoSend: true }).autoSend, false); // phone can't send itself
    const milk = await items.insert(catalog.cleanItem({ type: 'ingredient', name: 'Auto milk', cost: 4, quantity: 1, unit: 'gallon', supplierId: supplier._id }, []));
    let draft = await supplierOrders.draftFor(supplier._id, 'Kai');
    draft = await supplierOrders.save(draft._id, { lines: [{ itemId: milk._id, quantity: 1 }], deliveryDate: '2026-12-22' }, 'Kai');
    const [listed] = (await supplierOrders.list()).filter((order) => order._id === draft._id);
    assert.equal(listed.autoSendAt, '2026-12-21T13:00');
    assert.equal(listed.cutoffAt, '2026-12-21T14:00');

    // Sending is off: nothing happens.
    delete process.env.NOTIFICATIONS_ENABLED;
    assert.deepEqual((await supplierOrders.autoSendDue(new Date('2026-12-21T20:30:00Z'))).sent, []);
    process.env.NOTIFICATIONS_ENABLED = 'true';
    // 12:30 shop time: too early.
    assert.deepEqual((await supplierOrders.autoSendDue(new Date('2026-12-21T19:30:00Z'))).sent, []);
    // 13:30: $4 is under the $10 minimum, so it's held (and managers told once).
    let done = await supplierOrders.autoSendDue(new Date('2026-12-21T20:30:00Z'));
    assert.deepEqual(done.held, [draft._id]);
    assert.equal(sent.length, 0);
    assert.match((await supplierOrders.collection.get(draft._id)).history.at(-1).text, /under the \$10 minimum/);
    // Bumped to 3 gallons ($12): it goes.
    await supplierOrders.save(draft._id, { lines: [{ itemId: milk._id, quantity: 3 }] }, 'Kai');
    done = await supplierOrders.autoSendDue(new Date('2026-12-21T20:35:00Z'));
    assert.deepEqual(done.sent, [draft._id]);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, 'orders@auto.example');
    assert.match(sent[0].text, /- 3 gallon Auto milk/);
    const order = await supplierOrders.collection.get(draft._id);
    assert.equal(order.status, 'ordered');
    assert.equal(order.orderedBy, 'Auto-send');

    // Held: waits; then a missed cutoff moves it to the next Tuesday.
    let next = await supplierOrders.draftFor(supplier._id, 'Kai');
    next = await supplierOrders.save(next._id, { lines: [{ itemId: milk._id, quantity: 5 }], deliveryDate: '2026-12-29', hold: true }, 'Kai');
    assert.equal((await supplierOrders.list()).find((entry) => entry._id === next._id).autoSendAt, '');
    assert.deepEqual((await supplierOrders.autoSendDue(new Date('2026-12-28T20:30:00Z'))).sent, []);
    await supplierOrders.save(next._id, { hold: false }, 'Kai');
    done = await supplierOrders.autoSendDue(new Date('2026-12-28T21:30:00Z')); // 14:30, past the cutoff
    assert.deepEqual(done.moved, [next._id]);
    assert.equal((await supplierOrders.collection.get(next._id)).deliveryDate, '2027-01-05');
    assert.equal(sent.length, 1);
  } finally {
    communications.sendEmail = realSend;
    delete process.env.NOTIFICATIONS_ENABLED;
  }
});
