const test = require('node:test');
const assert = require('node:assert');
const flavorLinks = require('../lib/flavorLinks');
const catalog = require('../lib/catalog');
const production = require('../lib/production');

const recipes = [
  { _id: 'v', type: 'product', name: 'Vanilla Sweet Cream', siteFlavors: ['Sweet Cream Vanilla'], yieldQuantity: 1, yieldUnit: 'half gallon' },
  { _id: 'c', type: 'product', name: 'Chocolate', yieldQuantity: 1, yieldUnit: 'half gallon' }
];

test('website flavor names resolve to the linked recipe', () => {
  const resolve = flavorLinks.resolver(recipes);
  assert.equal(resolve('Sweet Cream Vanilla'), 'Vanilla Sweet Cream');
  assert.equal(resolve('sweet cream  vanilla'), 'Vanilla Sweet Cream');
  assert.equal(resolve('Vanilla Sweet Cream'), 'Vanilla Sweet Cream');
  assert.equal(resolve('Chocolate'), 'Chocolate');
  assert.equal(resolve('Mystery'), 'Mystery');
});

test('old and new names land on one production line with the recipe', () => {
  const orders = [
    { _id: 'o1', status: 'Paid', paymentStatus: 'paid', total: 8, pickupTime: '2026-12-20T12:00', items: [{ flavor: 'Sweet Cream Vanilla', size: 'Pint', quantity: 1 }] },
    { _id: 'o2', status: 'Paid', paymentStatus: 'paid', total: 8, pickupTime: '2026-12-21T12:00', items: [{ flavor: 'Vanilla Sweet Cream', size: 'Pint', quantity: 2 }] }
  ];
  const plan = production.buildPlan(flavorLinks.linkOrders(orders, recipes), {}, recipes);
  assert.equal(plan.rows.length, 1);
  assert.equal(plan.rows[0].needed, 3);
  assert.equal(plan.batches[0].recipeId, 'v');
});

test('a website name can only be linked to one recipe', () => {
  assert.throws(() => catalog.cleanItem({ type: 'product', name: 'Vanilla 2', siteFlavors: ['Sweet Cream Vanilla'], yieldQuantity: 1, yieldUnit: 'half gallon' }, recipes, ''), /already linked to Vanilla Sweet Cream/);
  assert.throws(() => catalog.cleanItem({ type: 'product', name: 'Choc 2', siteFlavors: 'chocolate', yieldQuantity: 1, yieldUnit: 'half gallon' }, recipes, ''), /already linked to Chocolate/);
  const ok = catalog.cleanItem({ type: 'product', name: 'Vanilla Sweet Cream', siteFlavors: 'Sweet Cream Vanilla, Sweet cream vanilla, Vanilla', yieldQuantity: 1, yieldUnit: 'half gallon' }, recipes, 'v');
  assert.deepEqual(ok.siteFlavors, ['Sweet Cream Vanilla', 'Vanilla']);
});
