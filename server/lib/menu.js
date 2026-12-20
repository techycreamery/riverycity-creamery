// The menu the customer app reads (GET /api/menu/catalog): flavors, sizes,
// products, builder choices and prices, and today's quick filters.
//
// The website still keeps its own copy in client/src/components (flavorCatalog.js,
// hiddenProducts.js, seasonal.js, the builders); scripts/menu.test.cjs fails if the
// two ever disagree, so change both together. Prices come from pricing.js.

const pricing = require('./pricing');
const { isOutOfStockFlavor, unavailableReason } = require('./stock');

// In menu order. vegan / glutenFree: a vegan or gluten-free version can be ordered.
const FLAVORS = [
  { name: 'Vanilla Sweet Cream', badge: 'Classic', vegan: true },
  { name: 'French Vanilla', badge: 'Classic' },
  { name: 'Chocolate', badge: 'Classic', vegan: true },
  { name: 'Chocolate Chip', badge: 'Classic' },
  { name: 'Strawberry', badge: 'Classic' },
  { name: 'Funfetti Cake', badge: 'Bakery Favorite' },
  { name: 'Carrot Cake', badge: 'Bakery Favorite' },
  { name: 'Mixed Berry', badge: 'Fruit Favorite' },
  { name: 'Sea Salt', badge: 'House Favorite' },
  { name: 'Butterscotch Creme Brulee', badge: 'Bakery Favorite' },
  { name: 'Apple Pie', badge: 'Bakery Favorite' },
  { name: "Campfire S'more", badge: 'Crowd Favorite' },
  { name: 'Pistachio', badge: 'Nutty Favorite' },
  { name: 'Hazelnut', badge: 'Nutty Favorite' },
  { name: 'Donut', badge: 'Bakery Favorite' },
  { name: 'Dulce de Leche', badge: 'Classic' },
  { name: 'Strawberry Rhubarb', badge: 'Fruit Favorite' },
  { name: 'Breakfast', badge: 'House Favorite' },
  { name: 'Buttered Toast', badge: 'House Favorite' },
  { name: 'Toasted Marshmallow', badge: 'Kids Favorite' },
  { name: 'Fruit Punch', badge: 'Kids Favorite' },
  { name: 'Peaches and Cream', badge: 'Bright Favorite' },
  { name: 'Chocolate Raspberry', badge: 'Crowd Favorite' },
  { name: 'Banana Cream Pie', badge: 'Bakery Favorite' },
  { name: 'Cheesecake', badge: 'Bakery Favorite' },
  { name: 'Salted Caramel', badge: 'Crowd Favorite' },
  { name: 'Maple Candied Bacon', badge: 'House Favorite' },
  { name: 'Mango Lime', badge: 'Bright Favorite' },
  { name: 'Key Lime Pie', badge: 'Bakery Favorite' },
  { name: 'Rootbeer', badge: 'Kids Favorite' },
  { name: 'Matcha', badge: 'House Favorite' },
  { name: 'Ricotta Fig', badge: 'House Favorite' },
  { name: 'Tres Leches', badge: 'Bakery Favorite' },
  { name: 'Turtle', badge: 'Candy Favorite' },
  { name: 'Pumpkin Spice', badge: 'Seasonal Favorite' },
  { name: 'Candy Cane', badge: 'Holiday Flavor' },
  { name: "Santa's Cookie", badge: 'Holiday Flavor' },
  { name: 'Reindeer Tracks', badge: 'Holiday Flavor' },
  { name: 'Chocolate Peppermint Bark', badge: 'Holiday Flavor' },
  { name: 'Ginger Snap', badge: 'Holiday Flavor' },
  { name: 'Egg Nog', badge: 'Holiday Flavor' },
  { name: 'Chocolate Graham Cracker Pretzel', badge: 'Crowd Favorite' },
  { name: 'Chocolate Chocolate Potato Chip', badge: 'House Favorite' },
  { name: 'Sweet Corn', badge: 'House Favorite' },
  { name: 'Snickerdoodle', badge: 'Bakery Favorite' },
  { name: 'Shortbread', badge: 'Bakery Favorite' },
  { name: 'Peanut Butter Cookie', badge: 'Bakery Favorite' },
  { name: 'Oatmeal Raisin', badge: 'Bakery Favorite' },
  { name: 'Lemon', badge: 'Bright Favorite' },
  { name: 'Cotton Candy', badge: 'Kids Favorite' },
  { name: 'Peanut Butter Cup', badge: 'Candy Favorite' },
  { name: 'Butter Pecan', badge: 'Classic' },
  { name: 'Creamsicle', badge: 'Citrus Favorite' },
  { name: 'Coconut', badge: 'Bright Favorite' },
  { name: 'Cardamom', badge: 'House Favorite' },
  { name: 'Honeycomb', badge: 'House Favorite' },
  { name: 'Bubblegum', badge: 'Kids Favorite' },
  { name: 'Coffee', badge: 'Cafe Favorite' },
  { name: 'Mocha', badge: 'Cafe Favorite' },
  { name: 'Cookies and Cream', badge: 'Crowd Favorite', vegan: true, glutenFree: true },
  { name: 'Cookie Dough', badge: 'Crowd Favorite' },
  { name: 'Cherry', badge: 'Fruit Favorite' },
  { name: 'Mint Chocolate Chip', badge: 'Classic' },
  { name: 'White Chocolate-Macadamia', badge: 'Bakery Favorite' },
  { name: 'Rocky Road', badge: 'Classic' },
  { name: 'Moose Tracks', badge: 'Crowd Favorite' },
  { name: 'Angel Food Cake', badge: 'Bakery Favorite' },
  { name: 'Pina Colada', badge: 'Bright Favorite' },
  { name: 'Pear Ginger', badge: 'Fruit Favorite' },
  { name: 'Blueberry Buckle', badge: 'Bakery Favorite' },
  { name: 'Coffee Cake', badge: 'Bakery Favorite' },
  { name: 'Cinnamon Roll Swirl', badge: 'Bakery Favorite' },
  { name: 'Pup Trax', badge: 'Pet Flavor' },
  { name: 'Kit Trax', badge: 'Pet Flavor' },
];

