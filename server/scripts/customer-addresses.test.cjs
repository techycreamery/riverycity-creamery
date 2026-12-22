// Customer addresses as their own records: filled in from delivery orders,
// matched by street + ZIP, current vs moved out, and orders keep their copy.
// Run: node --test scripts/customer-addresses.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-addresses-'));
process.env.MONGODB_URI = '';
const addresses = require('../lib/customerAddresses');

const KEY = 'pat@example.test';
const order = (id, street, zip, createdAt, method = 'delivery') => ({ _id: id, fulfillmentMethod: method, customer: { address: street }, deliveryZip: zip, createdAt });

test('delivery orders become addresses, one per place, and syncing again changes nothing', async () => {
  const orders = [
    order('o1', '12 Main Street', '59801', '2026-01-02T10:00:00Z'),
    order('o2', '12 main st.', '59801', '2026-02-02T10:00:00Z'),
    order('o3', '9 Oak Ave', '59802', '2026-03-02T10:00:00Z'),
    order('o4', '', '', '2026-03-03T10:00:00Z', 'pickup')
  ];
  const links = await addresses.syncFromOrders(KEY, orders);
  assert.equal(links.get('o1'), links.get('o2'));
  assert.notEqual(links.get('o1'), links.get('o3'));
  assert.equal(links.has('o4'), false);
  let list = await addresses.listFor(KEY);
  assert.equal(list.length, 2);
  assert.equal(list[0].street, '9 Oak Ave');
  assert.equal(list[0].current, true);
  const main = list.find((entry) => entry.zip === '59801');
  assert.equal(main.orderCount, 2);
  assert.equal(main.street, '12 main st.');
  await addresses.syncFromOrders(KEY, orders);
  list = await addresses.listFor(KEY);
  assert.equal(list.length, 2);
});

test('moving: mark the old one moved out, the new one current; orders keep theirs', async () => {
  let list = await addresses.listFor(KEY);
  const oak = list.find((entry) => entry.street === '9 Oak Ave');
  await addresses.moveOut(KEY, oak._id, { by: 'Sam' });
  await addresses.add(KEY, { street: '400 River Rd', unit: 'Apt 2', city: 'Missoula', state: 'mt', zip: '59803' }, { by: 'Sam', primary: true });
  list = await addresses.listFor(KEY);
  assert.equal(list[0].street, '400 River Rd');
  assert.equal(list[0].current, true);
  assert.equal(list[0].state, 'MT');
  assert.equal(addresses.line(list[0]), '400 River Rd, Apt 2, Missoula, MT 59803');
  assert.equal(list.at(-1).street, '9 Oak Ave');
  assert.equal(list.at(-1).movedOut, true);
  // Syncing the old orders again doesn't bring the moved-out address back.
  await addresses.syncFromOrders(KEY, [order('o3', '9 Oak Ave', '59802', '2026-03-02T10:00:00Z')]);
  assert.equal((await addresses.current(KEY)).street, '400 River Rd');
  // An address with orders can't be deleted, only moved out of.
  await assert.rejects(addresses.remove(KEY, oak._id), /Moved out/);
  // Making it current again brings it back.
  await addresses.makeCurrent(KEY, oak._id);
  assert.equal((await addresses.current(KEY)).street, '9 Oak Ave');
});

test('checks: street needed, ZIP must be 5 digits, no duplicates, only their own', async () => {
  await assert.rejects(addresses.add(KEY, { street: ' ' }), /street address/);
  await assert.rejects(addresses.add(KEY, { street: '1 A St', zip: '12' }), /5-digit ZIP/);
  await assert.rejects(addresses.add(KEY, { street: '400 River Road', zip: '59803' }), /already have that address/);
  const mine = (await addresses.listFor(KEY))[0];
  await assert.rejects(addresses.edit('someone@else.test', mine._id, { street: 'x' }), /no longer exists/);
  const extra = await addresses.add(KEY, { street: '5 Pine Ln', zip: '59801' });
  await addresses.remove(KEY, extra._id);
  assert.equal((await addresses.listFor(KEY)).some((entry) => entry.street === '5 Pine Ln'), false);
});

test('checkout: moved-out addresses are left out, and "street, unit" counts as the saved address', async () => {
  const key = 'lee@example.test';
  const saved = await addresses.add(key, { street: '7 Elm St', unit: 'Apt 3', city: 'Missoula', state: 'MT', zip: '59801' }, { primary: true });
  const old = await addresses.add(key, { street: '1 Old Rd', zip: '59802' });
  await addresses.moveOut(key, old._id);
  const links = await addresses.syncFromOrders(key, [order('a1', '7 Elm St, Apt 3', '59801', '2026-04-01T10:00:00Z'), order('a2', '7 Elm St', '59801', '2026-05-01T10:00:00Z')]);
  assert.equal(links.get('a1'), saved._id);
  assert.equal(links.get('a2'), saved._id);
  const picks = await addresses.forCheckout(key);
  assert.equal(picks.length, 1);
  assert.equal(picks[0].line, '7 Elm St, Apt 3, Missoula, MT 59801');
  assert.equal(picks[0].current, true);
  assert.equal((await addresses.listFor(key)).find((entry) => entry._id === saved._id).orderCount, 2);
});
