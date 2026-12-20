import { flavorStatus } from '../lib/takeHomeSizes';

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

// A flavor with a product in the back office follows it: Products > For sale
// online hides or shows it, and Available (with its reason) lets it be ordered.
// The lists below are only for flavors without a product, and until the
// products load (GET /api/menu/sizes).

// Flavors hidden everywhere flavors are offered (order page, party box, ice
// cream box and scoop builders).
export const HIDDEN_FLAVORS = new Set(['Breakfast', 'Buttered Toast']);

export function isHiddenFlavor(name) {
  const status = flavorStatus(name);
  return status ? !status.online : HIDDEN_FLAVORS.has(name);
}

// Flavors on the menu that can't be ordered right now: their card shows the
// reason. server/lib/stock.js refuses them at checkout the same way.
export const OUT_OF_STOCK_FLAVORS = new Set(['Peaches and Cream']);

export function isOutOfStockFlavor(name) {
  const status = flavorStatus(name);
  return status ? !status.online || !status.available : OUT_OF_STOCK_FLAVORS.has(name);
}

// Why it can't be ordered, as the card and cart show it ("Out of stock").
export function flavorUnavailableReason(name) {
  const status = flavorStatus(name);
  if (status && !status.online) return 'Not sold online';
  return status?.reason || 'Out of stock';
}
