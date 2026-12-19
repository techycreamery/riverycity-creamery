// Ingredients measured by weight in a recipe and by volume when bought (or the
// other way round), through the ingredient's weight and volume conversion.
// Run: node --test scripts/catalog-conversion.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const catalog = require('../lib/catalog');

const near = (actual, expected, places = 4) => assert.ok(Math.abs(actual - expected) < 10 ** -places, `${actual} should be about ${expected}`);

const ingredientInput = (extra) => ({ type: 'ingredient', name: 'Honey', cost: '12', quantity: '1', unit: 'kg', ...extra });

test('a conversion is saved as written: 60 g = 56 ml, or 1/3 cup = 250 g', () => {
  const honey = catalog.cleanItem(ingredientInput({ conversion: { amount: '60', unit: 'g', equals: '56', equalsUnit: 'ml' } }), []);
  assert.deepEqual(honey.conversion, { amount: 60, amountText: '60', unit: 'g', equals: 56, equalsText: '56', equalsUnit: 'ml' });
  near(catalog.gramsPerMl({ ...honey, type: 'ingredient' }), 60 / 56);

  const paste = catalog.cleanItem(ingredientInput({ name: 'Paste', conversion: { amount: '1/3', unit: 'cup', equals: '250', equalsUnit: 'g' } }), []);
  assert.equal(paste.conversion.amountText, '1/3');
  near(paste.conversion.amount, 0.3333);
  near(catalog.gramsPerMl(paste), 250 / (236.588 / 3), 6);
});

test('blank means none; half-filled or two weights are refused', () => {
  assert.equal(catalog.cleanItem(ingredientInput({ conversion: { amount: '', unit: 'g', equals: '', equalsUnit: 'ml' } }), []).conversion, null);
  assert.equal(catalog.cleanItem(ingredientInput({}), []).conversion, null);
  assert.throws(() => catalog.cleanItem(ingredientInput({ conversion: { amount: '60', unit: 'g', equals: '', equalsUnit: 'ml' } }), []), /both amounts/);
  assert.throws(() => catalog.cleanItem(ingredientInput({ conversion: { amount: '60', unit: 'g', equals: '2', equalsUnit: 'oz' } }), []), /one weight and one volume/);
});

// Bought by the kilo; the recipe measures it in cups.
const honey = { _id: 'honey', type: 'ingredient', name: 'Honey', cost: 12, quantity: 1, unit: 'kg', conversion: { amount: 340, unit: 'g', equals: 1, equalsUnit: 'cup' } };
// Bought by the gallon; the recipe weighs it.
const cream = { _id: 'cream', type: 'ingredient', name: 'Cream', cost: 14, quantity: 1, unit: 'gallon', conversion: { amount: 60, unit: 'g', equals: 56, equalsUnit: 'ml' } };
const plain = { _id: 'plain', type: 'ingredient', name: 'Plain sugar', cost: 20, quantity: 25, unit: 'lb' };

test('recipes can use a converted ingredient by weight or volume, and it costs right', () => {
  const recipe = {
    _id: 'r', type: 'product', name: 'Honey cream', yieldQuantity: 1, yieldUnit: 'quart',
    components: [
      { itemId: 'honey', quantity: 0.5, unit: 'cup' }, // 170 g of a $12/kg = $2.04
      { itemId: 'cream', quantity: 600, unit: 'g' } // 560 ml of $14 per 3785.41 ml = $2.0711
    ]
  };
  const described = Object.fromEntries(catalog.describe([honey, cream, plain, recipe]).map((item) => [item._id, item]));
  assert.equal(described.r.costError, '');
  near(described.r.lines[0].cost, 2.04, 3);
  near(described.r.lines[1].cost, (560 * 14) / 3785.41, 3);
  assert.deepEqual(described.honey.lineDimensions, ['weight', 'volume']);
  assert.deepEqual(described.plain.lineDimensions, ['weight']);
});

test('saving a recipe checks the unit against the conversion', () => {
  const items = [honey, plain];
  const ok = catalog.cleanItem({ type: 'product', name: 'A', yieldQuantity: 1, yieldUnit: 'cup', components: [{ itemId: 'honey', quantity: 2, unit: 'tbsp' }] }, items);
  assert.equal(ok.components[0].unit, 'tbsp');
  assert.throws(
    () => catalog.cleanItem({ type: 'product', name: 'B', yieldQuantity: 1, yieldUnit: 'cup', components: [{ itemId: 'plain', quantity: 1, unit: 'cup' }] }, items),
    /measured by weight.*add a weight and volume conversion/
  );
});

test('taking the conversion away shows which recipes no longer cost', () => {
  const recipe = { _id: 'r', type: 'product', name: 'Honey thing', yieldQuantity: 1, yieldUnit: 'cup', components: [{ itemId: 'honey', quantity: 1, unit: 'cup' }] };
  const described = catalog.describe([{ ...honey, conversion: null }, recipe]).find((item) => item._id === 'r');
  assert.match(described.costError, /unit doesn't match \(add a weight and volume conversion/);
});
