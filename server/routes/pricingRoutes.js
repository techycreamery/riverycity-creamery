const express = require('express');
const pricing = require('../lib/pricingEngine');
const staffUsers = require('../lib/staffUsers');
const { can, allows, actorName } = require('../lib/adminAuth');

// Back office: Pricing (lib/pricingEngine.js). Mounted at /api/admin.
const router = express.Router();

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (!error.status && !error.userFacing) console.error('Pricing error:', error);
    res.status(error.status || (error.userFacing ? 400 : 500)).json({ error: error.message });
  }
};
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

// After a price is approved, the website and checkout pick it up.
const pricesChanged = () => require('../lib/flavorPrices').reload();

// Prices can be set for the stores in the place being looked at (the switcher).
async function storesAllowed(req) {
  return req.scope.storeIds;
}
async function checkPlace(req, place) {
  const allowed = await storesAllowed(req);
  const [kind, id] = String(place || '').split(':');
  if (kind === 'store' && allowed.includes(id)) return;
  if (kind === 'territory') {
    const territory = (await pricing.listTerritories()).find((entry) => entry._id === id);
    if (territory && (territory.storeIds || []).length && territory.storeIds.every((storeId) => allowed.includes(storeId))) return;
  }
  throw fail("You can only set prices for your own territory's stores.", 403);
}

router.get('/pricing', can('pricing.view'), handle(async (req, res) => {
  if (await pricing.ensureSeeded()) await pricesChanged();
  const allowed = await storesAllowed(req);
  const ctx = await pricing.loadContext();
  const storeList = ctx.stores.filter((entry) => allowed.includes(entry._id));
  const storeId = allowed.includes(req.query.storeId) ? req.query.storeId : storeList[0]?._id;
  const rows = storeId ? await pricing.priceList({ storeId, ctx }) : [];
  const pending = (await pricing.pendingLocalPrices()).map((entry) => ({ ...entry, product: ctx.items.find((item) => item._id === entry.productId)?.name || 'Removed product', size: pricing.linesOf(ctx.items.find((item) => item._id === entry.productId) || {}).find((line) => line.id === entry.lineId)?.name || '' }));
  // Changes waiting, at every store this person can see.
  const waiting = {};
  for (const id of allowed) waiting[id] = (await pricing.priceList({ storeId: id, ctx })).filter((row) => row.status !== 'approved').length;
  res.json({
    storeId,
    stores: storeList.map((entry) => ({ _id: entry._id, name: entry.name, territoryId: ctx.territories.find((territory) => (territory.storeIds || []).includes(entry._id))?._id || '', waiting: waiting[entry._id] || 0 })),
    allStores: ctx.stores.map((entry) => ({ _id: entry._id, name: entry.name })),
    rows,
    categories: ctx.categories.map((entry) => ({ ...entry, unknownPlaces: pricing.unknownPlaces(entry.formula, ctx) })),
    rules: ctx.rules.map((entry) => ({ ...entry, unknownPlaces: pricing.unknownPlaces(entry.formula, ctx) })),
    rounding: Object.entries(pricing.ROUNDING).map(([id, rule]) => ({ id, label: rule.label })),
    territories: ctx.territories.map(({ _id, name, level, parentId, storeIds }) => ({ _id, name, level, parentId, storeIds })),
    pending,
    history: (await pricing.recentHistory(100)).filter((entry) => allowed.includes(entry.storeId)),
    products: ctx.items.map((item) => ({ _id: item._id, name: item.name, pricingCategoryId: item.pricingCategoryId || pricing.BY_HAND })),
    can: {
      local: allows(req, 'pricing.local'),
      formulas: allows(req, 'pricing.formulas'),
      approve: allows(req, 'pricing.approve'),
      territories: allows(req, 'territories.manage'),
      wholeCompany: allowed.length === ctx.stores.length
    }
  });
}));

// ---- Pricing categories (formulas) ----
// Tries a formula on products at one store, without saving it. rule: a company
// rule's id (adjust, lowest, highest); without one it's a pricing category's formula.
router.post('/pricing/preview', can('pricing.view'), handle(async (req, res) => {
  const formula = require('../lib/priceFormula');
  const body = req.body || {};
  const rule = Object.hasOwn(pricing.RULES, String(body.rule)) ? body.rule : '';
  const problem = formula.check(body.formula || '', rule ? pricing.RULES[rule].names : pricing.NAMES);
  if (problem) return res.json({ error: problem, rows: [] });
  const ctx = await pricing.loadContext();
  const allowed = await storesAllowed(req);
  const storeId = allowed.includes(body.storeId) ? body.storeId : allowed[0];
  const tree = formula.parse(body.formula);
  if (rule) ctx.parsedRules.set(rule, tree);
  const rounding = pricing.ROUNDING[body.rounding] ? body.rounding : 'none';
  const productIds = Array.isArray(body.productIds) && body.productIds.length ? body.productIds : null;
  const rows = [];
  for (const item of ctx.items) {
    if (productIds && !productIds.includes(item._id)) continue;
    for (const line of pricing.linesOf(item)) {
      if (rows.length >= 300) break;
      const values = pricing.valuesFor(ctx, storeId, item, line);
      // What each name stands for on this row, to show beside the result.
      const row = { product: item.name, size: line.name, cost: line.cost ?? null, from: Number(line.price) || 0, values };
      try {
        if (rule) {
          const priced = pricing.priceLine(ctx, storeId, item, line);
          values.base = priced.formulaPrice;
          if (rule !== 'adjust') values.suggested = priced.suggested;
          row.from = rule === 'adjust' ? priced.formulaPrice : priced.suggested;
        }
        const result = formula.priceFrom(tree, values);
        row.price = rule ? result.price : pricing.applyRounding(result.price, rounding);
        row.branches = result.trace.map((entry) => `line ${entry.line}: ${entry.branch}`).join(', ');
        if (rule === 'lowest' && row.price > row.from) row.warning = 'Above the suggested price';
        else if (rule === 'highest' && row.price < row.from) row.warning = 'Below the suggested price';
        else if (row.cost != null && row.price < row.cost) row.warning = 'Below cost';
      } catch (error) {
        row.error = error.message;
      }
      rows.push(row);
    }
  }
  res.json({ error: '', rows, unknownPlaces: pricing.unknownPlaces(body.formula, ctx) });
}));

