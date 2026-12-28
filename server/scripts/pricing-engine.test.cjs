// The pricing engine: formulas, company rules, territories, local prices,
// approvals, and the website selling at approved prices.
// Run: node --test scripts/pricing-engine.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-pricing-'));
process.env.MONGODB_URI = '';
const store = require('../lib/store');
const catalog = require('../lib/catalog');
const stores = require('../lib/stores');
const pricing = require('../lib/pricingEngine');
const formula = require('../lib/priceFormula');
const flavorPrices = require('../lib/flavorPrices');
const items = store.collection('catalog_items');

const find = (rows, product, size) => rows.find((row) => row.product === product && row.size === size);

test('formula language: if/else, lists, rounding helpers, clear errors', () => {
  const vars = { cost: 2, price: 7.95, size: 'Pint', ounces: 16, tags: ['Sorbet'] };
  assert.equal(formula.priceFrom('if tags has "sorbet" then cost * 3 else 1', vars).price, 6);
  assert.equal(formula.priceFrom('if size in ["Quart", "Half Gallon"] then 1\nelse if ounces >= 16 and not (tags has "x") then endIn(cost * 3.2, 0.95)\nelse 2', vars).price, 6.95);
  assert.equal(formula.priceFrom('lookup(size, ["Pint", 7.5, "Quart", 11], 0)', vars).price, 7.5);
  assert.equal(formula.priceFrom('max(cost * 3, price) # never below the typed price', vars).price, 7.95);
  assert.throws(() => formula.priceFrom('if cost > 1 then 5', vars), /needs an "else"/);
  assert.throws(() => formula.priceFrom('cost * margin', vars), /Unknown name "margin"/);
  assert.throws(() => formula.priceFrom('process.exit(1)', vars), /can't be used here|can't go here/);
  assert.throws(() => formula.priceFrom('require("fs")', vars), /no function called require/);
  assert.equal(formula.check('cost *\n  3 +'), 'Line 2: The formula ends too soon.');
  assert.equal(pricing.applyRounding(7.12, 'end95'), 7.95);
  assert.equal(pricing.applyRounding(8.2, 'end49'), 8.49);
  assert.equal(pricing.applyRounding(8.6, '0.25'), 8.5);
});

let missoula;
let butte;
let vanilla;

test('setup: two stores and a product', async () => {
  [missoula] = await stores.list();
  butte = await stores.create({ name: 'Butte', address: { street: '1 Main', city: 'Butte', state: 'MT', zip: '59701' }, hours: missoula.hours });
  vanilla = await items.insert(
    catalog.cleanItem({ type: 'sellable', kind: 'ice-cream', name: 'Vanilla', siteFlavor: 'Sweet Cream Vanilla', onlineSale: true, sizes: [{ name: 'Pint', price: 7.95, quantity: 1, unit: 'pint' }, { name: 'Quart', price: 11.95, quantity: 1, unit: 'quart' }] }, [])
  );
  assert.ok(missoula && butte && vanilla._id);
});

test('first run: today\'s prices become approved; nothing changes', async () => {
  assert.equal(await pricing.ensureSeeded(), true);
  assert.equal(await pricing.ensureSeeded(), false);
  const rows = await pricing.priceList({ storeId: missoula._id });
  assert.equal(find(rows, 'Vanilla', 'Pint').charged, 7.95);
  assert.equal(find(rows, 'Vanilla', 'Pint').status, 'approved');
});

test('a formula change waits for approval; approving changes what\'s charged and the website', async () => {
  const cat = await pricing.createCategory({ name: 'Premium', formula: 'if size = "Pint" then price + 1 else price + 2', rounding: 'end95' });
  await items.update(vanilla._id, { pricingCategoryId: cat._id });
  let rows = await pricing.priceList({ storeId: missoula._id });
  const pint = find(rows, 'Vanilla', 'Pint');
  assert.equal(pint.suggested, 8.95);
  assert.equal(pint.status, 'changed');
  assert.equal(pint.charged, 7.95);
  await assert.rejects(pricing.createCategory({ name: 'Bad', formula: 'cost *' }), /ends too soon/);

  assert.equal(await pricing.approve({ storeIds: [missoula._id], actor: 'Owner' }), 2);
  rows = await pricing.priceList({ storeId: missoula._id });
  assert.equal(find(rows, 'Vanilla', 'Pint').charged, 8.95);
  assert.equal(find(rows, 'Vanilla', 'Quart').charged, 13.95);
  // Butte not approved yet: still the old price there.
  assert.equal(find(await pricing.priceList({ storeId: butte._id }), 'Vanilla', 'Pint').charged, 7.95);
  const history = await pricing.recentHistory();
  assert.ok(history.some((entry) => entry.from === 7.95 && entry.to === 8.95 && entry.by === 'Owner'));

  await flavorPrices.reload();
  assert.equal(flavorPrices.sizesFor('Sweet Cream Vanilla').find((size) => size.name === 'Pint').cents, 895);
});

