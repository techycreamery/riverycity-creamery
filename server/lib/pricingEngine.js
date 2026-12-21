// Prices, from the company down to each store.
//
//   Company     pricing categories: each has a formula (lib/priceFormula.js) that
//               works out a product's price for each of its sizes. "Set by hand"
//               just uses the price typed on the product.
//   Territory   a group of stores, with a cost-of-living adjustment (+8%) and a
//               band (±10%): how far its owners may move prices on their own.
//   Store       its own adjustment, on top of its territory's.
//
//   formula price × (1 + territory %) × (1 + store %), rounded as the category says
//     = the suggested price for that store. A territory or store can set its own
//       price instead (a local price): inside the band it applies at once; outside
//       it waits for someone who can approve prices.
//
// Approved prices: what customers are charged. When a suggestion changes (a
// formula, an adjustment, a product's typed price), it waits as a change until
// someone with "Approve prices" approves it. Every approval is kept in the history.
//
// Places are keys: 'company', 'territory:<id>', 'store:<id>'.

const store = require('./store');
const formula = require('./priceFormula');

const categories = store.collection('pricing_categories');
const territories = store.collection('territories');
const placeSettings = store.collection('price_places'); // { _id: placeKey, adjustmentPct, bandPct }
const localPrices = store.collection('local_prices');
const approved = store.collection('approved_prices');
const history = store.collection('price_history');
const meta = store.collection('pricing_meta');

const BY_HAND = 'by-hand';
const DEFAULT_BAND = 10;
const ROUNDING = {
  none: { label: 'As the formula works it out' },
  '0.05': { label: 'Nearest 5¢', step: 0.05 },
  '0.25': { label: 'Nearest 25¢', step: 0.25 },
  '0.50': { label: 'Nearest 50¢', step: 0.5 },
  end95: { label: 'Up to the next .95', end: 0.95 },
  end99: { label: 'Up to the next .99', end: 0.99 },
  end49: { label: 'Up to the next .49 or .99', ends: [0.49, 0.99] }
};

const fail = (message, status = 400) => Object.assign(new Error(message), { status, userFacing: true });
const round2 = (value) => Math.round(value * 100) / 100;
const clean = (value, max = 120) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const pct = (value, what, { min = -50, max = 100 } = {}) => {
  if (value === '' || value == null) return 0;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw fail(`${what} has to be a % between ${min} and ${max}.`);
  return Math.round(n * 100) / 100;
};

// ---- Rounding after adjustments ----
function applyRounding(price, rounding) {
  const rule = ROUNDING[rounding];
  if (!rule || rounding === 'none') return round2(price);
  if (rule.step) return round2(Math.round(price / rule.step + 1e-9) * rule.step);
  const ends = rule.ends || [rule.end];
  const options = [];
  for (const end of ends) {
    const candidate = Math.floor(price) + end;
    options.push(candidate + 1e-9 >= price ? candidate : candidate + 1);
  }
  return round2(Math.min(...options));
}

// ---- Pricing categories ----
const BUILT_IN_CATEGORY = { _id: BY_HAND, name: 'Set by hand', formula: 'price', rounding: 'none', description: 'The price typed on each product.', builtIn: true, position: 0 };

async function listCategories() {
  const saved = await categories.list();
  const custom = saved.filter((entry) => entry._id !== BY_HAND).sort((a, b) => (a.position || 0) - (b.position || 0) || a.name.localeCompare(b.name));
  return [BUILT_IN_CATEGORY, ...custom];
}

function cleanCategory(input, existing, selfId) {
  const name = clean(input.name, 40);
  if (!name) throw fail('Give the pricing category a name.');
  if (existing.some((entry) => entry._id !== selfId && entry.name.toLowerCase() === name.toLowerCase())) throw fail(`There's already a pricing category called "${name}".`);
  const text = String(input.formula ?? '').slice(0, 4000);
  const problem = formula.check(text);
  if (problem) throw fail(problem);
  const rounding = ROUNDING[input.rounding] ? input.rounding : 'none';
  return { name, formula: text, rounding, description: clean(input.description, 160) };
}

