const flavorLinks = require('./flavorLinks');
// Products and ingredients, with recipe costing.
//
// Stored types: 'ingredient' (bought), 'product' (a recipe we make; the admin
// calls these Recipes), 'sellable' (something we sell: ice cream, merchandise,
// drinks; may use recipes and ingredients) and 'equipment'.
//
// An ingredient with supply: true is a shop supply (containers, lids, spoons,
// napkins): bought, counted and reordered like an ingredient, but listed under
// Stock > Supplies instead of with the recipe ingredients.
//
// A ingredient is bought: cost for a pack size, e.g. $14.00 per 1 gallon.
// A product is made from ingredients and/or other products (sub-products), and
// makes a yield, e.g. a batch makes 3 gallons, or a cake makes 1 each.
// Costs are worked out in each unit family's base unit: millilitres for volume,
// grams for weight, and "each" for counts.

const crypto = require('crypto');
const media = require('./media');

const UNITS = [
  { id: 'tsp', label: 'teaspoon (tsp)', dimension: 'volume', toBase: 4.92892 },
  { id: 'tbsp', label: 'tablespoon (tbsp)', dimension: 'volume', toBase: 14.7868 },
  { id: 'fl oz', label: 'fluid ounce (fl oz)', dimension: 'volume', toBase: 29.5735 },
  { id: 'cup', label: 'cup', dimension: 'volume', toBase: 236.588 },
  { id: 'pint', label: 'pint', dimension: 'volume', toBase: 473.176 },
  { id: 'quart', label: 'quart', dimension: 'volume', toBase: 946.353 },
  { id: 'half gallon', label: 'half gallon', dimension: 'volume', toBase: 1892.706 },
  { id: 'gallon', label: 'gallon', dimension: 'volume', toBase: 3785.41 },
  { id: 'ml', label: 'millilitre (ml)', dimension: 'volume', toBase: 1 },
  { id: 'l', label: 'litre (l)', dimension: 'volume', toBase: 1000 },
  { id: 'oz', label: 'ounce (oz)', dimension: 'weight', toBase: 28.3495 },
  { id: 'lb', label: 'pound (lb)', dimension: 'weight', toBase: 453.592 },
  { id: 'g', label: 'gram (g)', dimension: 'weight', toBase: 1 },
  { id: 'kg', label: 'kilogram (kg)', dimension: 'weight', toBase: 1000 },
  { id: 'each', label: 'each', dimension: 'count', toBase: 1 },
  { id: 'dozen', label: 'dozen', dimension: 'count', toBase: 12 }
];
const UNIT_BY_ID = Object.fromEntries(UNITS.map((unit) => [unit.id, unit]));
const DIMENSION_LABELS = { volume: 'Volume', weight: 'Weight', count: 'Quantity' };

const round = (value, places = 4) => Math.round(value * 10 ** places) / 10 ** places;
// Amounts may arrive as fractions ("1/8", "1 1/2") as well as numbers.
function amount(value) {
  if (typeof value === 'number') return value;
  const text = String(value ?? '').trim();
  const mixed = text.match(/^(\d+)[ -](\d+)\/(\d+)$/);
  if (mixed) return Number(mixed[3]) ? Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]) : NaN;
  const fraction = text.match(/^(\d+)\/(\d+)$/);
  if (fraction) return Number(fraction[2]) ? Number(fraction[1]) / Number(fraction[2]) : NaN;
  return text === '' ? NaN : Number(text);
}
const positive = (value) => Number.isFinite(amount(value)) && amount(value) > 0;

class CatalogError extends Error {}

// ---- Weight and volume ----
// An ingredient or a recipe can say what a weight of it measures by volume (60 g = 56 ml, or
// 1/3 cup = 250 g), so recipes can use it either way. Saved as written; used as
// grams per millilitre.
function cleanConversion(input) {
  if (!input || typeof input !== 'object') return null;
  const blank = (value) => value === '' || value == null;
  if (blank(input.amount) && blank(input.equals)) return null;
  const first = UNIT_BY_ID[input.unit];
  const second = UNIT_BY_ID[input.equalsUnit];
  if (!positive(input.amount) || !positive(input.equals)) throw new CatalogError('Enter both amounts for the weight and volume conversion (more than 0).');
  if (!first || !second) throw new CatalogError('Choose both units for the weight and volume conversion.');
  const kinds = [first.dimension, second.dimension].sort().join('+');
  if (kinds !== 'volume+weight') throw new CatalogError('A conversion needs one weight and one volume, like 60 g = 56 ml.');
  return { amount: round(amount(input.amount), 4), amountText: String(input.amount).trim().slice(0, 20), unit: first.id, equals: round(amount(input.equals), 4), equalsText: String(input.equals).trim().slice(0, 20), equalsUnit: second.id };
}

