// Flavors that can't be ordered right now. A flavor with a product in the back
// office follows it (Products > For sale online, Available and its reason);
// one without uses this list. Keep in step with OUT_OF_STOCK_FLAVORS in
// client/src/components/hiddenProducts.js.
const OUT_OF_STOCK_FLAVORS = new Set(['Peaches and Cream']);

function productStatus(name) {
  return require('./flavorPrices').statusFor(String(name || '').trim());
}

// inStore: an order at the counter (the kiosk), which follows For sale in store.
function isOutOfStockFlavor(name, { inStore = false } = {}) {
  const status = productStatus(name);
  if (status) return !(inStore ? status.inStore : status.online) || !status.available;
  return OUT_OF_STOCK_FLAVORS.has(String(name || '').trim());
}

// Why it can't be ordered, for the customer: "out of stock", "not sold online"...
function unavailableReason(name, { inStore = false } = {}) {
  const status = productStatus(name);
  if (status && !(inStore ? status.inStore : status.online)) return inStore ? 'not sold in store' : 'not sold online';
  if (status && !status.available) return status.reason.toLowerCase();
  return 'out of stock';
}

module.exports = { OUT_OF_STOCK_FLAVORS, isOutOfStockFlavor, unavailableReason };
