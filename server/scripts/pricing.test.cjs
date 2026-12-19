// Orders are priced by the server (lib/pricing.js), never from the prices a
// browser or app sends. Run: node --test scripts/pricing.test.cjs
// Price as on a normal day after launch (not party night, delivery open).
process.env.STEEL_BARREL_CLOCK = '2026-12-20T12:00:00-07:00';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');

const pricing = require('../lib/pricing');
const { normalizeItems, normalizeOrderPayload, computeTotal } = require('../lib/orderPayload');

const customer = { firstName: 'Test', lastName: 'Customer', email: 'test@example.invalid', phone: '4065550100' };

function order(items, total) {
  return { customer, fulfillmentMethod: 'pickup', pickupTime: '2030-01-01T13:00', items, total };
}

test('every product the website, app and kiosk sell has a server price', () => {
  const cases = [
    [{ productId: 'take-home', size: 'Half Gallon' }, 1795],
    [{ productId: 'prepackaged', size: 'Pint' }, 795],
    [{ productId: 'ice-cream-cake', size: '11 Inch Cake', cakeBuild: { additionalMiddleLayers: ['Crushed Oreos'] } }, 4795 + 700],
    [{ productId: 'ice-cream-cake', size: 'Sheet Cake · 7 Inch Cake' }, 2895],
    [{ productId: 'party-box', customizations: { partyBox: { size: 'Medium', sauces: ['a', 'b'], toppings: ['1', '2', '3', '4'] } } }, 8500],
    [{ productId: 'party-box', customizations: { partyBox: { size: 'Extra Large', sauces: ['a', 'b', 'c', 'd'], toppings: ['1', '2', '3', '4', '5', '6', '7', '8'] } } }, 16000],
    [{ productId: 'party-box' }, 4500],
    [{ productId: 'ice-cream-boxes', customizations: { iceCreamBox: { boxType: 'Celebration Box' } } }, 5800],
    [{ productId: 'ice-cream-boxes' }, 2495],
    [{ productId: 'take-home-scoops', customizations: { takeHomeScoops: { scoopSize: 'Kids' } } }, 500],
    [{ productId: 'take-home-scoops', size: '3 Scoops', customizations: { takeHomeScoops: { scoopSize: '3 Scoops', sauces: ['Fudge'], toppings: ['Peanuts'] } } }, 1345 + 100 + 75],
    [{ productId: 'take-home-scoops', customizations: { takeHomeScoops: { scoopSize: 'Single', dusts: ['Cone Dust'], espressoShots: 2 } } }, 989 + 75 + 400],
    [{ productId: 'drinks-floats', customizations: { drinksFloats: { category: 'Drink' } } }, 350],
    [{ productId: 'drinks-floats', customizations: { drinksFloats: { category: 'Float' } } }, 650],
    [{ productId: 'ice-cream-sandwiches' }, 1295],
    [{ productId: 'homemade-waffle-cones' }, 1200],
    [{ productId: 'homemade-waffle-cones', flavor: 'Vanilla', size: 'Pack of 6' }, 1200],
    [{ productId: 'homemade-waffle-cones', flavor: 'Chocolate', size: 'Pack of 6' }, 1400],
    [{ productId: 'homemade-waffle-cones', flavor: 'Vanilla and Chocolate', size: 'Pack of 6' }, 1300],
    [{ productId: 'homemade-waffle-cones', flavor: 'Chocolate-Dipped Vanilla', size: 'Pack of 6' }, 1400],
    [{ productId: 'homemade-waffle-cones', flavor: 'Chocolate-Dipped Chocolate', size: 'Pack of 6' }, 1600],
    [{ productId: 'homemade-waffle-cones', flavor: 'Chocolate-Dipped Vanilla and Chocolate', size: 'Pack of 6' }, 1500],
    [{ productId: 'cones-toppings' }, 500],
    [{ productId: 'affogato' }, 700],
    [{ productId: 'drinks' }, 350],
    [{ productId: 'floats' }, 650],
    [{ productId: 'addon:fudge' }, 100]
  ];
  for (const [item, cents] of cases) {
    assert.equal(pricing.unitPriceCents(item), cents, JSON.stringify(item));
  }
});

