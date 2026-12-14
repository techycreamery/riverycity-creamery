// Name capitalization. Run: node --test scripts/names.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { formatName, formatFullName } = require('../lib/names');
const { normalizeCustomer } = require('../lib/orderPayload');

test('first and last names get capitals, and Mc names get a third capital', () => {
  assert.equal(formatName('heather'), 'Heather');
  assert.equal(formatName('  pat  '), 'Pat');
  assert.equal(formatName('JOHNSON', { lastName: true }), 'Johnson');
  assert.equal(formatName('mckee', { lastName: true }), 'McKee');
  assert.equal(formatName('MCGEE', { lastName: true }), 'McGee');
  assert.equal(formatName('Mcintosh', { lastName: true }), 'McIntosh');
  assert.equal(formatName('mc', { lastName: true }), 'Mc');
  assert.equal(formatName("o'brien", { lastName: true }), "O'Brien");
  assert.equal(formatName('smith-mcgee', { lastName: true }), 'Smith-McGee');
  assert.equal(formatName('mary ann'), 'Mary Ann');
  // Deliberate mixed case is kept.
  assert.equal(formatName('DeShawn'), 'DeShawn');
  assert.equal(formatName('McDonald', { lastName: true }), 'McDonald');
  // Mc only applies to last names.
  assert.equal(formatName('mckenzie'), 'Mckenzie');
  assert.equal(formatFullName('heather mckee'), 'Heather McKee');
  assert.equal(formatFullName('PHIL'), 'Phil');
  assert.equal(formatName(''), '');
});

test('orders save tidy names', () => {
  const customer = normalizeCustomer({ firstName: 'brian', lastName: 'mcgee', email: 'b@example.invalid', phone: '1' });
  assert.equal(customer.firstName, 'Brian');
  assert.equal(customer.lastName, 'McGee');
  assert.equal(customer.fullName, 'Brian McGee');
});
