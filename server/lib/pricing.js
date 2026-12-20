// The server's price list. Every order is priced from this file, never from the
// prices the website or apps send, so an edited cart cannot change what is charged.
// When a price changes, change it here and in the client that displays it;
// `server/scripts/pricing.test.cjs` fails if the website's prices drift from these.
//
// All amounts are in cents.

// Pints, quarts and half gallons. This is the one list of take-home sizes: the
// website, cart and back office load it from GET /api/menu/sizes, so a new size
// goes here (in the order it should be shown) and nowhere else. `short` is an
// optional shorter name for tight spaces.
const TAKE_HOME_SIZE_LIST = [
  { name: 'Pint', cents: 795 },
  { name: 'Quart', cents: 1195 },
  { name: 'Half Gallon', cents: 1795, short: '½ Gal' }
];
const TAKE_HOME_SIZES = Object.fromEntries(TAKE_HOME_SIZE_LIST.map((size) => [size.name, size.cents]));

const CAKE_SIZES = {
  '7 Inch Cake': 2895,
  '8 Inch Cake': 3395,
  '9 Inch Cake': 4095,
  '11 Inch Cake': 4795,
  '13 Inch Cake': 6195,
  '15 Inch Cake': 8295
};
const CAKE_EXTRA_MIDDLE_LAYER = 700;
const CAKE_MAX_EXTRA_MIDDLE_LAYERS = 4;

const PARTY_BOX_SIZES = { Small: 4500, Medium: 8500, Large: 12500, 'Extra Large': 16000 };
// Sauces and toppings included with each box; each one past these is extra.
const PARTY_BOX_INCLUDED = {
  Small: { sauces: 1, toppings: 2 },
  Medium: { sauces: 2, toppings: 4 },
  Large: { sauces: 3, toppings: 6 },
  'Extra Large': { sauces: 4, toppings: 8 }
};
const PARTY_BOX_EXTRA_SAUCE = 800; // a pint container
const PARTY_BOX_EXTRA_TOPPING = 700; // a pint container
const PARTY_BOX_MAX_SAUCES = 8; // every sauce on the menu
const PARTY_BOX_MAX_TOPPINGS = 14; // every topping on the menu
const DEFAULT_PARTY_BOX_SIZE = 'Small'; // the mobile app and kiosk sell the box without a size

const ICE_CREAM_BOXES = { 'Classic Box': 2495, 'Party Box': 4200, 'Celebration Box': 5800 };
const DEFAULT_ICE_CREAM_BOX = 'Classic Box'; // the mobile app sells it without a box type

const SCOOP_SIZES = {
  // website
  Kids: 500,
  Single: 989,
  Double: 1345,
  Triple: 1795,
  // mobile app
  '1 Scoop': 500,
  '2 Scoops': 989,
  '3 Scoops': 1345
};
const SCOOP_SAUCE = 100;
const SCOOP_TOPPING = 75;
const SCOOP_DUST = 75;
const ESPRESSO_SHOT = 200;
const MAX_ESPRESSO_SHOTS = 6;
const MAX_SCOOP_EXTRAS = 20;

const DRINK = 350;
const FLOAT = 650;

// Homemade waffle cones come in packs of 6. The mobile app sends no flavor: that's Vanilla.
// "and" packs are 3 of each; chocolate dipping adds $2 a pack.
const WAFFLE_CONE_DIP = 200;
const WAFFLE_CONE_PACKS = {
  Vanilla: 1200,
  Chocolate: 1400,
  'Vanilla and Chocolate': 1300,
  'Chocolate-Dipped Vanilla': 1200 + WAFFLE_CONE_DIP,
  'Chocolate-Dipped Chocolate': 1400 + WAFFLE_CONE_DIP,
  'Chocolate-Dipped Vanilla and Chocolate': 1300 + WAFFLE_CONE_DIP
};

const FIXED_PRICES = {
  'ice-cream-sandwiches': 1295,
  'cones-toppings': 500, // kiosk's waffle cones
  affogato: 700, // mobile app's simple affogato
  drinks: DRINK, // mobile app
  floats: FLOAT, // mobile app
  'addon:fudge': 100,
  'addon:salted-caramel': 100,
  'addon:sprinkles': 75,
  'addon:cookie-crumble': 75
};

const MAX_QUANTITY = 100;

const { isOutOfStockFlavor, unavailableReason } = require('./stock');

class PricingError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 400;
  }
}

function pick(table, key, what) {
  if (!Object.prototype.hasOwnProperty.call(table, key)) {
    throw new PricingError(`Unknown ${what}: ${key === undefined || key === '' ? '(none)' : key}.`);
  }
  return table[key];
}

function countOf(list, max, what) {
  if (list === undefined || list === null) return 0;
  if (!Array.isArray(list)) throw new PricingError(`${what} must be a list.`);
  if (list.length > max) throw new PricingError(`Too many ${what}.`);
  return list.length;
}