test('party boxes include 1-4 sauces and 2-8 toppings; extras are charged and missing picks refused', () => {
  const box = (size, sauces, toppings) => ({ productId: 'party-box', customizations: { partyBox: { size, sauces, toppings } } });
  const list = (n, prefix) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
  assert.equal(pricing.unitPriceCents(box('Small', list(1, 's'), list(2, 't'))), 4500);
  assert.equal(pricing.unitPriceCents(box('Small', list(3, 's'), list(5, 't'))), 4500 + 2 * 800 + 3 * 700);
  assert.equal(pricing.unitPriceCents(box('Large', list(3, 's'), list(7, 't'))), 12500 + 700);
  for (const bad of [
    box('Small', [], list(2, 't')),
    box('Medium', list(2, 's'), list(3, 't')),
    box('Extra Large', list(4, 's'), list(7, 't')),
    box('Small', ['Fudge', 'Fudge'], list(2, 't')),
    box('Small', list(9, 's'), list(2, 't'))
  ]) {
    assert.throws(() => pricing.unitPriceCents(bad), (error) => error.statusCode === 400, JSON.stringify(bad));
  }
});

test('a tampered price is ignored and replaced with the real one', () => {
  const [item] = normalizeItems([{ productId: 'party-box', quantity: 2, price: 0.01, customizations: { partyBox: { size: 'Large', sauces: ['a', 'b', 'c'], toppings: ['1', '2', '3', '4', '5', '6'] } } }]);
  assert.equal(item.price, 125);
  assert.equal(computeTotal([item]), 250);
});

test('an order whose total was lowered is refused, and the real total is reported', async () => {
  const items = [{ productId: 'take-home', size: 'Pint', quantity: 2, price: 0.01 }];
  await assert.rejects(() => normalizeOrderPayload(order(items, 0.02)), (error) => {
    assert.equal(error.statusCode, 409);
    assert.equal(error.code, 'PRICE_CHANGED');
    assert.equal(error.total, 15.9);
    return true;
  });
  const { computedTotal, orderData } = await normalizeOrderPayload(order(items, 15.9));
  assert.equal(computedTotal, 15.9);
  assert.equal(orderData.items[0].price, 7.95);
});

test('unknown products, sizes, options and quantities are refused', () => {
  const bad = [
    { productId: 'free-ice-cream', quantity: 1 },
    { productId: 'take-home', size: 'Bathtub', quantity: 1 },
    { productId: 'ice-cream-cake', size: '7 Inch Cake', quantity: 1, cakeBuild: { additionalMiddleLayers: [1, 2, 3, 4, 5] } },
    { productId: 'take-home-scoops', quantity: 1, customizations: { takeHomeScoops: { scoopSize: 'Kids', espressoShots: -3 } } },
    { productId: 'take-home-scoops', quantity: 1, customizations: { takeHomeScoops: { scoopSize: 'Kids', sauces: 'all of them' } } },
    { productId: 'drinks-floats', quantity: 1, customizations: { drinksFloats: { category: 'Champagne' } } },
    { productId: 'take-home', size: 'Pint', quantity: 0 },
    { productId: 'take-home', size: 'Pint', quantity: 1.5 },
    { productId: 'take-home', size: 'Pint', quantity: -2 },
    { productId: 'take-home', size: 'Pint', quantity: 1000 }
  ];
  for (const item of bad) {
    assert.throws(() => normalizeItems([item]), (error) => error.statusCode === 400, JSON.stringify(item));
  }
});