// Off the menu for now (everywhere flavors are offered).
const HIDDEN_FLAVORS = new Set(['Breakfast', 'Buttered Toast']);
// Hidden from online ordering for now.
const HIDDEN_PRODUCT_IDS = new Set(['affogato', 'drinks-floats', 'take-home-scoops']);

const PRODUCTS = [
  {
    id: 'ice-cream-sandwiches',
    name: 'Ice Cream Sandwiches',
    kind: 'pack',
    quickFilter: 'Ice Cream Sandwiches',
    description: 'Handheld ice cream sandwiches made for easy pickup and sharing.'
  },
  { id: 'affogato', name: 'Affogato', kind: 'builder', quickFilter: 'Affogato', description: 'Espresso poured over ice cream for a quick dessert-and-coffee hit.' },
  { id: 'drinks-floats', name: 'Drinks and Floats', kind: 'builder', quickFilter: 'Containers and Extras', description: 'Staple Coke products and classic floats in one quick builder.' },
  { id: 'take-home-scoops', name: 'Take Home Scoops', kind: 'builder', quickFilter: 'Prepackaged', description: 'Custom scoop packs built for freezer stock, dessert nights, and quick pickup.' },
  {
    id: 'homemade-waffle-cones',
    name: 'Waffle Cones',
    kind: 'pack',
    quickFilter: 'Cones and Toppings',
    description: 'Fresh waffle cones in packs of 6: vanilla, chocolate, or 3 of each, plain or chocolate-dipped.'
  },
  { id: 'party-box', name: 'Ice Cream Party in a Box', kind: 'builder', quickFilter: 'Party Boxes', description: 'A ready-to-serve kit with cups, toppings, and crowd-friendly portions.' },
  {
    id: 'ice-cream-cake',
    name: 'Ice Cream Cake',
    kind: 'builder',
    quickFilter: 'Cakes',
    description: 'Round cake sizes with two ice cream layers, a crunchy middle, and optional writing on top.'
  }
];

const SAUCES = ['Fudge', 'Salted Caramel', 'Peanut Butter Sauce', 'Mango Lime Couli', 'Strawberry Compote', 'Blackberry Compote', 'Peach Compote', 'Huckleberry Compote'];
const TOPPINGS = ['Rainbow Sprinkles', 'Chocolate Sprinkles', 'Cookie Crumble', 'Crushed Oreos', 'Peanuts', 'Marshmallows', 'Brownie Bits', 'Honeycomb Dust', 'Brownie Dust', 'Cookie Dust', 'Nut Dust', 'Graham Cracker Dust', 'Peanut Butter Dust', 'Cone Dust'];