async function createCategory(input = {}) {
  const existing = await listCategories();
  return categories.insert({ ...cleanCategory(input, existing), position: existing.length });
}

async function updateCategory(id, input = {}) {
  if (id === BY_HAND) throw fail('"Set by hand" always uses the price typed on the product.');
  const current = await categories.get(id);
  if (!current) throw fail('That pricing category no longer exists.', 404);
  const merged = { ...current, ...input };
  return categories.update(id, cleanCategory(merged, await listCategories(), id));
}

async function removeCategory(id, items) {
  if (id === BY_HAND) throw fail('"Set by hand" can’t be deleted.');
  const using = items.filter((item) => item.type === 'sellable' && item.pricingCategoryId === id);
  if (using.length) throw fail(`${using.length} product${using.length === 1 ? ' uses' : 's use'} it (${using.slice(0, 3).map((item) => item.name).join(', ')}${using.length > 3 ? '…' : ''}). Move them to another pricing category first.`);
  await categories.remove(id);
}

// ---- Territories and place settings ----
async function listTerritories() {
  return (await territories.list()).sort((a, b) => a.name.localeCompare(b.name));
}

async function cleanTerritory(input, selfId) {
  const name = clean(input.name, 60);
  if (!name) throw fail('Give the territory a name.');
  const all = await listTerritories();
  if (all.some((entry) => entry._id !== selfId && entry.name.toLowerCase() === name.toLowerCase())) throw fail(`There's already a territory called "${name}".`);
  const storeIds = [...new Set((Array.isArray(input.storeIds) ? input.storeIds : []).map(String))];
  const storeList = await require('./stores').list();
  for (const id of storeIds) if (!storeList.some((entry) => entry._id === id)) throw fail('One of those stores no longer exists.');
  for (const other of all) {
    if (other._id === selfId) continue;
    const clash = storeIds.find((id) => (other.storeIds || []).includes(id));
    if (clash) throw fail(`${storeList.find((entry) => entry._id === clash)?.name || 'A store'} is already in ${other.name}. A store can be in one territory.`);
  }
  const bandPct = input.bandPct === '' || input.bandPct == null ? null : pct(input.bandPct, 'The band', { min: 0, max: 50 });
  // Where it sits in the tree of places (lib/places.js): inside another group, or under the company.
  const parentId = await require('./places').checkParent(selfId, String(input.parentId || ''));
  const level = clean(input.level, 30) || 'Territory';
  return { name, storeIds, adjustmentPct: pct(input.adjustmentPct, 'The adjustment'), bandPct, parentId, level };
}

async function createTerritory(input = {}) {
  const saved = await territories.insert(await cleanTerritory(input));
  require('./places').changed();
  return saved;
}

async function updateTerritory(id, input = {}) {
  const current = await territories.get(id);
  if (!current) throw fail('That territory no longer exists.', 404);
  const saved = await territories.update(id, await cleanTerritory({ ...current, ...input }, id));
  require('./places').changed();
  return saved;
}

async function removeTerritory(id) {
  // Groups inside it move up to its parent.
  const current = await territories.get(id);
  for (const child of (await territories.list()).filter((entry) => entry.parentId === id)) await territories.update(child._id, { parentId: current?.parentId || '' });
  const parentKey = current?.parentId ? `group:${current.parentId}` : 'company';
  await territories.remove(id);
  require('./places').changed();
  await require('./staffUsers').movePlace(`group:${id}`, parentKey);
  for (const entry of (await localPrices.list()).filter((price) => price.place === `territory:${id}`)) await localPrices.remove(entry._id);
}

async function companySettings() {
  const saved = await placeSettings.get('company');
  return { bandPct: saved?.bandPct ?? DEFAULT_BAND };
}

