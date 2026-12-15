// Products and ingredients: unit conversion, recipe costs, sub-products, loops.
// Run: node --test scripts/catalog.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const catalog = require('../lib/catalog');

const cream = { _id: 'cream', type: 'ingredient', name: 'Heavy cream', cost: 14, quantity: 1, unit: 'gallon' };
const sugar = { _id: 'sugar', type: 'ingredient', name: 'Sugar', cost: 20, quantity: 25, unit: 'lb' };
const vanilla = { _id: 'vanilla', type: 'ingredient', name: 'Vanilla extract', cost: 30, quantity: 16, unit: 'fl oz' };
const pintCup = { _id: 'cup', type: 'ingredient', name: 'Pint container', cost: 45, quantity: 2, unit: 'dozen' };
const base = {
  _id: 'base', type: 'product', name: 'Vanilla base', yieldQuantity: 2, yieldUnit: 'gallon',
  components: [
    { itemId: 'cream', quantity: 2, unit: 'gallon' }, // $28.00
    { itemId: 'sugar', quantity: 2, unit: 'lb' }, // $1.60
    { itemId: 'vanilla', quantity: 2, unit: 'tbsp' } // 2 tbsp = 1 fl oz = $1.875
  ]
};
const pint = {
  _id: 'pint', type: 'product', name: 'Vanilla pint', yieldQuantity: 1, yieldUnit: 'each', price: 7.95, priceUnit: 'each',
  components: [
    { itemId: 'base', quantity: 1, unit: 'pint' }, // base costs 31.475 / 2 gal => per pint 31.475/16
    { itemId: 'cup', quantity: 1, unit: 'each' } // 45 / 24 = 1.875
  ]
};

test('ingredient cost per unit, in any unit of the same kind', () => {
  const results = catalog.computeCosts([cream, sugar, vanilla, pintCup]);
  assert.equal(catalog.costIn(results.get('cream'), 'gallon'), 14);
  assert.equal(catalog.costIn(results.get('cream'), 'quart'), 3.5);
  assert.equal(catalog.costIn(results.get('cream'), 'cup'), 0.875);
  assert.equal(catalog.costIn(results.get('sugar'), 'lb'), 0.8);
  assert.equal(catalog.costIn(results.get('sugar'), 'oz'), 0.05);
  assert.equal(catalog.costIn(results.get('cup'), 'each'), 1.875);
  assert.equal(catalog.costIn(results.get('cream'), 'lb'), null, 'volume and weight do not mix');
});

test('products cost their recipe, and sub-products roll up', () => {
  const items = [cream, sugar, vanilla, pintCup, base, pint];
  const described = Object.fromEntries(catalog.describe(items).map((item) => [item._id, item]));
  assert.equal(described.base.batchCost, 31.475);
  assert.equal(described.base.unitCost, 15.7375); // per gallon
  assert.equal(described.pint.unitCost, Math.round((31.475 / 16 + 1.875) * 10000) / 10000);
  assert.equal(described.pint.margin, Math.round(((7.95 - described.pint.unitCost) / 7.95) * 10000) / 10000);
  assert.deepEqual(described.cream.usedIn.map((item) => item.name), ['Vanilla base']);
  assert.deepEqual(described.base.usedIn.map((item) => item.name), ['Vanilla pint']);
});

test('cleaning form input', () => {
  const items = [cream, base];
  assert.throws(() => catalog.cleanItem({ type: 'ingredient', name: '', cost: 1, quantity: 1, unit: 'g' }, items), /name/);
  assert.throws(() => catalog.cleanItem({ type: 'ingredient', name: 'heavy CREAM', cost: 1, quantity: 1, unit: 'g' }, items), /already/);
  assert.throws(() => catalog.cleanItem({ type: 'ingredient', name: 'Salt', cost: 1, quantity: 0, unit: 'g' }, items), /more than 0/);
  assert.throws(() => catalog.cleanItem({ type: 'ingredient', name: 'Salt', cost: 1, quantity: 1, unit: 'bushel' }, items), /unit/);
  assert.throws(
    () => catalog.cleanItem({ type: 'product', name: 'Cake', yieldQuantity: 1, yieldUnit: 'each', components: [{ itemId: 'cream', quantity: 1, unit: 'lb' }] }, items),
    /volume/
  );
  const salt = catalog.cleanItem({ type: 'ingredient', name: ' Salt ', cost: '2.5', quantity: '3', unit: 'lb' }, items);
  assert.deepEqual([salt.name, salt.cost, salt.quantity, salt.unit], ['Salt', 2.5, 3, 'lb']);
});