// Grams per millilitre, from an ingredient's or recipe's conversion (or null).
function gramsPerMl(item) {
  const conversion = item && (item.type === 'ingredient' || item.type === 'product') ? item.conversion : null;
  if (!conversion) return null;
  const first = UNIT_BY_ID[conversion.unit];
  const second = UNIT_BY_ID[conversion.equalsUnit];
  if (!first || !second) return null;
  // The amounts as typed ("1/3"), so a fraction isn't rounded.
  const exact = (text, saved) => (Number.isFinite(amount(text)) && amount(text) > 0 ? amount(text) : saved);
  const a = exact(conversion.amountText, conversion.amount) * first.toBase;
  const b = exact(conversion.equalsText, conversion.equals) * second.toBase;
  const ratio = first.dimension === 'weight' ? a / b : b / a;
  return ratio > 0 && Number.isFinite(ratio) ? ratio : null;
}

// The unit types a recipe line can use for an item: its own, or weight and volume
// both when it's an ingredient with a conversion.
function lineDimensions(used) {
  const own = UNIT_BY_ID[used.type === 'product' || used.type === 'sellable' ? used.yieldUnit : used.unit]?.dimension;
  if (!own) return [];
  return gramsPerMl(used) && ['weight', 'volume'].includes(own) ? ['weight', 'volume'] : [own];
}

// A line's amount in the base unit (ml, g or each) of the item it uses.
function inUsedBase(quantity, unit, used) {
  const own = UNIT_BY_ID[used.type === 'product' || used.type === 'sellable' ? used.yieldUnit : used.unit]?.dimension;
  const base = quantity * unit.toBase;
  if (unit.dimension === own) return base;
  const ratio = gramsPerMl(used);
  if (!ratio) return null;
  if (own === 'volume' && unit.dimension === 'weight') return base / ratio;
  if (own === 'weight' && unit.dimension === 'volume') return base * ratio;
  return null;
}

function checkLineUnit(used, unit) {
  const allowed = lineDimensions(used);
  if (allowed.length && !allowed.includes(unit.dimension)) {
    const own = DIMENSION_LABELS[allowed[0]].toLowerCase();
    const hint = used.type !== 'sellable' && ['weight', 'volume'].includes(allowed[0]) ? ' (or add a weight and volume conversion to it)' : '';
    throw new CatalogError(`${used.name} is measured by ${own}, so use a ${own} unit for it${hint}.`);
  }
}

const STAGES = ['published', 'testing', 'archived'];
const SELLABLE_KINDS = ['ice-cream', 'merchandise', 'drink', 'other'];

// The major food allergens (US FDA's nine). Ingredients list the ones they
// contain; recipes and products show everything their ingredients contain.
const ALLERGENS = ['Milk', 'Eggs', 'Fish', 'Shellfish', 'Tree nuts', 'Peanuts', 'Wheat', 'Soy', 'Sesame'];
function cleanAllergens(input) {
  if (input == null) return [];
  if (!Array.isArray(input)) throw new CatalogError('Allergens must be a list.');
  const unknown = input.find((name) => !ALLERGENS.includes(name));
  if (unknown) throw new CatalogError(`"${String(unknown).slice(0, 30)}" isn't one of the allergens in the list.`);
  return ALLERGENS.filter((name) => input.includes(name));
}

// Everything an item contains, from its ingredients down through sub-recipes:
// { allergens: [{ name, from: [ingredient names] }], notes: [{ from, note }] }.
// A recipe goes by its published version (its top-level components); a product
// by its recipe and anything else it uses.
function allergenMap(items) {
  const byId = new Map(items.map((item) => [item._id, item]));
  const memo = new Map();
  function of(id, visiting) {
    if (memo.has(id)) return memo.get(id);
    const item = byId.get(id);
    const found = { allergens: new Map(), notes: new Map() };
    if (!item || visiting.has(id)) return found;
    if (item.type === 'ingredient') {
      for (const name of item.allergens || []) found.allergens.set(name, new Set([item.name]));
      if (item.allergenNote) found.notes.set(item.name, item.allergenNote);
    } else if (item.type === 'product' || item.type === 'sellable') {
      visiting.add(id);
      const used = [...(item.components || []).map((line) => line.itemId), ...(item.recipeId ? [item.recipeId] : [])];
      for (const usedId of used) {
        const inner = of(usedId, visiting);
        for (const [name, from] of inner.allergens) {
          if (!found.allergens.has(name)) found.allergens.set(name, new Set());
          for (const source of from) found.allergens.get(name).add(source);
        }
        for (const [from, note] of inner.notes) found.notes.set(from, note);
      }
      visiting.delete(id);
    }
    memo.set(id, found);
    return found;
  }
  return (id) => {
    const found = of(id, new Set());
    return {
      allergens: ALLERGENS.filter((name) => found.allergens.has(name)).map((name) => ({ name, from: [...found.allergens.get(name)].sort() })),
      notes: [...found.notes].map(([from, note]) => ({ from, note })).sort((a, b) => a.from.localeCompare(b.from))
    };
  };
}