async function setCompanyBand(bandPct) {
  const value = pct(bandPct, 'The band', { min: 0, max: 50 });
  if (await placeSettings.get('company')) await placeSettings.update('company', { bandPct: value });
  else await placeSettings.insert({ _id: 'company', bandPct: value });
  return companySettings();
}

async function setStoreAdjustment(storeId, adjustmentPct) {
  const key = `store:${storeId}`;
  const value = pct(adjustmentPct, 'The adjustment');
  if (await placeSettings.get(key)) await placeSettings.update(key, { adjustmentPct: value });
  else await placeSettings.insert({ _id: key, adjustmentPct: value });
}

// ---- Working prices out ----

// The values a formula can use for one size of one product.
// Average cost of each size across a product category's products:
// Map "<categoryId>|<size name>" → { cost, count }. Only sizes with a cost count.
function categoryCostsOf(items) {
  const sums = new Map();
  for (const item of items) {
    if (!item.categoryId) continue;
    for (const line of linesOf(item)) {
      if (line.cost == null || !Number.isFinite(Number(line.cost))) continue;
      const key = `${item.categoryId}|${String(line.name || '').trim().toLowerCase()}`;
      const entry = sums.get(key) || { total: 0, count: 0 };
      entry.total += Number(line.cost);
      entry.count += 1;
      sums.set(key, entry);
    }
  }
  return new Map([...sums].map(([key, entry]) => [key, { cost: Math.round((entry.total / entry.count) * 10000) / 10000, count: entry.count }]));
}

function variablesFor(item, line, { categoryName = '', categoryMode = '', categoryCosts = null } = {}) {
  const { UNIT_BY_ID } = require('./catalog');
  const unit = UNIT_BY_ID[line.unit];
  const ounces = unit?.dimension === 'volume' ? round2((Number(line.quantity) * unit.toBase) / 29.5735) : unit?.dimension === 'weight' ? round2((Number(line.quantity) * unit.toBase) / 28.3495) : null;
  return {
    cost: line.cost ?? null,
    price: Number(line.price) || 0,
    size: line.name,
    quantity: Number(line.quantity) || 1,
    unit: line.unit || 'each',
    ounces,
    product: item.name,
    category: categoryName,
    tags: item.tags || [],
    madehere: categoryMode === 'made',
    categorycost: (item.categoryId && categoryCosts?.get(`${item.categoryId}|${String(line.name || '').trim().toLowerCase()}`)?.cost) ?? null,
    categorycount: (item.categoryId && categoryCosts?.get(`${item.categoryId}|${String(line.name || '').trim().toLowerCase()}`)?.count) || 0
  };
}

// The sizes a product is sold in. One without sizes sells as "Each" at its price.
function linesOf(item) {
  if (item.purchaseLines?.length) return item.purchaseLines;
  if (item.sizes?.length) return item.sizes;
  return [{ id: 'each', name: 'Each', price: Number(item.price) || 0, quantity: 1, unit: 'each', cost: item.unitCost ?? null }];
}

const priceKey = (storeId, productId, lineId) => `${storeId}|${productId}|${lineId}`;
const localKey = (place, productId, lineId) => `${place}|${productId}|${lineId}`;

// Loads everything needed to price, once.
async function loadContext() {
  const catalog = require('./catalog');
  const items = await store.collection('catalog_items').list();
  const described = catalog.describe(items).filter((item) => item.type === 'sellable');
  const [cats, terrs, places, locals, approvals, company, storeList, productCats] = await Promise.all([
    listCategories(),
    listTerritories(),
    placeSettings.list(),
    localPrices.list(),
    approved.list(),
    companySettings(),
    require('./stores').list(),
    require('./productCategories').list().catch(() => [])
  ]);
  const parsed = new Map();
  for (const cat of cats) {
    try {
      parsed.set(cat._id, formula.parse(cat.formula));
    } catch (error) {
      parsed.set(cat._id, error);
    }
  }
  return {
    items: described,
    categoryCosts: categoryCostsOf(described),
    categories: cats,
    parsed,
    territories: terrs,
    places: new Map(places.map((entry) => [entry._id, entry])),
    locals: new Map(locals.map((entry) => [entry._id, entry])),
    approved: new Map(approvals.map((entry) => [entry._id, entry])),
    company,
    stores: storeList,
    productCategories: new Map(productCats.map((entry) => [entry._id, entry]))
  };
}