test('totals are summed in cents without floating-point drift', () => {
  const items = normalizeItems(Array.from({ length: 10 }, () => ({ productId: 'take-home-scoops', quantity: 3, customizations: { takeHomeScoops: { scoopSize: 'Single' } } })));
  assert.equal(computeTotal(items), 296.7);
});

// Reads `const NAME = [ { name: 'X', ..., price: N }, ... ]` from a client file.
function clientPrices(file, constName) {
  const source = fs.readFileSync(path.join(__dirname, '../../client/src/components', file), 'utf8');
  const start = source.indexOf(`const ${constName} = [`);
  assert.ok(start >= 0, `${constName} not found in ${file}`);
  const block = source.slice(start, source.indexOf('];', start));
  return Object.fromEntries([...block.matchAll(/name: '([^']+)'[^}]*?price: ([\d.]+)/g)].map(([, name, price]) => [name, Math.round(Number(price) * 100)]));
}

function clientNumber(file, constName) {
  const source = fs.readFileSync(path.join(__dirname, '../../client/src/components', file), 'utf8');
  const match = source.match(new RegExp(`const ${constName} = ([\\d.]+);`));
  assert.ok(match, `${constName} not found in ${file}`);
  return Math.round(Number(match[1]) * 100);
}

test("the website's displayed prices match the server's price list", () => {
  // The website's backup copy of the sizes, shown until /api/menu/sizes loads.
  assert.deepEqual(clientPrices('../lib/takeHomeSizes.js', 'takeHomeSizes'), pricing.TAKE_HOME_SIZES);
  assert.deepEqual(clientPrices('CakeBuilderDrawer.jsx', 'cakeSizes'), pricing.CAKE_SIZES);
  assert.equal(clientNumber('CakeBuilderDrawer.jsx', 'extraLayerCost'), pricing.CAKE_EXTRA_MIDDLE_LAYER);
  assert.deepEqual(clientPrices('PartyBoxDrawer.jsx', 'partyBoxSizes'), pricing.PARTY_BOX_SIZES);
  assert.equal(clientNumber('PartyBoxDrawer.jsx', 'extraSaucePrice'), pricing.PARTY_BOX_EXTRA_SAUCE);
  assert.equal(clientNumber('PartyBoxDrawer.jsx', 'extraToppingPrice'), pricing.PARTY_BOX_EXTRA_TOPPING);
  const partySource = fs.readFileSync(path.join(__dirname, '../../client/src/components/PartyBoxDrawer.jsx'), 'utf8');
  for (const [size, included] of Object.entries(pricing.PARTY_BOX_INCLUDED)) {
    assert.match(partySource, new RegExp(`name: '${size}', gallons: \\d+, includedSauces: ${included.sauces}, includedToppings: ${included.toppings},`), size);
  }
  assert.deepEqual(clientPrices('IceCreamBoxDrawer.jsx', 'boxOptions'), pricing.ICE_CREAM_BOXES);
  assert.equal(clientNumber('IceCreamSandwichesDrawer.jsx', 'packagePrice'), pricing.FIXED_PRICES['ice-cream-sandwiches']);
  assert.equal(clientNumber('OrderSection.jsx', 'sandwichPackPrice'), pricing.FIXED_PRICES['ice-cream-sandwiches']);
  const scoops = clientPrices('TakeHomeScoopsDrawer.jsx', 'scoopSizeOptions');
  for (const [name, cents] of Object.entries(scoops)) assert.equal(pricing.SCOOP_SIZES[name], cents, name);
  assert.equal(clientNumber('TakeHomeScoopsDrawer.jsx', 'saucePrice'), 100);
  assert.equal(clientNumber('TakeHomeScoopsDrawer.jsx', 'toppingPrice'), 75);
  assert.equal(clientNumber('TakeHomeScoopsDrawer.jsx', 'dustPrice'), 75);
  assert.equal(clientNumber('TakeHomeScoopsDrawer.jsx', 'espressoShotPrice'), 200);
  assert.deepEqual(clientPrices('DrinksFloatsDrawer.jsx', 'categoryOptions'), { Drink: 350, Float: 650 });
});

function post(server, route, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.address().port, path: route, method: 'POST', headers: { 'Content-Type': 'application/json' } }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
}

