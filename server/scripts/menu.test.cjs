// The customer app reads the menu from lib/menu.js; the website still has its
// own copy. These checks fail if the two drift apart.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const menu = require('../lib/menu');

const client = (file) => fs.readFileSync(path.join(__dirname, '../../client/src/components', file), 'utf8');
const strings = (text) => [...text.matchAll(/"([^"]+)"|'([^']+)'/g)].map((m) => m[1] || m[2]);
// The quoted strings inside `const <name> = [ ... ];` (or new Set([...])).
function listIn(file, name) {
  const source = client(file);
  const start = source.search(new RegExp(`(const|export const) ${name} = (new Set\\()?\\[`));
  assert.ok(start >= 0, `${name} not found in ${file}`);
  const open = source.indexOf('[', start);
  return strings(source.slice(open, source.indexOf(']', open)));
}

test('flavors, badges and vegan / gluten-free options match the website', () => {
  const source = client('flavorCatalog.js');
  const site = [...source.matchAll(/\{ name: ("[^"]+"|'[^']+'), badge: '([^']+)'([^}]*)\}/g)].map((m) => ({
    name: m[1].slice(1, -1),
    badge: m[2],
    vegan: /veganOption: true/.test(m[3]),
    glutenFree: /glutenFreeOption: true/.test(m[3])
  }));
  assert.equal(site.length, menu.FLAVORS.length);
  assert.deepEqual(menu.FLAVORS.map((f) => ({ name: f.name, badge: f.badge, vegan: Boolean(f.vegan), glutenFree: Boolean(f.glutenFree) })), site);
});

test('hidden flavors and products, and seasonal picks, match the website', () => {
  assert.deepEqual([...menu.HIDDEN_FLAVORS].sort(), listIn('hiddenProducts.js', 'HIDDEN_FLAVORS').sort());
  assert.deepEqual([...menu.HIDDEN_PRODUCT_IDS].sort(), listIn('hiddenProducts.js', 'HIDDEN_PRODUCT_IDS').sort());
  assert.deepEqual(menu.HOLIDAY_FLAVORS, listIn('seasonal.js', 'holidayFlavors'));
  assert.deepEqual(menu.SEASONAL_FLAVORS, listIn('seasonal.js', 'seasonalFlavors'));
  const outOfStock = listIn('hiddenProducts.js', 'OUT_OF_STOCK_FLAVORS');
  assert.deepEqual([...require('../lib/stock').OUT_OF_STOCK_FLAVORS].sort(), outOfStock.sort());
});

test('builder choices match the website builders', () => {
  assert.deepEqual(menu.CAKE_LAYERS, listIn('CakeBuilderDrawer.jsx', 'cakeLayerOptions'));
  assert.deepEqual(menu.CAKE_MIDDLES, listIn('CakeBuilderDrawer.jsx', 'cakeMiddleOptions'));
  assert.deepEqual(menu.SAUCES, listIn('CakeBuilderDrawer.jsx', 'sauceOptions'));
  assert.deepEqual(menu.SAUCES, listIn('PartyBoxDrawer.jsx', 'sauceOptions'));
  assert.deepEqual(menu.TOPPINGS, listIn('PartyBoxDrawer.jsx', 'toppingOptions'));
  assert.deepEqual(menu.SANDWICH_FLAVORS, listIn('OrderSection.jsx', 'sandwichFlavorOptions'));
});

test('the catalog: prices from the price list, hidden items left out, filters like the website', () => {
  const catalog = menu.catalog(null, new Date(2026, 11, 19, 12));
  assert.ok(!catalog.flavors.some((f) => f.name === 'Breakfast'));
  assert.equal(catalog.flavors.find((f) => f.name === 'Peaches and Cream').outOfStock, true);
  assert.deepEqual(catalog.sizes.map((s) => [s.name, s.price]), [['Pint', 7.95], ['Quart', 11.95], ['Half Gallon', 17.95]]);
  assert.deepEqual(catalog.products.map((p) => p.id), ['ice-cream-sandwiches', 'homemade-waffle-cones', 'party-box', 'ice-cream-cake']);
  assert.equal(catalog.cake.sizes[0].price, 28.95);
  assert.equal(catalog.partyBox.sizes.find((s) => s.name === 'Large').includedToppings, 6);
  assert.deepEqual(catalog.quickFilters.filters.map((f) => f.name), ['Holiday', 'Seasonal', 'Prepackaged', 'Ice Cream Sandwiches', 'Cakes', 'Cones and Toppings', 'Party Boxes']);
  assert.deepEqual(catalog.quickFilters.filters[0].products.slice(0, 3), ['ice-cream-sandwiches', 'party-box', 'ice-cream-cake']);
  // Out of the holiday season, Holiday is hidden.
  assert.ok(!menu.catalog(null, new Date(2027, 1, 1, 12)).quickFilters.filters.some((f) => f.name === 'Holiday'));
  // A saved layout is used, with products it didn't know about added.
  const saved = { filters: [{ id: 'x', name: 'Staff Picks', products: ['take-home:Mocha', 'gone'] }], all: ['ice-cream-cake'], known: ['ice-cream-cake', 'take-home:Mocha'] };
  const custom = menu.catalog(saved, new Date(2026, 11, 19, 12)).quickFilters;
  assert.deepEqual(custom.filters, [{ id: 'x', name: 'Staff Picks', products: ['take-home:Mocha'] }]);
  assert.equal(custom.all[0], 'ice-cream-cake');
  assert.equal(custom.all.length, 76);
});
