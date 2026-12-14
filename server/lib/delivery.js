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

module.exports = { DELIVERY_FEES_BY_ZIP, DeliveryError, deliveryFeeCents, deliveryZones, normalizeZip };
