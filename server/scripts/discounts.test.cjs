// Discount codes and delivery fees. Run: node --test scripts/discounts.test.cjs
// Price as on a normal day after launch (not party night, delivery open).
process.env.STEEL_BARREL_CLOCK = '2026-12-20T12:00:00-07:00';
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const discounts = require('../lib/discounts');
const { priceOrder, normalizeOrderPayload } = require('../lib/orderPayload');
const { deliveryFeeCents, DELIVERY_FEES_BY_ZIP } = require('../lib/delivery');

const pint = (flavor, quantity = 1, size = 'Pint') => ({ productId: 'take-home', flavor, size, quantity });
const cake = { productId: 'ice-cream-cake', size: '9 Inch Cake', quantity: 1 }; // $40.95
const sandwiches = { productId: 'ice-cream-sandwiches', quantity: 2 }; // 2 x $12.95
const zip = Object.keys(DELIVERY_FEES_BY_ZIP)[0];
const fee = DELIVERY_FEES_BY_ZIP[zip] / 100;

beforeEach(() => discounts._memoryCodes.clear());

async function code(definition) {
  return discounts.createCode({ code: 'TEST', ...definition });
}

test('delivery costs the fee for its ZIP, pickup costs nothing, and unknown ZIPs are refused', async () => {
  assert.equal(deliveryFeeCents(zip), DELIVERY_FEES_BY_ZIP[zip]);
  assert.equal(deliveryFeeCents(`${zip}-1234`), DELIVERY_FEES_BY_ZIP[zip]);
  assert.throws(() => deliveryFeeCents('10001'), /don't deliver/);
  assert.throws(() => deliveryFeeCents('abc'), /5-digit/);

  const pickup = await priceOrder({ items: [pint('Chocolate')], fulfillmentMethod: 'pickup' });
  assert.equal(pickup.total, 7.95);
  const delivery = await priceOrder({ items: [pint('Chocolate')], fulfillmentMethod: 'delivery', deliveryZip: zip });
  assert.equal(delivery.deliveryFee, fee);
  assert.equal(delivery.total, Math.round((7.95 + fee) * 100) / 100);
  await assert.rejects(() => priceOrder({ items: [pint('Chocolate')], fulfillmentMethod: 'delivery' }), /5-digit/);
  const preview = await priceOrder({ items: [pint('Chocolate')], fulfillmentMethod: 'delivery' }, { requireDeliveryZip: false });
  assert.equal(preview.needsDeliveryZip, true);
  assert.equal(preview.total, 7.95);
});

test('delivery: percent and dollar discounts, never below zero', async () => {
  await code({ benefits: [{ target: 'delivery', type: 'percent', value: 100 }] });
  const free = await priceOrder({ items: [pint('Chocolate')], fulfillmentMethod: 'delivery', deliveryZip: zip, discountCode: 'test' });
  assert.equal(free.total, 7.95);
  assert.deepEqual(free.discounts, [{ label: 'Free delivery', amount: fee }]);

  await discounts.updateCode('TEST', { benefits: [{ target: 'delivery', type: 'amount', value: 50 }] });
  const capped = await priceOrder({ items: [pint('Chocolate')], fulfillmentMethod: 'delivery', deliveryZip: zip, discountCode: 'TEST' });
  assert.equal(capped.discountTotal, fee);
  assert.equal(capped.total, 7.95);

  // A delivery-only code is kept on a pickup order, it just takes nothing off.
  const pickup = await priceOrder({ items: [pint('Chocolate')], fulfillmentMethod: 'pickup', discountCode: 'TEST' });
  assert.equal(pickup.discountCode, 'TEST');
  assert.equal(pickup.total, 7.95);
});

test('cart total: percent and dollar discounts', async () => {
  await code({ benefits: [{ target: 'order', type: 'percent', value: 10 }] });
  const tenOff = await priceOrder({ items: [pint('Chocolate', 2), cake], discountCode: 'TEST' }); // 15.90 + 40.95 = 56.85
  assert.equal(tenOff.discountTotal, 5.69);
  assert.equal(tenOff.total, 51.16);

  await discounts.updateCode('TEST', { benefits: [{ target: 'order', type: 'amount', value: 100 }] });
  const all = await priceOrder({ items: [pint('Chocolate')], discountCode: 'TEST' });
  assert.equal(all.total, 0);
});

test('items by type: only that type is discounted', async () => {
  await code({ benefits: [{ target: 'category', type: 'percent', value: 20, category: 'cakes' }] });
  const result = await priceOrder({ items: [pint('Chocolate'), cake], discountCode: 'TEST' });
  assert.equal(result.discountTotal, 8.19); // 20% of 40.95
  assert.equal(result.discounts[0].label, '20% off ice cream cakes');

  await discounts.updateCode('TEST', { benefits: [{ target: 'category', type: 'amount', value: 3, category: 'sandwiches' }] });
  const each = await priceOrder({ items: [sandwiches, pint('Chocolate')], discountCode: 'TEST' });
  assert.equal(each.discountTotal, 6); // $3 off each of 2
});

test('individual item: by product, flavor and size', async () => {
  await code({ benefits: [{ target: 'item', type: 'amount', value: 2, productId: 'take-home', flavor: 'Candy Cane', size: 'Pint' }] });
  const result = await priceOrder({
    items: [pint('Candy Cane', 3), pint('Candy Cane', 1, 'Quart'), pint('Chocolate', 1)],
    discountCode: 'TEST'
  });
  assert.equal(result.discountTotal, 6); // only the 3 Candy Cane pints
  assert.equal(result.discounts[0].label, '$2 off each Candy Cane Pint Pint, quart or half gallon');

  await discounts.updateCode('TEST', { benefits: [{ target: 'item', type: 'percent', value: 50, productId: 'ice-cream-cake' }] });
  const half = await priceOrder({ items: [cake, pint('Chocolate')], discountCode: 'TEST' });
  assert.equal(half.discountTotal, 20.48);
});

test('the party signup code: free delivery plus 10% off, stacked in the right order', async () => {
  await code({
    code: 'PARTYLIST',
    benefits: [
      { target: 'delivery', type: 'percent', value: 100 },
      { target: 'order', type: 'percent', value: 10 },
      { target: 'category', type: 'amount', value: 5, category: 'cakes' }
    ]
  });
  const result = await priceOrder({ items: [cake, pint('Chocolate')], fulfillmentMethod: 'delivery', deliveryZip: zip, discountCode: 'partylist' });
  // cake 40.95 - 5 = 35.95; + pint 7.95 = 43.90; 10% = 4.39; delivery free
  assert.equal(result.subtotal, 48.9);
  assert.equal(result.discountTotal, Math.round((5 + 4.39 + fee) * 100) / 100);
  assert.equal(result.total, 39.51);
});

test('codes are checked: unknown, off, not started, expired, used up, minimum order, locked to an email', async () => {
  const order = { items: [pint('Chocolate')], discountCode: 'TEST' };
  await assert.rejects(() => priceOrder(order), /isn't valid/);
  await code({ benefits: [{ target: 'order', type: 'percent', value: 10 }], active: false });
  await assert.rejects(() => priceOrder(order), /isn't valid/);
  await discounts.updateCode('TEST', { active: true, startsAt: new Date(Date.now() + 86400000).toISOString() });
  await assert.rejects(() => priceOrder(order), /valid right now/);
  await discounts.updateCode('TEST', { startsAt: '', endsAt: new Date(Date.now() - 1000).toISOString() });
  await assert.rejects(() => priceOrder(order), /expired/);
  await discounts.updateCode('TEST', { endsAt: '', maxUses: 1 });
  await discounts.recordUse('TEST');
  await assert.rejects(() => priceOrder(order), /used up/);
  await discounts.updateCode('TEST', { maxUses: '', minSubtotal: 20 });
  await assert.rejects(() => priceOrder(order), /\$20 or more/);
  await discounts.updateCode('TEST', { minSubtotal: '', allowedEmails: 'fan@example.invalid' });
  await assert.rejects(() => priceOrder(order), /Enter the email/);
  await assert.rejects(() => priceOrder({ ...order, email: 'other@example.invalid' }), /different email/);
  const ok = await priceOrder({ ...order, email: 'FAN@example.invalid' });
  assert.equal(ok.discountTotal, 0.8);
});

test("a code that doesn't touch the cart is refused", async () => {
  await code({ benefits: [{ target: 'category', type: 'percent', value: 10, category: 'cakes' }] });
  await assert.rejects(() => priceOrder({ items: [pint('Chocolate')], discountCode: 'TEST' }), /doesn't apply/);
});

test('a paid order is saved even if its code ran out after payment', async () => {
  await code({ benefits: [{ target: 'order', type: 'percent', value: 10 }], maxUses: 1 });
  await discounts.recordUse('TEST');
  const body = {
    customer: { firstName: 'A', lastName: 'B', email: 'a@example.invalid', phone: '4065550100' },
    fulfillmentMethod: 'pickup',
    items: [pint('Chocolate')],
    discountCode: 'TEST',
    total: 7.15
  };
  await assert.rejects(() => normalizeOrderPayload(body), /used up/);
  const { orderData } = await normalizeOrderPayload(body, { paid: true });
  assert.equal(orderData.total, 7.15);
  assert.equal(orderData.discountCode, 'TEST');
  assert.equal(orderData.subtotal, 7.95);
});

test('bad code definitions are refused by the admin', () => {
  const bad = [
    { code: 'x', benefits: [{ target: 'order', type: 'percent', value: 10 }] },
    { code: 'GOOD', benefits: [] },
    { code: 'GOOD', benefits: [{ target: 'order', type: 'percent', value: 150 }] },
    { code: 'GOOD', benefits: [{ target: 'order', type: 'amount', value: 0 }] },
    { code: 'GOOD', benefits: [{ target: 'category', type: 'percent', value: 10, category: 'nope' }] },
    { code: 'GOOD', benefits: [{ target: 'item', type: 'percent', value: 10, productId: 'nope' }] },
    { code: 'GOOD', benefits: [{ target: 'order', type: 'percent', value: 10 }], allowedEmails: 'not-an-email' },
    { code: 'GOOD', benefits: [{ target: 'order', type: 'percent', value: 10 }], startsAt: '2030-01-02', endsAt: '2030-01-01' }
  ];
  for (const definition of bad) {
    assert.throws(() => discounts.validateDefinition(definition), discounts.DiscountError, JSON.stringify(definition));
  }
});