test('a product cannot end up made from itself', () => {
  const items = [cream, base, pint];
  const loopingBase = { ...base, components: [...base.components.slice(0, 1), { itemId: 'pint', quantity: 1, unit: 'each' }] };
  assert.equal(catalog.createsLoop(items, 'base', loopingBase), true);
  assert.equal(catalog.createsLoop(items, 'base', base), false);
  const described = catalog.describe([cream, { ...loopingBase }, pint]);
  assert.match(described.find((item) => item._id === 'base').costError, /Loop/);
});

test('equipment: how-to steps, and recipes list it as required or optional', () => {
  const machine = catalog.cleanItem({ type: 'equipment', name: 'Batch freezer', location: 'Kitchen', model: 'Emery Thompson 6', steps: [{ text: 'Chill the barrel' }, { text: '' }], onHand: 4 });
  assert.equal(machine.type, 'equipment');
  assert.equal(machine.location, 'Kitchen');
  assert.equal(machine.steps.length, 1);
  assert.equal(machine.onHand, null);
  assert.equal(machine.cost, undefined);

  const freezer = { ...machine, _id: 'freezer' };
  const scoop = { _id: 'scoop', type: 'equipment', name: 'Scoop' };
  const items = [cream, freezer, scoop];
  const recipe = catalog.cleanItem({
    type: 'product', name: 'Sweet cream', yieldQuantity: 1, yieldUnit: 'gallon',
    components: [{ itemId: 'cream', quantity: 1, unit: 'gallon' }],
    equipment: [{ itemId: 'freezer', note: 'Run 10 minutes' }, { itemId: 'scoop', required: false }]
  }, items);
  assert.deepEqual(recipe.equipment, [
    { itemId: 'freezer', required: true, note: 'Run 10 minutes' },
    { itemId: 'scoop', required: false, note: '' }
  ]);
  assert.throws(() => catalog.cleanItem({ type: 'product', name: 'X', yieldQuantity: 1, yieldUnit: 'each', equipment: [{ itemId: 'freezer' }, { itemId: 'freezer' }] }, items), /listed twice/);
  assert.throws(() => catalog.cleanItem({ type: 'product', name: 'X', yieldQuantity: 1, yieldUnit: 'each', equipment: [{ itemId: 'cream' }] }, items), /no longer exists/);
  assert.throws(() => catalog.cleanItem({ type: 'product', name: 'X', yieldQuantity: 1, yieldUnit: 'each', components: [{ itemId: 'freezer', quantity: 1, unit: 'each' }] }, items), /is equipment/);

  const described = catalog.describe([...items, { ...recipe, _id: 'sc' }]);
  const tool = described.find((item) => item._id === 'freezer');
  assert.equal(tool.costError, '');
  assert.deepEqual(tool.usedIn, [{ _id: 'sc', name: 'Sweet cream', required: true }]);
  assert.equal(described.find((item) => item._id === 'sc').batchCost, 14);
});

test('versions: one published version drives costing; testing and archived ones are kept', () => {
  const items = [cream];
  const v = (label, stage, quantity) => ({ label, stage, yieldQuantity: 1, yieldUnit: 'gallon', components: [{ itemId: 'cream', quantity, unit: 'gallon' }] });
  const clean = catalog.cleanItem({ type: 'product', name: 'Chocolate', versions: [v('B', 'archived', 3), v('D', 'published', 1), v('E', 'testing', 2)] }, items);
  assert.deepEqual(clean.versions.map((x) => [x.label, x.stage]), [['B', 'archived'], ['D', 'published'], ['E', 'testing']]);
  assert.equal(clean.components[0].quantity, 1);
  assert.equal(clean.publishedVersionId, clean.versions[1].id);
  assert.throws(() => catalog.cleanItem({ type: 'product', name: 'X', versions: [v('A', 'published', 1), v('B', 'published', 1)] }, items), /Only one version/);
  assert.throws(() => catalog.cleanItem({ type: 'product', name: 'X', versions: [v('A', 'testing', 1), v('a', 'testing', 1)] }, items), /Two versions/);
  const testOnly = catalog.cleanItem({ type: 'product', name: 'Cherry', versions: [v('A', 'archived', 3), v('B', 'testing', 2)] }, items);
  assert.equal(testOnly.stage, 'testing');
  assert.equal(testOnly.components[0].quantity, 2);
  // Something used only by an old version still counts as used.
  const described = catalog.describe([cream, { ...clean, _id: 'choc' }]);
  assert.deepEqual(described.find((x) => x._id === 'cream').usedIn.map((x) => x.name), ['Chocolate']);
});