function cakePrice(item) {
  const extra = countOf(item.cakeBuild?.additionalMiddleLayers, CAKE_MAX_EXTRA_MIDDLE_LAYERS, 'extra middle layers');
  // The kiosk sends "Round Cake · 7 Inch Cake"; the website and app send "7 Inch Cake".
  const size = String(item.size || '').split(' · ').pop();
  return pick(CAKE_SIZES, size, 'cake size') + extra * CAKE_EXTRA_MIDDLE_LAYER;
}

function scoopsPrice(item) {
  const build = item.customizations?.takeHomeScoops || {};
  const size = build.scoopSize || item.size;
  const shots = build.espressoShots === undefined ? 0 : Number(build.espressoShots);
  if (!Number.isInteger(shots) || shots < 0 || shots > MAX_ESPRESSO_SHOTS) {
    throw new PricingError('Espresso shots must be a whole number from 0 to 6.');
  }
  return (
    pick(SCOOP_SIZES, size, 'scoop size') +
    countOf(build.sauces, MAX_SCOOP_EXTRAS, 'sauces') * SCOOP_SAUCE +
    countOf(build.toppings, MAX_SCOOP_EXTRAS, 'toppings') * SCOOP_TOPPING +
    countOf(build.dusts, MAX_SCOOP_EXTRAS, 'dusts') * SCOOP_DUST +
    shots * ESPRESSO_SHOT
  );
}

function uniqueCount(list, max, what) {
  const count = countOf(list, max, what);
  if (count && new Set(list).size !== count) throw new PricingError(`Each of the ${what} can be picked once.`);
  return count;
}

function partyBoxPrice(item) {
  const build = item.customizations?.partyBox;
  const size = build?.size || DEFAULT_PARTY_BOX_SIZE;
  const base = pick(PARTY_BOX_SIZES, size, 'party box size');
  // The mobile app and kiosk sell a plain box with no picks; the website always sends them.
  if (!build) return base;
  const included = PARTY_BOX_INCLUDED[size];
  const sauces = uniqueCount(build.sauces, PARTY_BOX_MAX_SAUCES, 'sauces');
  const toppings = uniqueCount(build.toppings, PARTY_BOX_MAX_TOPPINGS, 'toppings');
  if (sauces < included.sauces || toppings < included.toppings) {
    throw new PricingError(`A ${size} party box needs ${included.sauces} sauces and ${included.toppings} toppings picked.`);
  }
  return (
    base +
    (sauces - included.sauces) * PARTY_BOX_EXTRA_SAUCE +
    (toppings - included.toppings) * PARTY_BOX_EXTRA_TOPPING
  );
}

function drinksFloatsPrice(item) {
  const category = item.customizations?.drinksFloats?.category;
  if (category === 'Drink') return DRINK;
  if (category === 'Float') return FLOAT;
  throw new PricingError(`Unknown drink type: ${category || '(none)'}.`);
}

// A flavor with its own purchase lines (back office Products) sells in those
// sizes at those prices; any other flavor uses the shared list above.
function takeHomeCents(item) {
  const own = require('./flavorPrices').sizesFor(item.flavor);
  if (!own) return pick(TAKE_HOME_SIZES, item.size, 'take-home size');
  const size = own.find((entry) => entry.name === item.size);
  if (!size) throw new PricingError(`${item.flavor} doesn't come in ${item.size || 'that size'}. Please choose another size.`);
  return size.cents;
}

// Unit price of one item, in cents.
function unitPriceCents(item) {
  switch (item.productId) {
    case 'take-home':
    case 'prepackaged': // kiosk
      if (isOutOfStockFlavor(item.flavor, { inStore: item.productId === 'prepackaged' })) {
        throw new PricingError(`${item.flavor} is ${unavailableReason(item.flavor, { inStore: item.productId === 'prepackaged' })}. Please remove it from your cart.`);
      }
      return takeHomeCents(item);
    case 'ice-cream-cake':
      return cakePrice(item);
    case 'party-box':
      return partyBoxPrice(item);
    case 'ice-cream-boxes':
      return pick(ICE_CREAM_BOXES, item.customizations?.iceCreamBox?.boxType || DEFAULT_ICE_CREAM_BOX, 'ice cream box');
    case 'take-home-scoops':
      return scoopsPrice(item);
    case 'drinks-floats':
      return drinksFloatsPrice(item);
    case 'homemade-waffle-cones':
      return pick(WAFFLE_CONE_PACKS, item.flavor || 'Vanilla', 'waffle cone flavor');
    default:
      return pick(FIXED_PRICES, item.productId, 'product');
  }
}

function quantityOf(value) {
  const quantity = Number(value);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
    throw new PricingError(`Quantity must be a whole number from 1 to ${MAX_QUANTITY}.`);
  }
  return quantity;
}

module.exports = {
  CAKE_EXTRA_MIDDLE_LAYER,
  CAKE_SIZES,
  ICE_CREAM_BOXES,
  PARTY_BOX_EXTRA_SAUCE,
  PARTY_BOX_EXTRA_TOPPING,
  PARTY_BOX_INCLUDED,
  PARTY_BOX_SIZES,
  PricingError,
  SCOOP_SIZES,
  TAKE_HOME_SIZES,
  TAKE_HOME_SIZE_LIST,
  WAFFLE_CONE_PACKS,
  FIXED_PRICES,
  quantityOf,
  unitPriceCents
};