test('older % settings become formulas that price the same', async () => {
  const west = await pricing.createTerritory({ name: 'West', storeIds: [butte._id] });
  // As they were saved before rules: +10% in West, +5% at Butte, ±5% in West, ±10% elsewhere.
  await store.collection('territories').update(west._id, { adjustmentPct: 10, bandPct: 5 });
  await store.collection('price_places').insert({ _id: `store:${butte._id}`, adjustmentPct: 5 });
  const rules = Object.fromEntries((await pricing.listRules()).map((rule) => [rule._id, rule.formula]));
  assert.deepEqual(rules, {
    adjust: 'base * lookup(territory, ["West", 1.1], 1) * lookup(store, ["Butte", 1.05], 1)',
    lowest: 'suggested * (1 - lookup(territory, ["West", 5], 10) / 100)',
    highest: 'suggested * (1 + lookup(territory, ["West", 5], 10) / 100)'
  });
  const pint = find(await pricing.priceList({ storeId: butte._id }), 'Vanilla', 'Pint');
  // price + 1 = 8.95; × 1.10 × 1.05 = 10.34 → 10.95; ±5% = 10.40 .. 11.50
  assert.equal(pint.formulaPrice, 8.95);
  assert.equal(pint.suggested, 10.95);
  assert.deepEqual([pint.lowest, pint.highest], [10.4, 11.5]);
  assert.deepEqual(pint.steps.map((step) => step.label), ['Premium', 'At Butte', 'Up to the next .95']);
  const home = find(await pricing.priceList({ storeId: missoula._id }), 'Vanilla', 'Pint');
  assert.equal(home.suggested, 8.95);
  assert.deepEqual([home.lowest, home.highest], [8.06, 9.85]);
  await assert.rejects(pricing.createTerritory({ name: 'Other', storeIds: [butte._id] }), /already in West/);
});

test('local prices: within the range apply at once, outside wait for approval', async () => {
  const [west] = await pricing.listTerritories();
  const pint = find(await pricing.priceList({ storeId: butte._id }), 'Vanilla', 'Pint');
  const inside = await pricing.setLocalPrice({ place: `territory:${west._id}`, productId: vanilla._id, lineId: pint.lineId, price: 10.5, actor: 'Terry', canApprove: false });
  assert.equal(inside.status, 'approved');
  assert.equal(find(await pricing.priceList({ storeId: butte._id }), 'Vanilla', 'Pint').charged, 10.5);

  const outside = await pricing.setLocalPrice({ place: `store:${butte._id}`, productId: vanilla._id, lineId: pint.lineId, price: 9, actor: 'Terry', canApprove: false });
  assert.equal(outside.status, 'pending');
  let row = find(await pricing.priceList({ storeId: butte._id }), 'Vanilla', 'Pint');
  assert.equal(row.charged, 10.5);
  assert.equal(row.local.status, 'pending');
  assert.equal(await pricing.approve({ storeIds: [butte._id], actor: 'Owner' }), 1); // the Quart only
  const [waiting] = await pricing.pendingLocalPrices();
  await pricing.decideLocalPrice(waiting._id, { approve: true, actor: 'Owner' });
  row = find(await pricing.priceList({ storeId: butte._id }), 'Vanilla', 'Pint');
  assert.equal(row.charged, 9);
  assert.equal(row.status, 'approved');
});

test('company rules are formulas that know the store, city, state and groups', async () => {
  const region = await pricing.createTerritory({ name: 'Mountain' });
  const [west] = (await pricing.listTerritories()).filter((entry) => entry.name === 'West');
  await pricing.updateTerritory(west._id, { parentId: region._id });
  await pricing.setRule('adjust', 'if groups has "Mountain" and state = "MT" and city = "Butte" then base + 2 else base', 'Owner');
  const pint = async (id) => find(await pricing.priceList({ storeId: id }), 'Vanilla', 'Pint');
  assert.equal((await pint(butte._id)).suggested, 10.95);
  assert.equal((await pint(missoula._id)).suggested, 8.95);

  await assert.rejects(pricing.setRule('adjust', 'suggested * 2'), /Unknown name "suggested"/);
  await assert.rejects(pricing.setRule('lowest', 'suggested * '), /ends too soon/);
  await assert.rejects(pricing.setRule('nope', 'base'), /no longer exists/);
  await assert.rejects(pricing.setRule('constructor', 'base'), /no longer exists/);
  await assert.rejects(pricing.createCategory({ name: 'Bad', formula: 'base * 2' }), /Unknown name "base"/);
});