test('Stripe is charged the server total, never the one in the request', async () => {
  // Swap in a fake Stripe client before the payment routes load.
  const created = [];
  const stripeModule = require('../lib/stripe');
  stripeModule.getStripeClient = () => ({
    paymentIntents: { create: async (args) => { created.push(args); return { id: 'pi_test', client_secret: 'secret_test' }; } }
  });
  delete require.cache[require.resolve('../routes/paymentRoutes')];
  const express = require('express');
  const app = express();
  app.use(express.json());
  app.use('/api/payments', require('../routes/paymentRoutes'));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  try {
    const items = [
      { productId: 'party-box', quantity: 1, price: 0.01, customizations: { partyBox: { size: 'Large', sauces: ['a', 'b', 'c'], toppings: ['1', '2', '3', '4', '5', '6'] } } },
      { productId: 'take-home', size: 'Pint', quantity: 2, price: 0.01 }
    ];

    const quote = await post(server, '/api/payments/price-cart', { items });
    assert.equal(quote.status, 200);
    assert.deepEqual(quote.body.items, [{ price: 125, quantity: 1 }, { price: 7.95, quantity: 2 }]);
    assert.equal(quote.body.subtotal, 140.9);
    assert.equal(quote.body.total, 140.9);

    const tampered = await post(server, '/api/payments/create-intent', { items, total: 0.03 });
    assert.equal(tampered.status, 409);
    assert.equal(tampered.body.code, 'PRICE_CHANGED');
    assert.equal(created.length, 0, 'no payment is created for a tampered total');

    const honest = await post(server, '/api/payments/create-intent', { items, total: 140.9 });
    assert.equal(honest.status, 200);
    assert.equal(created.length, 1);
    assert.equal(created[0].amount, 14090);

    const unknown = await post(server, '/api/payments/create-intent', { items: [{ productId: 'mystery', quantity: 1, price: 1 }], total: 1 });
    assert.equal(unknown.status, 400);
  } finally {
    server.close();
  }
});

test('out-of-stock flavors are refused, and the website lists the same ones', () => {
  const stock = require('../lib/stock');
  assert.throws(
    () => pricing.unitPriceCents({ productId: 'take-home', size: 'Pint', flavor: 'Peaches and Cream', quantity: 1 }),
    /Peaches and Cream is out of stock/
  );
  assert.equal(pricing.unitPriceCents({ productId: 'take-home', size: 'Pint', flavor: 'Chocolate', quantity: 1 }), 795);
  const source = fs.readFileSync(path.join(__dirname, '../../client/src/components/hiddenProducts.js'), 'utf8');
  const block = source.slice(source.indexOf('OUT_OF_STOCK_FLAVORS = new Set(['), source.indexOf(']);', source.indexOf('OUT_OF_STOCK_FLAVORS')));
  const clientList = [...block.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(clientList, [...stock.OUT_OF_STOCK_FLAVORS].sort());
});

test('the sizes endpoint serves the take-home sizes in order, in dollars', async () => {
  const express = require('express');
  const app = express();
  app.use('/api/menu', require('../routes/menuRoutes'));
  const server = app.listen(0);
  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/menu/sizes`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body.takeHome.map((size) => size.name), pricing.TAKE_HOME_SIZE_LIST.map((size) => size.name));
    for (const size of body.takeHome) {
      assert.equal(Math.round(size.price * 100), pricing.TAKE_HOME_SIZES[size.name]);
    }
    assert.equal(body.takeHome.find((size) => size.name === 'Half Gallon').short, '½ Gal');
  } finally {
    server.close();
  }
});
