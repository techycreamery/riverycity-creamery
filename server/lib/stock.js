// Flavors that are on the menu but can't be ordered right now. Keep in step with
// OUT_OF_STOCK_FLAVORS in client/src/components/hiddenProducts.js.
const OUT_OF_STOCK_FLAVORS = new Set(['Peaches and Cream']);

function isOutOfStockFlavor(name) {
  return OUT_OF_STOCK_FLAVORS.has(String(name || '').trim());
}

module.exports = { OUT_OF_STOCK_FLAVORS, isOutOfStockFlavor };