const territoryOf = (ctx, storeId) => ctx.territories.find((entry) => (entry.storeIds || []).includes(storeId)) || null;
const bandFor = (ctx, territory) => (territory?.bandPct ?? null) ?? ctx.company.bandPct;

// One size of one product at one store: every step from formula to what's charged.
function priceLine(ctx, storeId, item, line) {
  const territory = territoryOf(ctx, storeId);
  const categoryId = item.pricingCategoryId && ctx.categories.some((cat) => cat._id === item.pricingCategoryId) ? item.pricingCategoryId : BY_HAND;
  const category = ctx.categories.find((cat) => cat._id === categoryId);
  const productCategory = ctx.productCategories.get(item.categoryId);
  const steps = [];
  let formulaPrice;
  let error = '';
  const tree = ctx.parsed.get(categoryId);
  try {
    if (tree instanceof Error) throw tree;
    const result = formula.priceFrom(tree, variablesFor(item, line, { categoryName: productCategory?.name || '', categoryMode: productCategory?.mode || '', categoryCosts: ctx.categoryCosts }));
    formulaPrice = result.price;
    steps.push({ label: category.name, price: formulaPrice });
  } catch (problem) {
    error = problem.message;
    formulaPrice = Number(line.price) || 0;
    steps.push({ label: 'Typed price (the formula had a problem)', price: formulaPrice });
  }
  const territoryPct = Number(territory?.adjustmentPct) || 0;
  const storePct = Number(ctx.places.get(`store:${storeId}`)?.adjustmentPct) || 0;
  let suggested = formulaPrice * (1 + territoryPct / 100) * (1 + storePct / 100);
  if (territoryPct) steps.push({ label: `${territory.name} ${territoryPct > 0 ? '+' : ''}${territoryPct}%`, price: round2(formulaPrice * (1 + territoryPct / 100)) });
  if (storePct) steps.push({ label: `Store ${storePct > 0 ? '+' : ''}${storePct}%`, price: round2(suggested) });
  suggested = applyRounding(suggested, category.rounding);
  if (category.rounding && category.rounding !== 'none') steps.push({ label: ROUNDING[category.rounding].label, price: suggested });

  const band = bandFor(ctx, territory);
  const local = ctx.locals.get(localKey(`store:${storeId}`, item._id, line.id)) || (territory ? ctx.locals.get(localKey(`territory:${territory._id}`, item._id, line.id)) : null);
  let proposed = suggested;
  if (local && local.status === 'approved') {
    proposed = local.price;
    steps.push({ label: `Local price (${local.place.startsWith('store:') ? 'store' : territory?.name || 'territory'})`, price: local.price });
  }
  const approval = ctx.approved.get(priceKey(storeId, item._id, line.id));
  const charged = approval ? approval.price : Number(line.price) || 0;
  return {
    storeId,
    productId: item._id,
    product: item.name,
    lineId: line.id,
    size: line.name,
    sold: line.active !== false,
    cost: line.cost ?? null,
    category: category.name,
    categoryId,
    formulaPrice,
    suggested,
    band,
    bandLow: round2(suggested * (1 - band / 100)),
    bandHigh: round2(suggested * (1 + band / 100)),
    local: local ? { price: local.price, place: local.place, status: local.status, setBy: local.setBy, note: local.note || '' } : null,
    proposed,
    approved: approval ? approval.price : null,
    charged,
    status: !approval ? 'new' : Math.abs(approval.price - proposed) < 0.005 ? 'approved' : 'changed',
    margin: line.cost != null && charged > 0 ? round2((charged - line.cost) / charged) : null,
    error,
    steps
  };
}