test('a range that can’t be worked out means every local price needs approval', async () => {
  await pricing.setRule('lowest', 'margin(cost, 60)');
  let pint = find(await pricing.priceList({ storeId: missoula._id }), 'Vanilla', 'Pint');
  assert.match(pint.rangeError, /cost isn't known/);
  assert.deepEqual([pint.lowest, pint.highest], [pint.suggested, pint.suggested]);
  const result = await pricing.setLocalPrice({ place: `store:${missoula._id}`, productId: vanilla._id, lineId: pint.lineId, price: 9, actor: 'Terry', canApprove: false });
  assert.equal(result.status, 'pending');
  await pricing.setLocalPrice({ place: `store:${missoula._id}`, productId: vanilla._id, lineId: pint.lineId, price: '' });
  await pricing.setRule('lowest', 'suggested + 5');
  pint = find(await pricing.priceList({ storeId: missoula._id }), 'Vanilla', 'Pint');
  assert.match(pint.rangeError, /above the highest/);
  await pricing.setRule('lowest', 'suggested * 0.9');
});

test('renaming a store or territory renames it in formulas; a missing one is pointed out', async () => {
  await pricing.setRule('adjust', '# "Butte" stays in notes\nif product = "Butte" then 1 else base * lookup(store, ["Butte", 1.05], 1) * lookup(territory, ["West", 1.1], 1)');
  await stores.update(butte._id, { name: 'Uptown "Butte"' });
  const [west] = (await pricing.listTerritories()).filter((entry) => entry.name === 'West');
  await pricing.updateTerritory(west._id, { name: 'Far West' });
  const text = async () => (await pricing.listRules()).find((rule) => rule._id === 'adjust').formula;
  assert.equal(await text(), '# "Butte" stays in notes\nif product = "Butte" then 1 else base * lookup(store, [\'Uptown "Butte"\', 1.05], 1) * lookup(territory, ["Far West", 1.1], 1)');
  assert.equal(find(await pricing.priceList({ storeId: butte._id }), 'Vanilla', 'Pint').suggested, 10.95);
  const ctx = await pricing.loadContext();
  assert.deepEqual(pricing.unknownPlaces(await text(), ctx), []);
  assert.deepEqual(pricing.unknownPlaces('if store in ["Butte", "Nowhere"] or groups has "Far West" then 1 else 2', ctx), ['Butte', 'Nowhere']);
});

test('people limited to a territory only get its stores', async () => {
  const [west] = (await pricing.listTerritories()).filter((entry) => entry.name === 'Far West');
  assert.deepEqual(await pricing.storesFor({ role: 'manager', territoryIds: [west._id] }), [butte._id]);
  assert.equal((await pricing.storesFor({ role: 'manager', territoryIds: [] })).length, 2);
  assert.equal((await pricing.storesFor({ role: 'owner', territoryIds: [west._id] })).length, 2);
});

test('a broken formula falls back to the typed price and says why', async () => {
  const cat = (await pricing.listCategories()).find((entry) => entry.name === 'Premium');
  await require('../lib/store').collection('pricing_categories').update(cat._id, { formula: 'cost * 3' });
  const pint = find(await pricing.priceList({ storeId: missoula._id }), 'Vanilla', 'Pint');
  assert.match(pint.error, /cost isn't known|No recipe|isn't known/);
  assert.equal(pint.formulaPrice, 7.95);
});

test('margin, markup and the category average cost', () => {
  const vars = { cost: 3, size: 'Pint' };
  assert.equal(formula.priceFrom('margin(cost, 70)', vars).price, 10);
  assert.equal(formula.priceFrom('markup(cost, 200)', vars).price, 9);
  assert.throws(() => formula.priceFrom('margin(cost, 100)', vars), /margin needs a %/);
  const products = [
    { categoryId: 'ice', sizes: [{ name: 'Pint', cost: 2 }, { name: 'Quart', cost: 4 }] },
    { categoryId: 'ice', sizes: [{ name: 'pint', cost: 3 }, { name: 'Quart', cost: null }] },
    { categoryId: 'cakes', sizes: [{ name: 'Pint', cost: 9 }] },
    { sizes: [{ name: 'Pint', cost: 100 }] }
  ];
  const costs = pricing.categoryCostsOf(products);
  assert.deepEqual(costs.get('ice|pint'), { cost: 2.5, count: 2 });
  assert.deepEqual(costs.get('ice|quart'), { cost: 4, count: 1 });
  const values = pricing.variablesFor(products[1], products[1].sizes[0], { categoryCosts: costs });
  assert.equal(values.categorycost, 2.5);
  assert.equal(values.categorycount, 2);
  assert.equal(formula.priceFrom('endIn(categoryCost * 3, 0.95)', values).price, 7.95);
  const none = pricing.variablesFor(products[3], products[3].sizes[0], { categoryCosts: costs });
  assert.equal(none.categorycost, null);
  assert.throws(() => formula.priceFrom('categoryCost * 3', none), /isn't known/);
});
