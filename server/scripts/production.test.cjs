const test = require('node:test');
const assert = require('node:assert/strict');
const { dueAt, buildPlan } = require('../lib/production');

test('due dates come from pickup times and delivery windows', () => {
  assert.equal(dueAt({ fulfillmentMethod: 'pickup', pickupTime: '2026-12-19T12:00' }), '2026-12-19T12:00');
  const today = new Date(2026, 11, 16);
  assert.equal(dueAt({ fulfillmentMethod: 'delivery', deliveryWindow: 'Mon, Dec 21 • 12:00 PM - 2:00 PM' }, today), '2026-12-21T12:00');
  assert.equal(dueAt({ fulfillmentMethod: 'delivery', deliveryWindow: 'Sat, Jan 2 • 6:00 PM - 8:00 PM' }, today), '2027-01-02T18:00');
  assert.equal(dueAt({ fulfillmentMethod: 'pickup', pickupTime: '' }), '');
});

test('the plan totals open orders, subtracts on hand from the earliest orders, and works out batches', () => {
  const orders = [
    { _id: 'a1', status: 'Paid', fulfillmentMethod: 'pickup', pickupTime: '2026-12-20T12:00', items: [{ flavor: 'Chocolate', size: 'Pint', quantity: 2 }, { flavor: 'Chocolate', size: 'Quart', quantity: 1 }] },
    { _id: 'b2', status: 'Awaiting Payment', fulfillmentMethod: 'pickup', pickupTime: '2026-12-18T12:00', items: [{ flavor: 'Chocolate', size: 'Pint', quantity: 3 }] },
    { _id: 'c3', status: 'Ready', fulfillmentMethod: 'pickup', pickupTime: '2026-12-17T12:00', items: [{ flavor: 'Chocolate', size: 'Pint', quantity: 9 }] },
    { _id: 'd4', status: 'Cancelled', items: [{ flavor: 'Chocolate', size: 'Pint', quantity: 9 }] },
    { _id: 'e5', status: 'Paid', fulfillmentMethod: 'pickup', pickupTime: '2026-12-21T10:00', items: [{ productId: 'cake', name: 'Ice Cream Cake', size: '8 inch', quantity: 1 }] }
  ];
  const recipes = [{ _id: 'r1', type: 'product', name: 'Chocolate', yieldQuantity: 1, yieldUnit: 'half gallon' }];
  const plan = buildPlan(orders, { 'Chocolate|Pint': { onHand: 4 } }, recipes);
  const pints = plan.rows.find((row) => row.key === 'Chocolate|Pint');
  assert.equal(pints.needed, 5); // Ready and Cancelled orders are already made or not needed
  assert.equal(pints.onHand, 4);
  assert.equal(pints.toMake, 1);
  assert.equal(pints.dueBy, '2026-12-18T12:00');
  // 4 on hand cover the Dec 18 order (3) and 1 of the Dec 20 order: the rest is needed Dec 20.
  assert.equal(pints.makeBy, '2026-12-20T12:00');
  const quart = plan.rows.find((row) => row.key === 'Chocolate|Quart');
  assert.equal(quart.toMake, 1);
  const cake = plan.rows.find((row) => row.label.startsWith('Ice Cream Cake'));
  assert.equal(cake.toMake, 1);
  // 1 pint + 1 quart = 3 pints = 0.75 half gallon = 0.75 of a half-gallon batch.
  const chocolate = plan.batches.find((entry) => entry.flavor === 'Chocolate');
  assert.equal(chocolate.halfGallons, 0.75);
  assert.equal(chocolate.batches, 0.75);
  assert.equal(chocolate.makeBy, '2026-12-20T12:00');
});

test('paid only by default; unpaid can be included, and orders can be added or left out by hand', () => {
  const orders = [
    { _id: 'p1', status: 'Paid', paymentStatus: 'paid', total: 7.95, pickupTime: '2026-12-20T12:00', fulfillmentMethod: 'pickup', items: [{ flavor: 'Vanilla', size: 'Pint', quantity: 1 }] },
    { _id: 'u1', status: 'Awaiting Payment', total: 7.95, amountPaid: 0, pickupTime: '2026-12-19T12:00', fulfillmentMethod: 'pickup', items: [{ flavor: 'Vanilla', size: 'Pint', quantity: 2 }] }
  ];
  const need = (plan) => plan.rows.find((row) => row.key === 'Vanilla|Pint')?.needed || 0;
  const paidOnly = buildPlan(orders, {}, [], { includeUnpaid: false, picks: {} });
  assert.equal(need(paidOnly), 1);
  assert.deepEqual(paidOnly.orders.map((o) => [o.orderId, o.paid, o.included]), [['u1', false, false], ['p1', true, true]]);
  assert.equal(need(buildPlan(orders, {}, [], { includeUnpaid: true, picks: {} })), 3);
  const picked = buildPlan(orders, {}, [], { includeUnpaid: false, picks: { u1: true, p1: false } });
  assert.equal(need(picked), 2);
  assert.equal(picked.orders.find((o) => o.orderId === 'u1').byHand, true);
});