const CAKE_SERVINGS = {
  '7 Inch Cake': '4 - 6 servings',
  '8 Inch Cake': '6 - 8 servings',
  '9 Inch Cake': '8 - 12 servings',
  '11 Inch Cake': '12 - 16 servings',
  '13 Inch Cake': '16 - 24 servings',
  '15 Inch Cake': '24 - 36 servings'
};
const CAKE_LAYERS = ['Vanilla', 'Chocolate', 'Strawberry', 'Cake Batter'];
const CAKE_MIDDLES = ['Crushed Oreos', 'Crushed Nilla Waffers', 'Crushed Graham Cracker'];
const CAKE_SHAPES = ['Round Cake', 'Sheet Cake'];
const CAKE_MAX_EXTRA_MIDDLE_LAYERS = 4;
const PARTY_BOX_GALLONS = { Small: 1, Medium: 2, Large: 3, 'Extra Large': 4 };
const SANDWICH_FLAVORS = ['Vanilla', 'Chocolate', 'Vanilla and Chocolate', 'Strawberry', 'Cake Batter', 'Strawberry and Cake Batter'];

// Quick filters, as on the website (seasonal.js). Holiday shows 11-15 to 12-31.
const HOLIDAY = { name: 'Holiday', showFrom: '11-15', showUntil: '12-31' };
const HOLIDAY_PRODUCT_IDS = ['ice-cream-cake', 'party-box', 'ice-cream-sandwiches'];
const HOLIDAY_FLAVORS = ['Candy Cane', "Santa's Cookie", 'Reindeer Tracks', 'Chocolate Peppermint Bark', 'Ginger Snap', 'Egg Nog', 'Vanilla Sweet Cream', 'Chocolate', 'Cookies and Cream'];
const SEASONAL_FLAVORS = ['Pumpkin Spice', 'Apple Pie', 'Maple Candied Bacon', 'Cardamom', 'Snickerdoodle', 'Ricotta Fig'];
const BUILT_IN_FILTERS = [
  HOLIDAY,
  { name: 'Seasonal' },
  { name: 'Prepackaged' },
  { name: 'Bundles' },
  { name: 'Ice Cream Sandwiches' },
  { name: 'Cakes' },
  { name: 'Cones and Toppings' },
  { name: 'Party Boxes' },
  { name: 'Affogato' },
  { name: 'Containers and Extras' }
];
const HIDDEN_ORDER_FILTERS = new Set(['Affogato', 'Containers and Extras']);

const dollars = (cents) => Math.round(cents) / 100;
const pad = (n) => String(n).padStart(2, '0');
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'filter';

// Every product on the order page, in menu order (as the website lists them).
function orderProducts() {
  const flavors = FLAVORS.filter((flavor) => !hiddenFlavor(flavor.name)).map((flavor) => {
    const tags = [];
    if (HOLIDAY_FLAVORS.includes(flavor.name)) tags.push('Holiday');
    if (SEASONAL_FLAVORS.includes(flavor.name)) tags.push('Seasonal');
    return { key: `take-home:${flavor.name}`, kind: 'take-home', quickFilter: 'Prepackaged', tags };
  });
  const products = PRODUCTS.filter((product) => !HIDDEN_PRODUCT_IDS.has(product.id)).map((product) => ({
    key: product.id,
    kind: product.id === 'ice-cream-cake' ? 'cake' : 'special',
    quickFilter: product.quickFilter,
    tags: HOLIDAY_PRODUCT_IDS.includes(product.id) ? ['Holiday'] : []
  }));
  return [...flavors, ...products];
}

function defaultLayout(products) {
  const filters = BUILT_IN_FILTERS.filter((filter) => !HIDDEN_ORDER_FILTERS.has(filter.name)).map((filter) => {
    let members = products.filter((product) => product.quickFilter === filter.name || product.tags.includes(filter.name));
    if (filter.name === 'Holiday') members = [...members.filter((p) => p.kind !== 'take-home'), ...members.filter((p) => p.kind === 'take-home')];
    return { id: slug(filter.name), ...filter, products: members.map((product) => product.key) };
  });
  return { filters, all: products.map((product) => product.key) };
}

// Same rules as client/src/components/orderLayout.js resolveLayout.
function resolveLayout(products, saved) {
  const defaults = defaultLayout(products);
  if (!saved || !Array.isArray(saved.filters)) return defaults;
  const keys = new Set(products.map((product) => product.key));
  const known = new Set(saved.known || []);
  const fresh = products.filter((product) => !known.has(product.key)).map((product) => product.key);
  const filters = saved.filters.map((filter) => {
    const kept = (filter.products || []).filter((key) => keys.has(key));
    const builtIn = defaults.filters.find((entry) => entry.name === filter.name);
    const added = builtIn ? fresh.filter((key) => builtIn.products.includes(key) && !kept.includes(key)) : [];
    return { ...filter, products: [...kept, ...added] };
  });
  const savedAll = (saved.all || []).filter((key) => keys.has(key));
  const all = [...savedAll, ...products.map((product) => product.key).filter((key) => !savedAll.includes(key))];
  return { filters, all };
}

