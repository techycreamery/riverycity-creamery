// Allergens: ingredients list them; recipes and products show what they contain.
// Run: node --test scripts/allergens.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const catalog = require('../lib/catalog');

test('ingredients save the allergens they contain, in the standard order', () => {
  const saved = catalog.cleanItem({ type: 'ingredient', name: 'Cookie bits', cost: '5', quantity: '1', unit: 'lb', allergens: ['Wheat', 'Milk', 'Soy'], allergenNote: '  Made on shared  equipment with peanuts. ' }, []);
  assert.deepEqual(saved.allergens, ['Milk', 'Wheat', 'Soy']);
  assert.equal(saved.allergenNote, 'Made on shared equipment with peanuts.');
  assert.deepEqual(catalog.cleanItem({ type: 'ingredient', name: 'Salt', cost: '1', quantity: '1', unit: 'lb' }, []).allergens, []);
  assert.throws(() => catalog.cleanItem({ type: 'ingredient', name: 'X', cost: '1', quantity: '1', unit: 'lb', allergens: ['Celery'] }, []), /isn't one of the allergens/);
});

test('recipes and products inherit allergens and notes through sub-recipes', () => {
  const items = [
    { _id: 'cream', type: 'ingredient', name: 'Cream', unit: 'gallon', quantity: 1, cost: 10, allergens: ['Milk'] },
    { _id: 'cookie', type: 'ingredient', name: 'Cookie bits', unit: 'lb', quantity: 1, cost: 5, allergens: ['Milk', 'Wheat'], allergenNote: 'May contain peanuts.' },
    { _id: 'sugar', type: 'ingredient', name: 'Sugar', unit: 'lb', quantity: 1, cost: 1, allergens: [] },
    { _id: 'base', type: 'product', name: 'Base', yieldQuantity: 1, yieldUnit: 'gallon', components: [{ itemId: 'cream', quantity: 1, unit: 'gallon' }, { itemId: 'sugar', quantity: 1, unit: 'lb' }] },
    { _id: 'cc', type: 'product', name: 'Cookies and Cream', yieldQuantity: 1, yieldUnit: 'gallon', components: [{ itemId: 'base', quantity: 1, unit: 'gallon' }, { itemId: 'cookie', quantity: 1, unit: 'lb' }] },
    { _id: 'sell', type: 'sellable', kind: 'ice-cream', name: 'Cookies and Cream', recipeId: 'cc', components: [], sizes: [] },
    { _id: 'mixer', type: 'equipment', name: 'Mixer' }
  ];
  const byId = Object.fromEntries(catalog.describe(items).map((item) => [item._id, item]));
  assert.deepEqual(byId.base.containsAllergens, [{ name: 'Milk', from: ['Cream'] }]);
  assert.deepEqual(byId.cc.containsAllergens, [{ name: 'Milk', from: ['Cookie bits', 'Cream'] }, { name: 'Wheat', from: ['Cookie bits'] }]);
  assert.deepEqual(byId.cc.allergenNotes, [{ from: 'Cookie bits', note: 'May contain peanuts.' }]);
  assert.deepEqual(byId.sell.containsAllergens, byId.cc.containsAllergens, 'a product gets its recipe\'s');
  assert.deepEqual(byId.sugar.containsAllergens, []);
  assert.equal(byId.mixer.containsAllergens, undefined);
});