// Every line at a store (or at every store), worked out.
async function priceList({ storeId, productId, ctx: given } = {}) {
  const ctx = given || (await loadContext());
  const storeIds = storeId ? [storeId] : ctx.stores.map((entry) => entry._id);
  const rows = [];
  for (const id of storeIds) {
    for (const item of ctx.items) {
      if (productId && item._id !== productId) continue;
      for (const line of linesOf(item)) rows.push(priceLine(ctx, id, item, line));
    }
  }
  return rows;
}

// ---- Approving ----
async function writeApproval(row, actor, reason) {
  const key = priceKey(row.storeId, row.productId, row.lineId);
  const before = await approved.get(key);
  const at = new Date().toISOString();
  if (before) await approved.update(key, { price: row.proposed, approvedBy: actor, approvedAt: at });
  else await approved.insert({ _id: key, storeId: row.storeId, productId: row.productId, lineId: row.lineId, price: row.proposed, approvedBy: actor, approvedAt: at });
  if (!before || Math.abs(before.price - row.proposed) >= 0.005) {
    await history.insert({ storeId: row.storeId, productId: row.productId, lineId: row.lineId, product: row.product, size: row.size, from: before?.price ?? null, to: row.proposed, by: actor, at, reason: reason || '' });
  }
}

// Approves what's waiting. Filter by store, product or exact lines ([{ storeId, productId, lineId }]).
async function approve({ storeIds, productId, lines, actor, reason, allowedStores } = {}) {
  const rows = await priceList({ productId });
  const want = lines ? new Set(lines.map((entry) => priceKey(entry.storeId, entry.productId, entry.lineId))) : null;
  let count = 0;
  for (const row of rows) {
    if (row.status === 'approved') continue;
    if (storeIds && !storeIds.includes(row.storeId)) continue;
    if (allowedStores && !allowedStores.includes(row.storeId)) continue;
    if (want && !want.has(priceKey(row.storeId, row.productId, row.lineId))) continue;
    if (row.local && row.local.status === 'pending') continue; // approve the local price itself first
    await writeApproval(row, actor, reason);
    count += 1;
  }
  return count;
}

// First run: today's prices become the approved prices, so nothing customers pay changes.
async function ensureSeeded() {
  if (await meta.get('seeded')) return false;
  const rows = await priceList();
  for (const row of rows) {
    if (!(await approved.get(priceKey(row.storeId, row.productId, row.lineId)))) {
      await approved.insert({ _id: priceKey(row.storeId, row.productId, row.lineId), storeId: row.storeId, productId: row.productId, lineId: row.lineId, price: row.proposed, approvedBy: 'Starting prices', approvedAt: new Date().toISOString() });
    }
  }
  await meta.insert({ _id: 'seeded', at: new Date().toISOString(), count: rows.length });
  return true;
}