router.post('/pricing/categories', can('pricing.formulas'), handle(async (req, res) => {
  res.status(201).json({ category: await pricing.createCategory(req.body || {}) });
}));

router.patch('/pricing/categories/:id', can('pricing.formulas'), handle(async (req, res) => {
  res.json({ category: await pricing.updateCategory(req.params.id, req.body || {}) });
}));

router.delete('/pricing/categories/:id', can('pricing.formulas'), handle(async (req, res) => {
  await pricing.removeCategory(req.params.id, await require('../lib/store').collection('catalog_items').list());
  res.json({ ok: true });
}));

// Moves products to a pricing category.
router.post('/pricing/assign', can('pricing.formulas'), handle(async (req, res) => {
  const categoryId = String(req.body?.categoryId || pricing.BY_HAND);
  if (!(await pricing.listCategories()).some((entry) => entry._id === categoryId)) throw fail('Choose a pricing category.');
  const items = require('../lib/store').collection('catalog_items');
  const ids = Array.isArray(req.body?.productIds) ? req.body.productIds.map(String) : [];
  let count = 0;
  for (const id of ids) {
    const item = await items.get(id);
    if (!item || item.type !== 'sellable') continue;
    await items.update(id, { pricingCategoryId: categoryId === pricing.BY_HAND ? '' : categoryId });
    count += 1;
  }
  res.json({ count });
}));

// ---- Company rules ----
// How far stores can move prices is set by whoever manages territories.
router.put('/pricing/rules/:id', can('pricing.formulas', 'territories.manage'), handle(async (req, res) => {
  const needs = req.params.id === 'adjust' ? 'pricing.formulas' : 'territories.manage';
  if (!allows(req, needs)) throw fail('You don’t have permission to change this formula.', 403);
  res.json({ rule: await pricing.setRule(req.params.id, req.body?.formula, actorName(req)) });
}));

// ---- Territories ----
router.post('/pricing/territories', can('territories.manage'), handle(async (req, res) => {
  res.status(201).json({ territory: await pricing.createTerritory(req.body || {}) });
}));

router.patch('/pricing/territories/:id', can('territories.manage'), handle(async (req, res) => {
  res.json({ territory: await pricing.updateTerritory(req.params.id, req.body || {}) });
}));

router.delete('/pricing/territories/:id', can('territories.manage'), handle(async (req, res) => {
  await pricing.removeTerritory(req.params.id);
  res.json({ ok: true });
}));

// ---- Local prices ----
router.put('/pricing/local', can('pricing.local'), handle(async (req, res) => {
  const body = req.body || {};
  await checkPlace(req, body.place);
  const result = await pricing.setLocalPrice({ ...body, actor: actorName(req), canApprove: allows(req, 'pricing.approve') && (await storesAllowed(req)).length === (await require('../lib/stores').list()).length });
  await pricesChanged();
  res.json(result);
}));

router.post('/pricing/local/:key/decide', can('pricing.approve'), handle(async (req, res) => {
  const all = await require('../lib/stores').list();
  if ((await storesAllowed(req)).length !== all.length) throw fail('Prices outside the allowed range are approved by someone who works for the whole company.', 403);
  const result = await pricing.decideLocalPrice(req.params.key, { approve: req.body?.approve === true, actor: actorName(req) });
  await pricesChanged();
  res.json(result);
}));

// ---- Approving ----
router.post('/pricing/approve', can('pricing.approve'), handle(async (req, res) => {
  const body = req.body || {};
  const count = await pricing.approve({
    storeIds: Array.isArray(body.storeIds) ? body.storeIds.map(String) : undefined,
    lines: Array.isArray(body.lines) ? body.lines : undefined,
    actor: actorName(req),
    reason: String(body.reason || '').slice(0, 200),
    allowedStores: await storesAllowed(req)
  });
  await pricesChanged();
  res.json({ count });
}));

module.exports = router;
