const test = require('node:test');
const assert = require('node:assert/strict');
const { orderedCounts } = require('../lib/orderedCounts');

test('products count units ordered by flavor and size, skipping cancelled orders', () => {
  const products = [
    { _id: 'choc-pint', name: 'Chocolate Pint' },
    { _id: 'brulee', name: 'Butterscotch Crème Brûlée Pint' },
    { _id: 'choc-quart', name: 'Chocolate Quart' },
    { _id: 'honey-pint', name: 'Honeycomb Pint' },
    { _id: 'shirt', name: 'Logo T-shirt' }
  ];
  const orders = [
    { _id: 'a', status: 'Paid', items: [
      { productId: 'take-home', flavor: 'Chocolate', size: 'Pint', quantity: 2 },
      { productId: 'take-home', flavor: 'Chocolate', size: 'Quart', quantity: 1 },
      { productId: 'take-home', flavor: 'Honeycomb', size: 'Quart', quantity: 1 }
    ] },
    { _id: 'b', status: 'Making It', items: [
      { productId: 'take-home', flavor: 'Honeycomb', size: 'Half Gallon', quantity: 1 },
      { productId: 'merch', name: 'Logo T-shirt', quantity: 3 },
      { productId: 'take-home', flavor: 'Butterscotch Creme Brulee', size: 'Pint', quantity: 1 },
      { productId: 'take-home', flavor: 'Mystery Flavor', size: 'Pint', quantity: 5 }
    ] },
    { _id: 'c', status: 'Cancelled', items: [{ productId: 'take-home', flavor: 'Chocolate', size: 'Pint', quantity: 9 }] }
  ];
  const { counts, unmatched } = orderedCounts(products, orders);
  assert.equal(counts.get('choc-pint').ordered, 2);
  assert.equal(counts.get('choc-quart').ordered, 1);
  // No Honeycomb Quart or Half Gallon product: those go to the Honeycomb product.
  assert.equal(counts.get('honey-pint').ordered, 2);
  assert.equal(counts.get('honey-pint').orderCount, 2);
  assert.deepEqual(counts.get('honey-pint').orderedBySize, { Quart: 1, 'Half Gallon': 1 });
  assert.equal(counts.get('shirt').ordered, 3);
  assert.equal(counts.get('brulee').ordered, 1); // accents don't matter
  assert.deepEqual(unmatched, [{ name: 'Mystery Flavor', ordered: 5 }]);
});
