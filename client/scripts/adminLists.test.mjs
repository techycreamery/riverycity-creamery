import assert from 'node:assert/strict';
import { test } from 'node:test';
import { visibleOrders, visibleCustomers } from '../src/components/admin/listOptions.js';

const orders = [
  { reference: 'C3', customer: { firstName: 'Carlos' }, status: 'Completed', createdAt: '2026-12-15T07:00:00Z', total: 13, amountDue: 0 },
  { reference: 'A1', customer: { firstName: 'Alex' }, status: 'Pending', createdAt: '2026-12-14T06:59:00Z', total: 100, amountDue: 75 },
  { reference: 'D4', customer: { firstName: 'Drew' }, status: 'Cancelled', createdAt: '2026-12-15T06:59:00Z', total: 200, amountDue: 200 },
  { reference: 'B2', customer: { firstName: 'Bea' }, status: 'Ready', createdAt: '2026-12-14T07:00:00Z', total: 8, amountDue: 0,
    source: 'phone', fulfillmentMethod: 'delivery', items: [{ quantity: 1, flavor: 'Honeycomb', size: 'Pint' }] }
];
const refs = (options) => visibleOrders(orders, options).map(order => order.reference);

test('open is the default and sorting does not reorder the source', () => {
  assert.deepEqual(refs(), ['B2', 'A1']);
  assert.deepEqual(refs({ sort: 'oldest' }), ['A1', 'B2']);
  assert.deepEqual(refs({ status: 'all', sort: 'name' }), ['A1', 'B2', 'C3', 'D4']);
  assert.deepEqual(refs({ status: 'all', sort: 'highest' }), ['D4', 'A1', 'C3', 'B2']);
  assert.deepEqual(orders.map(o => o.reference), ['C3', 'A1', 'D4', 'B2']);
});

test('status, fulfillment, balance, source and search narrow the same list', () => {
  assert.deepEqual(refs({ status: 'Ready', method: 'delivery', source: 'phone', payment: 'paid', search: ' HONEYCOMB ' }), ['B2']);
  assert.deepEqual(refs({ search: '#a1', method: 'pickup', source: 'web' }), ['A1']);
  assert.deepEqual(refs({ status: 'all', payment: 'due' }), ['A1']);
  assert.deepEqual(refs({ status: 'all', payment: 'paid' }), ['C3', 'B2']);
  assert.equal(refs({ status: 'all', sort: 'due' })[0], 'A1');
  assert.deepEqual(refs({ status: 'Cancelled', payment: 'due' }), []);
  assert.deepEqual(refs({ source: 'phone', method: 'pickup' }), []);
});

test('both date limits include the whole local shop day', () => {
  assert.deepEqual(refs({ status: 'all', from: '2026-12-14', through: '2026-12-14' }), ['D4', 'B2']);
  assert.deepEqual(refs({ through: '2026-12-13' }), ['A1']);
  assert.deepEqual(refs({ status: 'all', from: '2026-12-15' }), ['C3']);
});

const customers = [
  { email: 'zoe@example.invalid', firstName: 'Zoe', hasAccount: true, active: true, subscribed: true, orderCount: 3, totalSpend: 100, lastOrderAt: '2026-12-12' },
  { email: 'alex@example.invalid', firstName: 'Alex', hasAccount: true, active: false, subscribed: false, orderCount: 0, totalSpend: 0, createdAt: '2026-12-14' },
  { email: 'bea@example.invalid', phone: '406-555-0100', hasAccount: false, active: true, subscribed: true, orderCount: 1, totalSpend: 9, lastOrderAt: '2026-12-13' }
];
const names = (options) => visibleCustomers(customers, options).map(c => c.email.split('@')[0]);

test('customer sorting distinguishes latest orders, activity, spend, and order count', () => {
  assert.deepEqual(names(), ['alex', 'bea', 'zoe']);
  assert.deepEqual(names({ sort: 'latest' }), ['bea', 'zoe', 'alex']);
  assert.deepEqual(names({ sort: 'nameDesc' }), ['zoe', 'bea', 'alex']);
  assert.deepEqual(names({ sort: 'highest' }), ['zoe', 'bea', 'alex']);
  assert.deepEqual(names({ sort: 'fewest' }), ['alex', 'bea', 'zoe']);
  assert.equal(customers[0].firstName, 'Zoe');
});

test('customer filters distinguish guests, deactivated accounts and repeat buyers', () => {
  assert.deepEqual(names({ account: 'active', mailing: 'on', history: 'repeat', search: ' ZOE ' }), ['zoe']);
  assert.deepEqual(names({ account: 'guest', history: 'once', search: '555' }), ['bea']);
  assert.deepEqual(names({ account: 'deactivated', history: 'none', mailing: 'off' }), ['alex']);
  assert.deepEqual(names({ account: 'guest', history: 'repeat' }), []);
});