// ---- Local prices ----
// place: 'territory:<id>' or 'store:<id>'. price '' removes it. inBandOnly: the
// person can't approve, so a price outside the band waits for approval.
async function setLocalPrice({ place, productId, lineId, price, note, actor, canApprove }) {
  if (!/^(territory|store):[A-Za-z0-9_-]+$/.test(String(place))) throw fail('Choose a territory or store.');
  const key = localKey(place, productId, lineId);
  if (price === '' || price == null) {
    await localPrices.remove(key).catch(() => {});
    return { removed: true };
  }
  const value = Number(price);
  if (!(value >= 0) || value > 10000) throw fail('Enter a price.');
  const ctx = await loadContext();
  const item = ctx.items.find((entry) => entry._id === productId);
  if (!item) throw fail('That product no longer exists.', 404);
  const line = linesOf(item).find((entry) => entry.id === lineId);
  if (!line) throw fail('That size no longer exists.', 404);
  const [kind, id] = place.split(':');
  const storeIds = kind === 'store' ? [id] : ctx.territories.find((entry) => entry._id === id)?.storeIds || [];
  if (!storeIds.length) throw fail(kind === 'store' ? 'That store no longer exists.' : 'That territory has no stores yet.');
  // Inside the band at every store it covers?
  const outside = storeIds
    .map((storeId) => priceLine({ ...ctx, locals: new Map() }, storeId, item, line))
    .filter((row) => value < row.bandLow - 0.004 || value > row.bandHigh + 0.004);
  const status = outside.length && !canApprove ? 'pending' : 'approved';
  const entry = { place, productId, lineId, price: round2(value), status, note: clean(note, 200), setBy: actor, setAt: new Date().toISOString() };
  if (await localPrices.get(key)) await localPrices.update(key, entry);
  else await localPrices.insert({ _id: key, ...entry });
  // Inside the band: it's what customers pay straight away.
  if (status === 'approved') await approve({ productId, storeIds, lines: storeIds.map((storeId) => ({ storeId, productId, lineId })), actor, reason: outside.length ? 'Local price (approved by setter)' : 'Local price (inside the band)' });
  return { status, outsideBand: outside.length > 0, band: outside[0] ? { low: outside[0].bandLow, high: outside[0].bandHigh } : null };
}

async function decideLocalPrice(key, { approve: yes, actor }) {
  const entry = await localPrices.get(key);
  if (!entry) throw fail('That price is no longer waiting.', 404);
  if (!yes) {
    await localPrices.remove(key);
    return { removed: true };
  }
  await localPrices.update(key, { status: 'approved', approvedBy: actor, approvedAt: new Date().toISOString() });
  const [kind, id] = entry.place.split(':');
  const storeIds = kind === 'store' ? [id] : (await territories.get(id))?.storeIds || [];
  await approve({ productId: entry.productId, storeIds, lines: storeIds.map((storeId) => ({ storeId, productId: entry.productId, lineId: entry.lineId })), actor, reason: 'Local price outside the band, approved' });
  return { approved: true };
}

async function pendingLocalPrices() {
  return (await localPrices.list()).filter((entry) => entry.status === 'pending');
}

async function recentHistory(limit = 200) {
  return (await history.list()).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, limit);
}

// What customers are charged at a store, by product and size: Map(productId -> Map(lineId -> price)).
async function chargedAt(storeId) {
  const map = new Map();
  for (const entry of await approved.list()) {
    if (entry.storeId !== storeId) continue;
    if (!map.has(entry.productId)) map.set(entry.productId, new Map());
    map.get(entry.productId).set(entry.lineId, entry.price);
  }
  return map;
}

// Stores a person may set prices for: every store inside the places they work at.
async function storesFor(user) {
  const places = require('./places');
  const { nodes } = await places.load();
  const ids = new Set();
  for (const entry of require('./access').liveAssignments(user, nodes)) for (const id of places.storesUnderIn(nodes, entry.place)) ids.add(id);
  return [...ids];
}

module.exports = {
  categoryCostsOf,
  BY_HAND,
  ROUNDING,
  DEFAULT_BAND,
  applyRounding,
  listCategories,
  createCategory,
  updateCategory,
  removeCategory,
  listTerritories,
  createTerritory,
  updateTerritory,
  removeTerritory,
  companySettings,
  setCompanyBand,
  setStoreAdjustment,
  variablesFor,
  linesOf,
  loadContext,
  priceLine,
  priceList,
  approve,
  ensureSeeded,
  setLocalPrice,
  decideLocalPrice,
  pendingLocalPrices,
  recentHistory,
  chargedAt,
  storesFor,
  priceKey
};
