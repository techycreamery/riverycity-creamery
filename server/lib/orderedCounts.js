// How many of each product for sale have been ordered (cancelled orders left out).
// Order lines name a flavor and size ("Chocolate", "Quart"); products are named
// like "Chocolate Pint". A line goes to the product for that flavor and size if
// there is one, otherwise to the flavor's product, otherwise to a product with
// the line's own name (merchandise, drinks). Lines that match nothing aren't counted.
const SIZE_WORDS = ['Half Gallon', 'Pint', 'Quart'];
const norm = (text) => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();

function splitName(name) {
  const text = String(name || '').trim();
  const size = SIZE_WORDS.find((word) => text.toLowerCase().endsWith(` ${word.toLowerCase()}`));
  return size ? { base: norm(text.slice(0, -size.length)), size } : { base: norm(text), size: '' };
}

function orderedCounts(products, orders) {
  const byBase = new Map();
  for (const product of products) {
    const { base, size } = splitName(product.name);
    if (!byBase.has(base)) byBase.set(base, []);
    byBase.get(base).push({ product, size });
  }
  const counts = new Map(products.map((product) => [product._id, { ordered: 0, orders: new Set(), sizes: {} }]));
  const unmatched = new Map();
  for (const order of orders) {
    if (order.status === 'Cancelled') continue;
    for (const item of order.items || []) {
      const quantity = Math.max(0, Number(item.quantity) || 0);
      if (!quantity) continue;
      const candidates = byBase.get(norm(item.flavor)) || byBase.get(norm(item.name)) || [];
      const match = candidates.find((entry) => entry.size === item.size) || candidates[0];
      if (!match) {
        const label = String(item.flavor || item.name || 'Unnamed item').trim();
        unmatched.set(label, (unmatched.get(label) || 0) + quantity);
        continue;
      }
      const count = counts.get(match.product._id);
      count.ordered += quantity;
      count.orders.add(String(order._id));
      if (item.size) count.sizes[item.size] = (count.sizes[item.size] || 0) + quantity;
    }
  }
  return {
    counts: new Map([...counts].map(([id, count]) => [id, { ordered: count.ordered, orderCount: count.orders.size, orderedBySize: count.sizes }])),
    // Ordered things with no matching product, most ordered first.
    unmatched: [...unmatched].map(([name, ordered]) => ({ name, ordered })).sort((a, b) => b.ordered - a.ordered || a.name.localeCompare(b.name))
  };
}

module.exports = { orderedCounts };
