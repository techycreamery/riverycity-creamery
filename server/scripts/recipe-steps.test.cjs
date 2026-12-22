// Recipe cards: unit switching, sub-recipe conversions, divided ingredients,
// what each step uses and what's left as steps are checked off.
// Run: node --test scripts/recipe-steps.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const catalog = require('../lib/catalog');
const load = () => import(pathToFileURL(path.join(__dirname, '../../client/src/lib/recipeSteps.js')));
const near = (a, b, slack = 0.01) => assert.ok(Math.abs(a - b) <= slack, `${a} is not ${b}`);

const names = { b: 'Unsalted butter', s: 'Dark brown sugar', m: '2% milk', v: 'Vanilla extract', t: 'Salt' };
const itemOf = (line) => ({ name: names[line.id], ...(line.id === 'b' ? { gramsPerMl: 0.96 } : {}) });
const lines = [
  { id: 'b', quantity: '75.7', unit: 'g' }, { id: 's', quantity: 240, unit: 'g' }, { id: 'm', quantity: 375, unit: 'g' },
  { id: 'v', quantity: '4 1/2', unit: 'tsp' }, { id: 't', quantity: '1/8', unit: 'tsp' }
];
const ids = (uses) => uses.map((list) => list.map((use) => use.lineId).join(''));

test('units match the server', async () => {
  const { UNITS } = await load();
  assert.deepEqual(Object.fromEntries(catalog.UNITS.map((unit) => [unit.id, [unit.dimension, unit.toBase]])), UNITS);
});

test('grams to tablespoons needs a factor', async () => {
  const { convert } = await load();
  assert.equal(convert(100, 'g', 'tbsp', {}), null);
  near(convert(100, 'g', 'tbsp', { gramsPerMl: 0.96 }), 7.04);
  near(convert(1, 'cup', 'tbsp', {}), 16);
  assert.equal(convert(1, 'each', 'g', { gramsPerMl: 1 }), null);
});

test('a recipe can have a factor, so others use it by weight or volume', () => {
  const sauce = { _id: 'sauce', ...catalog.cleanItem({ type: 'product', name: 'Fudge', yieldQuantity: 1000, yieldUnit: 'g', components: [], conversion: { amount: '20', unit: 'g', equals: '1', equalsUnit: 'tbsp' } }) };
  assert.deepEqual(catalog.lineDimensions(sauce), ['weight', 'volume']);
  const sundae = catalog.cleanItem({ type: 'product', name: 'Sundae', yieldQuantity: 1, yieldUnit: 'each', components: [{ itemId: 'sauce', quantity: '2', unit: 'tbsp' }] }, [sauce]);
  near(catalog.inUsedBase(sundae.components[0].quantity, catalog.UNIT_BY_ID.tbsp, sauce), 40);
});

test('steps save what they use; lines get ids; bad ones are caught', () => {
  const butter = { _id: 'butter', type: 'ingredient', name: 'Butter', unit: 'lb', quantity: 1, cost: null };
  const make = (steps, extra = {}) => catalog.cleanItem({ type: 'product', name: 'Bars', yieldQuantity: 1, yieldUnit: 'each', components: [{ itemId: 'butter', quantity: 100, unit: 'g', divided: true, ...extra }], steps }, [butter]);
  const saved = make([{ text: '' }, { text: 'Melt', uses: [{ lineId: 'l1', quantity: '60', unit: 'g' }, { lineId: 'gone', quantity: 1, unit: 'g' }] }, { text: 'Rest', uses: [{ lineId: 'l1', quantity: '' }] }]);
  assert.equal(saved.components[0].id, 'l1');
  assert.equal(saved.components[0].divided, true);
  assert.deepEqual(saved.steps.map((step) => step.uses), [[{ lineId: 'l1', quantity: 60, unit: 'g' }], [{ lineId: 'l1', quantity: null, unit: '' }]]);
  assert.throws(() => make([{ text: 'Melt', uses: [{ lineId: 'l1', quantity: '1', unit: 'cup' }] }]), /Step 1: choose a unit Butter/);
});

test('uses are read from the words of the steps', async () => {
  const { stepUses } = await load();
  const steps = ['Add 1/3 cup butter to the pot and brown it.', 'Add the sugar.', 'Cook until golden brown.', 'Take off the heat and add the rest, milk last.'].map((text) => ({ text }));
  assert.deepEqual(ids(stepUses(lines, steps, itemOf)), ['b', 's', '', 'mvt']);
  assert.deepEqual(ids(stepUses(lines, [{ text: 'Combine all ingredients except the butter.' }, { text: 'Stir in butter.' }], itemOf)), ['smvt', 'b']);
});

test('divided: left goes down as steps are checked', async () => {
  const { stepUses, lineProgress, overused } = await load();
  const steps = [{ text: 'One', uses: [{ lineId: 's', quantity: 100, unit: 'g' }] }, { text: 'Two' }, { text: 'Three', uses: [{ lineId: 's', quantity: null }] }];
  const uses = stepUses(lines, steps, itemOf);
  assert.equal(uses[2][0].quantity, 140);
  assert.deepEqual(lineProgress(lines, uses, new Set()).s, { state: 'todo', left: 240, steps: [0, 2] });
  assert.deepEqual(lineProgress(lines, uses, new Set([0])).s, { state: 'some', left: 140, steps: [0, 2] });
  assert.equal(lineProgress(lines, uses, new Set([0, 2])).s.state, 'done');
  assert.deepEqual(overused(lines, uses), []);
  assert.equal(overused(lines, stepUses(lines, [{ uses: [{ lineId: 's', quantity: 1, unit: 'kg' }] }], itemOf))[0].id, 's');
});

test('divided with amounts only in the words, or not at all', async () => {
  const { stepUses, lineProgress } = await load();
  const words = stepUses(lines, [{ text: 'Mix in 40 g of the sugar.' }, { text: 'Add the remaining sugar.' }], itemOf);
  assert.deepEqual(words.map((list) => list[0].quantity), [40, 200]);
  const divided = lines.map((line) => (line.id === 's' ? { ...line, divided: true } : line));
  const vague = stepUses(divided, [{ text: 'Add some sugar.' }, { text: 'Add the remaining sugar.' }], itemOf);
  assert.equal(lineProgress(divided, vague, new Set([0])).s.left, null);
  assert.equal(lineProgress(divided, vague, new Set([0])).s.state, 'some');
  assert.equal(lineProgress(divided, vague, new Set([0, 1])).s.state, 'done');
});

test('setting one step by hand keeps what the other steps say', async () => {
  const { stepUses, lineProgress } = await load();
  const steps = [{ text: 'Whip 100 g of the milk.', uses: [{ lineId: 'm', quantity: 100, unit: 'g' }] }, { text: 'Add the rest of the milk.' }];
  const uses = stepUses(lines, steps, itemOf);
  assert.equal(uses[1][0].quantity, 275);
  assert.equal(lineProgress(lines, uses, new Set([0, 1])).m.state, 'done');
  const blank = stepUses(lines, [{ text: 'Whip 100 g of the milk.' }, { text: 'Finish.', uses: [{ lineId: 'm', quantity: null }] }], itemOf);
  assert.deepEqual(blank.map((list) => list[0].quantity), [100, 275]);
});
