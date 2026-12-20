// What the order page's auto-sort uses: how many of each product were ordered
// (last 30, 90 and 365 days, and all time) and customers' ratings. Worked out
// at most every few minutes, since it reads every order.

const ratings = require('./ratings');
const { WINDOWS } = require('./orderSort');

const DAY = 24 * 60 * 60 * 1000;
const CACHE_MS = 5 * 60 * 1000;

function orderedCounts(orders, now = new Date()) {
  const counts = Object.fromEntries(WINDOWS.map((days) => [String(days), {}]));
  for (const order of orders) {
    // Every order that wasn't cancelled counts, including ones paid while
    // checkout ran on Stripe's test mode (party night): real customers ordered them.
    if (order.status === 'Cancelled') continue;
    const age = now - new Date(order.createdAt || 0);
    for (const item of order.items || []) {
      const key = ratings.productKeyOf(item);
      const quantity = Math.max(0, Number(item.quantity) || 0);
      if (!key || !quantity) continue;
      for (const days of WINDOWS) {
        if (days && !(age <= days * DAY)) continue;
        const bucket = counts[String(days)];
        bucket[key] = (bucket[key] || 0) + quantity;
      }
    }
  }
  return counts;
}

let cached = null;

async function getStats({ fresh = false } = {}) {
  if (!fresh && cached && Date.now() - cached.at < CACHE_MS) return cached.stats;
  const orders = require('./orders');
  const stats = { ordered: orderedCounts(await orders.list()), ratings: await ratings.summary() };
  cached = { at: Date.now(), stats };
  return stats;
}

// After a rating changes, the next sort counts it.
function forget() {
  cached = null;
}

module.exports = { orderedCounts, getStats, forget };