test('amounts can be fractions', () => {
  const clean = catalog.cleanItem({ type: 'product', name: 'F', yieldQuantity: '1 1/2', yieldUnit: 'gallon', components: [{ itemId: 'cream', quantity: '1/8', unit: 'gallon' }] }, [cream]);
  assert.equal(clean.yieldQuantity, 1.5);
  assert.equal(clean.components[0].quantity, 0.125);
  assert.throws(() => catalog.cleanItem({ type: 'product', name: 'F', yieldQuantity: 1, yieldUnit: 'gallon', components: [{ itemId: 'cream', quantity: '1/0', unit: 'gallon' }] }, [cream]), /Enter how much/);
});

test('ingredients keep their brand', () => {
  const clean = catalog.cleanItem({ type: 'ingredient', name: 'Bubble gum flavor', brand: '  LorAnn Oils ', cost: '', quantity: 1, unit: 'tsp' }, []);
  assert.equal(clean.brand, 'LorAnn Oils');
});

test('products for sale use recipes, ingredients and a bought-in cost', () => {
  const base = { _id: 'base', type: 'ingredient', name: 'Cream', cost: 16, quantity: 1, unit: 'gallon' };
  const cup = { _id: 'cup', type: 'ingredient', name: 'Pint cup', cost: 0.5, quantity: 1, unit: 'each' };
  const choc = { _id: 'choc', type: 'product', name: 'Chocolate', yieldQuantity: 1, yieldUnit: 'gallon', components: [{ itemId: 'base', quantity: 1, unit: 'gallon' }] };
  const items = [base, cup, choc];
  const pint = { _id: 'pint', ...catalog.cleanItem({ type: 'sellable', kind: 'ice-cream', name: 'Chocolate Pint', price: 7.95, components: [{ itemId: 'choc', quantity: 1, unit: 'pint' }, { itemId: 'cup', quantity: 1, unit: 'each' }] }, items) };
  assert.equal(pint.kind, 'ice-cream');
  assert.equal(pint.yieldUnit, 'each');
  const tee = { _id: 'tee', ...catalog.cleanItem({ type: 'sellable', kind: 'merchandise', name: 'T-shirt', price: 25, cost: '9.5', sku: ' SB-TEE ' }, items) };
  assert.equal(tee.sku, 'SB-TEE');
  const blankSoda = { _id: 'soda', ...catalog.cleanItem({ type: 'sellable', kind: 'drink', name: 'Soda' }, items) };
  const described = catalog.describe([...items, pint, tee, blankSoda]);
  const byId = Object.fromEntries(described.map((item) => [item._id, item]));
  assert.equal(byId.pint.unitCost, 2.5); // $16 a gallon = $2 a pint, plus a $0.50 cup
  assert.equal(byId.pint.margin, Math.round(((7.95 - 2.5) / 7.95) * 10000) / 10000);
  assert.equal(byId.tee.unitCost, 9.5);
  assert.equal(byId.soda.costError, 'No cost yet');
  assert.deepEqual(byId.choc.usedIn.map((x) => x.name), ['Chocolate Pint']);
  // Recipes can't use products for sale, and products for sale can't use each other.
  assert.throws(() => catalog.cleanItem({ type: 'product', name: 'X', yieldQuantity: 1, yieldUnit: 'each', components: [{ itemId: 'tee', quantity: 1, unit: 'each' }] }, [...items, tee]), /product for sale/);
  assert.throws(() => catalog.cleanItem({ type: 'sellable', name: 'Y', components: [{ itemId: 'tee', quantity: 1, unit: 'each' }] }, [...items, tee]), /Choose a recipe or an ingredient/);
});
