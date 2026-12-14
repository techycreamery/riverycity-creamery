// Products that are temporarily hidden from online ordering. Their code, builders
// and cart handling stay in place: remove an id here to bring the product back.
export const HIDDEN_PRODUCT_IDS = new Set(['affogato', 'drinks-floats', 'take-home-scoops']);

// Order-page filters (and the nav links to them) that only contain hidden products.
export const HIDDEN_ORDER_FILTERS = new Set(['Affogato', 'Containers and Extras']);

export function isHiddenProduct(id) {
  return HIDDEN_PRODUCT_IDS.has(id);
}

export function isHiddenOrderFilter(filter) {
  return HIDDEN_ORDER_FILTERS.has(filter);
}

// Flavors that are temporarily hidden everywhere flavors are offered (order page,
// party box, ice cream box and scoop builders). Remove a name to bring it back.
export const HIDDEN_FLAVORS = new Set(['Breakfast', 'Buttered Toast']);

export function isHiddenFlavor(name) {
  return HIDDEN_FLAVORS.has(name);
}

// Flavors that stay on the menu but can't be ordered right now. Their card shows
// "Out of Stock". Keep in step with server/lib/stock.js, which refuses orders.
export const OUT_OF_STOCK_FLAVORS = new Set(['Peaches and Cream']);

export function isOutOfStockFlavor(name) {
  return OUT_OF_STOCK_FLAVORS.has(name);
}
