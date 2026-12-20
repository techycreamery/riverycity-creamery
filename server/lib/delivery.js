// Delivery fee by ZIP code, in cents. Delivery is only offered to the ZIP codes
// listed here; add a ZIP (or change its fee) to change where and for how much we deliver.
// For now delivery is a flat $7 everywhere we deliver.
const DELIVERY_FEES_BY_ZIP = {
  // Central Missoula and the university
  59801: 700,
  59802: 700,
  59812: 700,
  // South and west Missoula, Target Range, Grant Creek
  59803: 700,
  59804: 700,
  59808: 700
};

class DeliveryError extends Error {
  constructor(message, code = 'DELIVERY_ZIP') {
    super(message);
    this.statusCode = 400;
    this.code = code;
  }
}

function normalizeZip(value) {
  const match = String(value || '').trim().match(/^(\d{5})(?:-\d{4})?$/);
  return match ? match[1] : '';
}

// Fee in cents for a ZIP, or a DeliveryError when we don't deliver there.
function deliveryFeeCents(zipInput) {
  const zip = normalizeZip(zipInput);
  if (!zip) throw new DeliveryError('Enter a 5-digit delivery ZIP code.');
  if (!Object.prototype.hasOwnProperty.call(DELIVERY_FEES_BY_ZIP, zip)) {
    throw new DeliveryError(`We don't deliver to ${zip} yet. Choose pickup, or contact us about delivery.`);
  }
  return DELIVERY_FEES_BY_ZIP[zip];
}

function deliveryZones() {
  return Object.entries(DELIVERY_FEES_BY_ZIP).map(([zip, cents]) => ({ zip, fee: cents / 100 }));
}

// Which store delivers to a ZIP, and its fee: { storeId, cents }. A store that
// lists the ZIP (back office Stores > Delivery) delivers it at its fee; otherwise
// the home store delivers the usual list above. Throws a DeliveryError when no
// store delivers there.
async function deliveryQuote(zipInput) {
  const zip = normalizeZip(zipInput);
  if (!zip) throw new DeliveryError('Enter a 5-digit delivery ZIP code.');
  const [storeList, home] = await Promise.all([require('./stores').list(), require('./storeStock').homeStoreId()]);
  const own = storeList.find((entry) => entry.active !== false && (entry.deliveryZips || []).includes(zip));
  if (own) return { storeId: own._id, storeName: own.name, cents: Math.round((own.deliveryFee ?? 7) * 100) };
  const homeStore = storeList.find((entry) => entry._id === home);
  if (homeStore && !(homeStore.deliveryZips || []).length && Object.prototype.hasOwnProperty.call(DELIVERY_FEES_BY_ZIP, zip)) {
    return { storeId: homeStore._id, storeName: homeStore.name, cents: DELIVERY_FEES_BY_ZIP[zip] };
  }
  throw new DeliveryError(`We don't deliver to ${zip} yet. Choose pickup, or contact us about delivery.`);
}

// Every ZIP delivered to, with its fee and store (for the website).
async function allDeliveryZones() {
  const [storeList, home] = await Promise.all([require('./stores').list(), require('./storeStock').homeStoreId()]);
  const zones = new Map();
  for (const entry of storeList) {
    if (entry.active === false) continue;
    for (const zip of entry.deliveryZips || []) if (!zones.has(zip)) zones.set(zip, { zip, fee: entry.deliveryFee ?? 7, storeId: entry._id });
  }
  const homeStore = storeList.find((entry) => entry._id === home);
  if (homeStore && !(homeStore.deliveryZips || []).length) {
    for (const [zip, cents] of Object.entries(DELIVERY_FEES_BY_ZIP)) if (!zones.has(zip)) zones.set(zip, { zip, fee: cents / 100, storeId: homeStore._id });
  }
  return [...zones.values()].sort((a, b) => a.zip.localeCompare(b.zip));
}

module.exports = { DELIVERY_FEES_BY_ZIP, DeliveryError, deliveryFeeCents, deliveryZones, deliveryQuote, allDeliveryZones, normalizeZip };