function isShowing(filter, today) {
  if (!filter.showFrom || !filter.showUntil) return true;
  return filter.showFrom <= filter.showUntil
    ? today >= filter.showFrom && today <= filter.showUntil
    : today >= filter.showFrom || today <= filter.showUntil;
}

// The quick filters a customer sees today (in the shop's time zone), and the order of All.
function quickFilters(saved, now = new Date()) {
  const { localDay } = require('./smsSchedule');
  const day = localDay(now, 0);
  const today = `${pad(day.month)}-${pad(day.day)}`;
  const layout = resolveLayout(orderProducts(), saved);
  return {
    filters: layout.filters.filter((filter) => filter.products.length && isShowing(filter, today)).map(({ id, name, products }) => ({ id, name, products })),
    all: layout.all
  };
}

// Hidden from customers: not for sale online on its product, or (with no product) on the list above.
function hiddenFlavor(name) {
  const status = require('./flavorPrices').statusFor(name);
  return status ? !status.online : HIDDEN_FLAVORS.has(name);
}
const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

function catalog(savedLayout, now = new Date()) {
  return {
    flavors: FLAVORS.filter((flavor) => !hiddenFlavor(flavor.name)).map((flavor) => ({
      ...flavor,
      vegan: Boolean(flavor.vegan),
      glutenFree: Boolean(flavor.glutenFree),
      outOfStock: isOutOfStockFlavor(flavor.name),
      ...(isOutOfStockFlavor(flavor.name) ? { unavailableReason: capitalize(unavailableReason(flavor.name)) } : {}),
      key: `take-home:${flavor.name}`,
      // Its own sizes and prices, when its product has purchase lines.
      ...(require('./flavorPrices').sizesFor(flavor.name) ? { sizes: require('./flavorPrices').sizesFor(flavor.name).map(({ cents, ...size }) => ({ ...size, price: cents / 100 })) } : {})
    })),
    sizes: pricing.TAKE_HOME_SIZE_LIST.map((size) => ({ name: size.name, short: size.short || size.name, price: dollars(size.cents) })),
    products: PRODUCTS.filter((product) => !HIDDEN_PRODUCT_IDS.has(product.id)).map((product) => ({ ...product, key: product.id })),
    sandwiches: { flavors: SANDWICH_FLAVORS, price: dollars(pricing.FIXED_PRICES['ice-cream-sandwiches']), size: 'Package of 6', count: 6 },
    cones: {
      packs: Object.entries(pricing.WAFFLE_CONE_PACKS).map(([flavor, cents]) => ({
        flavor,
        price: dollars(cents),
        size: flavor.includes(' and ') ? 'Pack of 6 (3 of each)' : 'Pack of 6'
      }))
    },
    cake: {
      shapes: CAKE_SHAPES,
      sizes: Object.entries(pricing.CAKE_SIZES).map(([name, cents]) => ({ name, servings: CAKE_SERVINGS[name] || '', price: dollars(cents) })),
      layers: CAKE_LAYERS,
      middles: CAKE_MIDDLES,
      sauces: SAUCES,
      extraMiddleLayerPrice: dollars(pricing.CAKE_EXTRA_MIDDLE_LAYER),
      maxExtraMiddleLayers: CAKE_MAX_EXTRA_MIDDLE_LAYERS
    },
    partyBox: {
      sizes: Object.entries(pricing.PARTY_BOX_SIZES).map(([name, cents]) => ({
        name,
        gallons: PARTY_BOX_GALLONS[name],
        includedSauces: pricing.PARTY_BOX_INCLUDED[name].sauces,
        includedToppings: pricing.PARTY_BOX_INCLUDED[name].toppings,
        price: dollars(cents)
      })),
      sauces: SAUCES,
      toppings: TOPPINGS,
      extraSaucePrice: dollars(pricing.PARTY_BOX_EXTRA_SAUCE),
      extraToppingPrice: dollars(pricing.PARTY_BOX_EXTRA_TOPPING)
    },
    quickFilters: quickFilters(savedLayout, now)
  };
}

module.exports = { FLAVORS, HIDDEN_FLAVORS, HIDDEN_PRODUCT_IDS, PRODUCTS, SAUCES, TOPPINGS, CAKE_LAYERS, CAKE_MIDDLES, SANDWICH_FLAVORS, HOLIDAY_FLAVORS, SEASONAL_FLAVORS, catalog, quickFilters, orderProducts, resolveLayout };