// A purchase line's picture: one of the website's size icons, or an uploaded image.
const BUILT_IN_ICONS = ['pint', 'quart', 'half-gallon'];
const MAX_PURCHASE_LINES = 100;
const cleanIcon = (value) => {
  const icon = String(value || '').trim();
  if (!icon) return '';
  if (BUILT_IN_ICONS.includes(icon)) return icon;
  if (/^(\/api\/|https:\/\/)[^\s"'<>]{1,400}$/.test(icon)) return icon;
  throw new CatalogError('That icon is not a picture we can use. Pick one of the size icons or upload an image.');
};

// Options: up to 3, like Size (S, M, L) and Color (Black, White). Each variant
// (purchase line) is one combination of their values.
const MAX_OPTIONS = 3;
const MAX_OPTION_VALUES = 30;
function cleanOptions(input) {
  if (input == null) return [];
  if (!Array.isArray(input)) throw new CatalogError('Options must be a list.');
  if (input.length > MAX_OPTIONS) throw new CatalogError(`Up to ${MAX_OPTIONS} options, like Size, Color and Style.`);
  const names = new Set();
  return input.map((option, index) => {
    const name = String(option?.name || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    if (!name) throw new CatalogError(`Option ${index + 1} needs a name, like Size or Color.`);
    if (names.has(name.toLowerCase())) throw new CatalogError(`There are two options called ${name}.`);
    names.add(name.toLowerCase());
    const seen = new Set();
    const values = (Array.isArray(option.values) ? option.values : [])
      .map((value) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, 30))
      .filter((value) => value && !seen.has(value.toLowerCase()) && seen.add(value.toLowerCase()));
    if (!values.length) throw new CatalogError(`Add at least one ${name} (like ${name.toLowerCase() === 'color' ? 'Black' : 'Small'}).`);
    if (values.length > MAX_OPTION_VALUES) throw new CatalogError(`${name} can have up to ${MAX_OPTION_VALUES} choices.`);
    return { name, values };
  });
}

// A variant's name from its option values: "Medium / Black".
const variantName = (options, values) => options.map((option) => values[option.name]).join(' / ');

// Purchase lines (variants): [{ id, name, short, price, quantity, unit, icon,
// values, sku, cost, onHand, active }].
//   recipe   the recipe it's filled with: then "quantity"/"unit" (how much of
//            the recipe one holds) are required and work out its cost.
//   options  with options, each line names one value of each, and its name is
//            made from them.
//   cost     what one costs to buy (bought-in products); blank uses the product's.
//   onHand   blank is "not counted"; active false: not sold right now.
function cleanPurchaseLines(input, recipe, options = []) {
  if (input == null) return [];
  if (!Array.isArray(input)) throw new CatalogError('Purchase lines must be a list.');
  if (input.length > MAX_PURCHASE_LINES) throw new CatalogError(`Up to ${MAX_PURCHASE_LINES} variants.`);
  const names = new Set();
  return input.map((line, index) => {
    let values = {};
    let name;
    if (options.length) {
      for (const option of options) {
        const given = String(line?.values?.[option.name] ?? '').trim();
        const match = option.values.find((value) => value.toLowerCase() === given.toLowerCase());
        if (!match) throw new CatalogError(`Variant ${index + 1} needs a ${option.name} from its list.`);
        values[option.name] = match;
      }
      name = variantName(options, values);
    } else {
      name = String(line?.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    }
    if (!name) throw new CatalogError(`Purchase line ${index + 1} needs a name, like Pint.`);
    if (names.has(name.toLowerCase())) throw new CatalogError(`There are two ${options.length ? 'variants' : 'purchase lines'} called ${name}.`);
    names.add(name.toLowerCase());
    const price = Number(line.price);
    if (line.price === '' || line.price == null || !(price >= 0)) throw new CatalogError(`Enter a price for ${name}.`);
    let quantity = 1;
    let quantityText = '1';
    let unitId = 'each';
    if (recipe || (line.unit && line.unit !== 'each') || (line.quantity !== undefined && line.quantity !== '' && String(line.quantity) !== '1')) {
      if (!positive(line.quantity)) throw new CatalogError(`Enter how much ${name} holds.`);
      const unit = UNIT_BY_ID[line.unit];
      if (!unit) throw new CatalogError(`Choose a unit for ${name}.`);
      if (recipe) checkLineUnit(recipe, unit);
      quantity = round(amount(line.quantity), 4);
      quantityText = String(line.quantity).trim().slice(0, 20);
      unitId = unit.id;
    }
    const cost = line.cost === '' || line.cost == null ? null : Number(line.cost);
    if (cost != null && !(cost >= 0)) throw new CatalogError(`Enter what ${name} costs as a number.`);
    const id = typeof line.id === 'string' && /^[a-z0-9-]{1,40}$/.test(line.id) ? line.id : crypto.randomBytes(5).toString('hex');
    const out = {
      id,
      name,
      short: String(line.short || '').trim().slice(0, 12),
      price: round(price, 2),
      quantity,
      quantityText,
      unit: unitId,
      icon: cleanIcon(line.icon),
      sku: String(line.sku || '').trim().slice(0, 60),
      cost: cost == null ? null : round(cost, 4),
      onHand: cleanOnHand(line.onHand),
      ...cleanLevels(line, name),
      active: line.active !== false
    };
    if (options.length) out.values = values;
    return out;
  });
}
const LEGACY_STAGE = { current: 'published', old: 'archived' };

// Blank means "not tracked"; otherwise a number, never below 0.
function cleanOnHand(value) {
  if (value === '' || value == null) return null;
  const number = Number(value);
  if (!Number.isFinite(number)) throw new CatalogError('Enter the amount on hand as a number.');
  return round(Math.max(0, number), 4);
}

// "Low at" (reorderAt) and "Fill to" (fillTo) stock levels: blank or a number from 0 up.
// At or under Low at, a task asks to order or make more, up to Fill to (lib/stock.js).
function cleanLevels(input, label = '') {
  const level = (value, name) => {
    if (value === '' || value == null) return null;
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) throw new CatalogError(`${name}${label ? ` for ${label}` : ''} must be a number from 0 up, or blank.`);
    return round(number, 4);
  };
  const reorderAt = level(input?.reorderAt, 'Low at');
  const fillTo = level(input?.fillTo, 'Fill to');
  if (reorderAt != null && fillTo != null && fillTo <= reorderAt) throw new CatalogError(`Fill to must be more than Low at${label ? ` for ${label}` : ''}.`);
  return { reorderAt, fillTo };
}

// Cleans what the form sends. Throws CatalogError with a message for the user.
// Where a product sells and whether it can be bought now, and the pictures the
// website uses for it.
//   onlineSale / inStoreSale  sold on the website / at the counter ("active" is
//                             either; older products only had that).
//   available                 false with unavailableReasonId (lib/unavailableReasons.js)
//                             while it can't be bought: the website shows the reason.
//   sitePhotos                pictures the website shows, in order: "asset:<path>" (a
//                             picture built into the website) or an uploaded file.
//   photoStyle                'hover' (the second shows on hover; at most two) or 'carousel'.
const SITE_ASSET = /^asset:[a-z0-9_\-/]+\.(png|jpe?g|svg|webp)$/i;
function cleanSaleSettings(input) {
  const both = input.active !== false;
  const onlineSale = input.onlineSale === undefined ? both : Boolean(input.onlineSale);
  const inStoreSale = input.inStoreSale === undefined ? both : Boolean(input.inStoreSale);
  const available = input.available !== false;
  const unavailableReasonId = available ? '' : String(input.unavailableReasonId || '').slice(0, 64);
  if (!available && !unavailableReasonId) throw new CatalogError("Choose why it's unavailable.");
  const sitePhotos = [...new Set((Array.isArray(input.sitePhotos) ? input.sitePhotos : []).map(String))]
    .filter((ref) => SITE_ASSET.test(ref) || media.FILE_PATTERN.test(ref))
    .slice(0, 12);
  const photoStyle = sitePhotos.length > 2 || input.photoStyle === 'carousel' ? 'carousel' : 'hover';
  return { onlineSale, inStoreSale, active: onlineSale || inStoreSale, available, unavailableReasonId, sitePhotos, photoStyle };
}

function cleanItem(input, existingItems = [], selfId = '') {
  const type = ['product', 'equipment', 'sellable'].includes(input.type) ? input.type : 'ingredient';
  const name = String(input.name || '').trim().slice(0, 120);
  if (!name) throw new CatalogError('Give it a name.');
  // A product for sale may share its recipe's name (Chocolate sells Chocolate);
  // names are unique among products, and among recipes, ingredients and equipment.
  const forSale = (entryType) => entryType === 'sellable';
  const clash = existingItems.find((item) => item._id !== selfId && forSale(item.type) === forSale(type) && item.name.toLowerCase() === name.toLowerCase());
  if (clash) throw new CatalogError(`There's already an item called "${clash.name}".`);

  const item = {
    type,
    name,
    category: String(input.category || '').trim().slice(0, 60),
    notes: String(input.notes || '').slice(0, 2000),
    active: input.active !== false,
    media: media.cleanList(input.media),
    // How much is in stock, in the item's own unit (its pack unit, or what a product makes).
    onHand: cleanOnHand(input.onHand),
    ...cleanLevels(input)
  };

  // Training steps: numbered, each with its own photos and videos (training by default).
  const cleanSteps = (list) =>
    (Array.isArray(list) ? list : [])
      .slice(0, 100)
      .map((step) => ({ text: String(step?.text || '').slice(0, 4000), media: media.cleanList(step?.media, { training: true }) }))
      .filter((step) => step.text.trim() || step.media.length);

  if (type === 'equipment') {
    // Tools and machines: where it is, make and model, and how to use it.
    item.onHand = null;
    item.reorderAt = null;
    item.fillTo = null;
    item.location = String(input.location || '').trim().slice(0, 120);
    item.model = String(input.model || '').trim().slice(0, 120);
    item.supplier = String(input.supplier || '').trim().slice(0, 120);
    item.supplierId = String(input.supplierId || '').slice(0, 64);
    item.steps = cleanSteps(input.steps);
    return item;
  }

  if (type === 'ingredient') {
    if (!UNIT_BY_ID[input.unit]) throw new CatalogError('Choose a unit.');
    item.supply = input.supply === true;
    item.allergens = cleanAllergens(input.allergens);
    item.allergenNote = String(input.allergenNote || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    // The cost can be left blank until it's known; anything made from it then shows "Cost incomplete".
    const noCost = input.cost === '' || input.cost == null;
    if (!noCost && !(Number(input.cost) >= 0)) throw new CatalogError('Enter what it costs.');
    if (!positive(input.quantity)) throw new CatalogError('Enter how much that cost buys (more than 0).');
    item.cost = noCost ? null : round(Number(input.cost), 4);
    item.quantity = round(amount(input.quantity), 4);
    item.unit = input.unit;
    item.conversion = cleanConversion(input.conversion);
    item.brand = String(input.brand || '').trim().slice(0, 120);
    item.supplier = String(input.supplier || '').trim().slice(0, 120);
    item.supplierId = String(input.supplierId || '').slice(0, 64);
    return item;
  }

  // Only products for sale have a price; recipes are costed, not sold.
  item.price = type === 'product' || input.price === '' || input.price == null ? null : round(Math.max(0, Number(input.price) || 0), 2);
  if (type === 'product') {
    // What a weight of it measures by volume, so other recipes can use either.
    item.conversion = cleanConversion(input.conversion);
    // The website flavor names this recipe is sold as (besides its own name).
    item.siteFlavors = flavorLinks.cleanSiteFlavors(input.siteFlavors);
    const clash = flavorLinks.linkClash(item.siteFlavors, existingItems, selfId);
    if (clash) throw new CatalogError(`"${clash.name}" is already linked to ${clash.other.name}. Remove it there first.`);
  }
  const byId = new Map(existingItems.map((entry) => [entry._id, entry]));

  if (type === 'sellable') {
    // Something we sell, priced per each. It can use recipes and ingredients (a pint
    // of Chocolate uses 1 pint of the Chocolate recipe and a pint container), have a
    // bought-in cost (a T-shirt, a can of soda), or both.
    item.kind = SELLABLE_KINDS.includes(input.kind) ? input.kind : 'other';
    // Its category (lib/productCategories.js, which also sets kind from it) and
    // tags. The old free-text category isn't used for products any more.
    item.categoryId = String(input.categoryId || '').slice(0, 64);
    // How it's priced (lib/pricingEngine.js); blank is "Set by hand".
    item.pricingCategoryId = String(input.pricingCategoryId || '').slice(0, 64);
    try {
      item.tags = require('./productCategories').cleanTags(input.tags);
    } catch (error) {
      throw new CatalogError(error.message);
    }
    item.category = '';
    item.sku = String(input.sku || '').trim().slice(0, 60);
    const noCost = input.cost === '' || input.cost == null;
    if (!noCost && !(Number(input.cost) >= 0)) throw new CatalogError('Enter what one costs to buy, or leave it blank.');
    item.cost = noCost ? null : round(Number(input.cost), 4);
    item.supplier = String(input.supplier || '').trim().slice(0, 120);
    item.supplierId = String(input.supplierId || '').slice(0, 64);
    item.components = (Array.isArray(input.components) ? input.components : [])
      .filter((component) => component && component.itemId)
      .map((component) => {
        const used = byId.get(component.itemId);
        if (!used) throw new CatalogError('One of the lines points to an item that no longer exists.');
        if (used.type === 'equipment' || used.type === 'sellable') throw new CatalogError(`${used.name} can't be used here. Choose a recipe or an ingredient.`);
        const unit = UNIT_BY_ID[component.unit];
        if (!unit) throw new CatalogError(`Choose a unit for ${used.name}.`);
        checkLineUnit(used, unit);
        if (!positive(component.quantity)) throw new CatalogError(`Enter how much ${used.name} it uses.`);
        return { itemId: used._id, quantity: round(amount(component.quantity), 4), unit: unit.id };
      });
    // Ice cream sold in sizes: the recipe it's made from, the website flavor it
    // sells as, and its purchase lines in `sizes` (Pint, Quart...), each a price and how
    // much of the recipe it holds. With lines, the website and checkout use them.
    item.siteFlavor = String(input.siteFlavor || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    item.recipeId = '';
    if (input.recipeId) {
      const recipe = byId.get(input.recipeId);
      if (!recipe || recipe.type !== 'product') throw new CatalogError('Choose a recipe from the list.');
      item.recipeId = recipe._id;
    }
    item.options = cleanOptions(input.options);
    item.sizes = cleanPurchaseLines(input.sizes, item.recipeId ? byId.get(item.recipeId) : null, item.options);
    if (item.options.length && !item.sizes.length) throw new CatalogError('Make the variants for these options (or remove the options).');
    if (item.sizes.length) item.price = item.sizes[0].price;
    // Counted per variant: the product's count is their total.
    const counted = item.sizes.filter((line) => line.onHand != null);
    if (counted.length) item.onHand = round(counted.reduce((sum, line) => sum + line.onHand, 0), 4);
    Object.assign(item, cleanSaleSettings(input));
    item.yieldQuantity = 1;
    item.yieldUnit = 'each';
    item.priceUnit = 'each';
    return item;
  }

  // Versions: each recipe keeps its versions, at most one published (the one we make),
  // plus any being tested and old ones archived. The published one (or else the first
  // testing one) is copied to the top level, which is what costing and other recipes use.
  const raw = Array.isArray(input.versions) && input.versions.length
    ? input.versions
    : [{ label: input.version, stage: input.stage || 'published', yieldQuantity: input.yieldQuantity, yieldUnit: input.yieldUnit, components: input.components, equipment: input.equipment, steps: input.steps, notes: input.notes }];
  const labels = new Set();
  item.versions = raw.slice(0, 50).map((version, index) => {
    const label = String(version.label || '').trim().slice(0, 40) || `Version ${index + 1}`;
    if (labels.has(label.toLowerCase())) throw new CatalogError(`Two versions are called "${label}". Give each version its own name.`);
    labels.add(label.toLowerCase());
    const stage = STAGES.includes(version.stage) ? version.stage : LEGACY_STAGE[version.stage] || 'testing';
    return {
      id: /^[A-Za-z0-9_-]{6,40}$/.test(String(version.id || '')) ? version.id : crypto.randomUUID(),
      label,
      stage,
      createdAt: version.createdAt || new Date().toISOString(),
      ...cleanRecipe(version, byId, selfId, label, cleanSteps)
    };
  });
  if (item.versions.filter((version) => version.stage === 'published').length > 1) throw new CatalogError('Only one version can be published at a time.');
  const main = item.versions.find((version) => version.stage === 'published') || item.versions.find((version) => version.stage === 'testing') || item.versions[0];
  Object.assign(item, {
    yieldQuantity: main.yieldQuantity,
    yieldUnit: main.yieldUnit,
    components: main.components,
    equipment: main.equipment,
    steps: main.steps,
    notes: main.notes,
    stage: main.stage,
    publishedVersionId: main.stage === 'published' ? main.id : ''
  });
  item.priceUnit = UNIT_BY_ID[input.priceUnit] && UNIT_BY_ID[input.priceUnit].dimension === UNIT_BY_ID[item.yieldUnit].dimension ? input.priceUnit : item.yieldUnit;
  return item;
}


// One version's recipe: what it makes, what goes in, the equipment and the method.
function cleanRecipe(input, byId, selfId, label, cleanSteps) {
  const where = label ? ` (${label})` : '';
  if (!UNIT_BY_ID[input.yieldUnit]) throw new CatalogError(`Choose the unit this makes${where}.`);
  if (!positive(input.yieldQuantity)) throw new CatalogError(`Enter how much this makes (more than 0)${where}.`);
  const item = {
    yieldQuantity: round(amount(input.yieldQuantity), 4),
    yieldUnit: input.yieldUnit,
    steps: cleanSteps(input.steps),
    notes: String(input.notes || '').slice(0, 4000)
  };
  // Equipment the recipe needs. Required ones must be there; the rest are nice to have.
  const seen = new Set();
  item.equipment = (Array.isArray(input.equipment) ? input.equipment : [])
    .filter((line) => line && line.itemId)
    .map((line) => {
      const tool = byId.get(line.itemId);
      if (!tool || tool.type !== 'equipment') throw new CatalogError('One of the equipment lines points to equipment that no longer exists.');
      if (seen.has(tool._id)) throw new CatalogError(`${tool.name} is listed twice in the equipment.`);
      seen.add(tool._id);
      return { itemId: tool._id, required: line.required !== false, note: String(line.note || '').trim().slice(0, 200) };
    });
  item.components = (Array.isArray(input.components) ? input.components : [])
    .filter((component) => component && component.itemId)
    .map((component) => {
      const used = byId.get(component.itemId);
      if (!used) throw new CatalogError('One of the recipe lines points to an item that no longer exists.');
      if (used.type === 'equipment') throw new CatalogError(`${used.name} is equipment. Add it under Equipment instead of the recipe.`);
      if (used.type === 'sellable') throw new CatalogError(`${used.name} is a product for sale. Recipes can only use ingredients and other recipes.`);
      if (used._id === selfId) throw new CatalogError("A product can't be made from itself.");
      const unit = UNIT_BY_ID[component.unit];
      if (!unit) throw new CatalogError(`Choose a unit for ${used.name}.`);
      checkLineUnit(used, unit);
      if (!positive(component.quantity)) throw new CatalogError(`Enter how much ${used.name} it uses.`);
      // divided: the recipe card says so, because it goes in more than once.
      return { id: component.id, itemId: used._id, quantity: round(amount(component.quantity), 4), unit: unit.id, divided: component.divided === true };
    });
  nameLines(item.components);
  // What each step uses, by ingredient line. A blank amount is all that's left of it.
  const lineById = new Map(item.components.map((line) => [line.id, line]));
  const inputSteps = (Array.isArray(input.steps) ? input.steps : []).slice(0, 100).filter((step) => String(step?.text || '').trim() || media.cleanList(step?.media, { training: true }).length);
  item.steps = item.steps.map((step, index) => {
    const seenLines = new Set();
    const uses = (Array.isArray(inputSteps[index]?.uses) ? inputSteps[index].uses : [])
      .filter((use) => lineById.has(use?.lineId) && !seenLines.has(use.lineId) && seenLines.add(use.lineId))
      .map((use) => {
        const used = byId.get(lineById.get(use.lineId).itemId);
        if (use.quantity === '' || use.quantity == null) return { lineId: use.lineId, quantity: null, unit: '' };
        if (!positive(use.quantity)) throw new CatalogError(`Step ${index + 1}: enter how much ${used.name} it uses, or leave it blank for all that's left.`);
        const unit = UNIT_BY_ID[use.unit];
        if (!unit || inUsedBase(1, unit, used) == null) throw new CatalogError(`Step ${index + 1}: choose a unit ${used.name} can be measured in.`);
        return { lineId: use.lineId, quantity: round(amount(use.quantity), 4), unit: unit.id };
      });
    return uses.length ? { ...step, uses } : step;
  });
  return item;
}

// Every ingredient line has an id its steps can point at. Lines saved before
// there were ids get l1, l2... (client/src/lib/recipeSteps.js does the same).
function nameLines(lines) {
  const taken = new Set();
  lines.forEach((line) => {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(String(line.id || '')) || taken.has(line.id)) line.id = '';
    else taken.add(line.id);
  });
  lines.forEach((line, index) => {
    if (line.id) return;
    let n = index + 1;
    while (taken.has(`l${n}`)) n += 1;
    line.id = `l${n}`;
    taken.add(line.id);
  });
}

// Every item a recipe uses, in any of its versions.
function allComponents(item) {
  const own = [item, ...(item.versions || [])].flatMap((entry) => entry.components || []);
  // A product sold in sizes uses its recipe too (so the recipe can't be deleted from under it).
  return item.recipeId ? [...own, { itemId: item.recipeId }] : own;
}
function allEquipment(item) {
  return [item, ...(item.versions || [])].flatMap((entry) => entry.equipment || []);
}

// Works out every item's cost. Returns Map(id -> { costPerBase, dimension, totalCost, lines, error }).
function computeCosts(items) {
  const byId = new Map(items.map((item) => [item._id, item]));
  const results = new Map();
  const visiting = new Set();

  function cost(id) {
    if (results.has(id)) return results.get(id);
    const item = byId.get(id);
    if (!item) return { error: 'Missing item' };
    if (visiting.has(id)) return { error: `Loop: ${item.name} ends up being made from itself` };

    let result;
    if (item.type === 'equipment') {
      result = {};
    } else if (item.type === 'ingredient') {
      const unit = UNIT_BY_ID[item.unit];
      const base = unit ? item.quantity * unit.toBase : 0;
      result = item.cost == null
        ? { error: 'No cost yet', dimension: unit?.dimension }
        : unit && base > 0
        ? { dimension: unit.dimension, costPerBase: item.cost / base, totalCost: item.cost }
        : { error: 'Missing cost or unit' };
    } else {
      visiting.add(id);
      const yieldUnit = UNIT_BY_ID[item.yieldUnit];
      const lines = [];
      let total = 0;
      let error = '';
      for (const component of item.components || []) {
        const used = cost(component.itemId);
        const unit = UNIT_BY_ID[component.unit];
        const usedItem = byId.get(component.itemId);
        let lineCost = null;
        const baseAmount = unit && usedItem ? inUsedBase(component.quantity, unit, usedItem) : null;
        if (used.error) error = error || `${usedItem ? usedItem.name : 'An item'}: ${used.error}`;
        else if (baseAmount == null) error = error || `${usedItem.name}: unit doesn't match${usedItem.type !== 'sellable' ? ' (add a weight and volume conversion to it)' : ''}`;
        else {
          lineCost = baseAmount * used.costPerBase;
          total += lineCost;
        }
        lines.push({ itemId: component.itemId, cost: lineCost === null ? null : round(lineCost, 4) });
      }
      visiting.delete(id);
      if (item.type === 'sellable') {
        // Bought-in cost plus anything it uses. Nothing at all means no cost yet.
        if (item.cost == null && !(item.components || []).length) error = error || 'No cost yet';
        else if (item.cost != null) total += item.cost;
      }
      const base = yieldUnit ? item.yieldQuantity * yieldUnit.toBase : 0;
      result = error || !base
        ? { error: error || 'Missing yield', lines, totalCost: round(total, 4) }
        : { dimension: yieldUnit.dimension, costPerBase: total / base, totalCost: round(total, 4), lines };
    }
    results.set(id, result);
    return result;
  }

  items.forEach((item) => cost(item._id));
  return results;
}

// What one item costs in a given unit, e.g. per pint.
function costIn(result, unitId) {
  const unit = UNIT_BY_ID[unitId];
  if (!result || result.error || !unit || unit.dimension !== result.dimension) return null;
  return round(result.costPerBase * unit.toBase, 4);
}

// Item plus the numbers the screen shows.
function withCosts(item, results, items) {
  const result = results.get(item._id) || {};
  const unit = item.type === 'ingredient' ? item.unit : item.yieldUnit;
  const unitCost = costIn(result, unit);
  const usedIn = items
    .filter((other) => allComponents(other).some((component) => component.itemId === item._id) || allEquipment(other).some((line) => line.itemId === item._id))
    .map((other) => ({ _id: other._id, name: other.name, required: allEquipment(other).find((line) => line.itemId === item._id)?.required }));
  if (item.type === 'equipment') return { ...item, dimension: '', unitCost: null, costError: '', usedIn };
  const out = { ...item, dimension: result.dimension || UNIT_BY_ID[unit]?.dimension || '', lineDimensions: lineDimensions(item), unitCost, costError: result.error || '', usedIn };
  if (gramsPerMl(item)) out.gramsPerMl = round(gramsPerMl(item), 4);
  if (item.type === 'sellable' && item.sizes?.length) {
    // Each purchase line costs its share of the recipe.
    const recipe = items.find((entry) => entry._id === item.recipeId);
    const recipeCost = recipe ? results.get(recipe._id) : null;
    // Filled from a recipe: its share of the recipe. Bought in: the cost typed on
    // the variant, or else the product's own cost (plus anything it uses).
    const productEach = !recipe && !result.error ? result.totalCost : null;
    let lineError = item.recipeId && !recipe ? 'No recipe chosen' : recipeCost?.error ? `${recipe.name}: ${recipeCost.error}` : '';
    out.purchaseLines = item.sizes.map((line) => {
      let cost = null;
      if (recipe) {
        const base = !lineError && UNIT_BY_ID[line.unit] ? inUsedBase(line.quantity, UNIT_BY_ID[line.unit], recipe) : null;
        cost = base == null ? null : round(base * recipeCost.costPerBase, 4);
      } else {
        cost = line.cost != null ? line.cost : productEach;
      }
      return { ...line, buyCost: line.cost ?? null, cost, margin: cost != null && line.price > 0 ? round((line.price - cost) / line.price, 4) : null };
    });
    if (!recipe && !lineError && out.purchaseLines.some((line) => line.cost == null)) lineError = item.kind === 'ice-cream' ? 'No recipe chosen' : 'No cost yet';
    out.recipeName = recipe?.name || '';
    out.costError = lineError;
    out.unitCost = out.purchaseLines[0].cost;
    out.priceUnitCost = out.unitCost;
    out.margin = out.purchaseLines[0].margin;
    out.lines = [];
    return out;
  }
  if (item.type === 'product' || item.type === 'sellable') {
    out.batchCost = result.error ? null : result.totalCost;
    out.lines = result.lines || [];
    const priceUnitCost = costIn(result, item.priceUnit || unit);
    out.priceUnitCost = priceUnitCost;
    if (item.price != null && priceUnitCost != null && item.price > 0) {
      out.margin = round((item.price - priceUnitCost) / item.price, 4);
    }
  }
  return out;
}

function describe(items) {
  const results = computeCosts(items);
  const allergensOf = allergenMap(items);
  return items.map((item) => {
    const out = withCosts(item, results, items);
    if (item.type === 'equipment') return out;
    const { allergens, notes } = allergensOf(item._id);
    return { ...out, containsAllergens: allergens, allergenNotes: notes };
  });
}

// Would saving `draft` as `id` make a product depend on itself?
function createsLoop(items, id, draft) {
  const next = items.filter((item) => item._id !== id).concat({ ...draft, _id: id });
  const result = computeCosts(next).get(id);
  return Boolean(result && result.error && result.error.includes('Loop:'));
}

module.exports = { cleanConversion, cleanLevels, cleanOptions, variantName, ALLERGENS, allergenMap, BUILT_IN_ICONS, cleanPurchaseLines, gramsPerMl, inUsedBase, lineDimensions, SELLABLE_KINDS, allComponents, allEquipment, STAGES, cleanOnHand, UNITS, UNIT_BY_ID, DIMENSION_LABELS, CatalogError, cleanItem, computeCosts, costIn, describe, createsLoop };
