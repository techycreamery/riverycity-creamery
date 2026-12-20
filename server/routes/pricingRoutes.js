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

// The signed-in person's user record (territories they work in). The server
// login owner has none: the whole company.
async function whoFor(req) {
  const user = await staffUsers.users.get(req.admin.id);
  return { role: req.admin.role, territoryIds: user?.territoryIds || [] };
}
async function storesAllowed(req) {
  return pricing.storesFor(await whoFor(req));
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
    stores: storeList.map((entry) => ({ _id: entry._id, name: entry.name, territoryId: ctx.territories.find((territory) => (territory.storeIds || []).includes(entry._id))?._id || '', adjustmentPct: Number(ctx.places.get(`store:${entry._id}`)?.adjustmentPct) || 0, waiting: waiting[entry._id] || 0 })),
    allStores: ctx.stores.map((entry) => ({ _id: entry._id, name: entry.name })),
    rows,
    categories: ctx.categories,
    rounding: Object.entries(pricing.ROUNDING).map(([id, rule]) => ({ id, label: rule.label })),
    territories: ctx.territories,
    company: ctx.company,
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
// Tries a formula on products without saving it.
router.post('/pricing/preview', can('pricing.view'), handle(async (req, res) => {
  const formula = require('../lib/priceFormula');
  const problem = formula.check(req.body?.formula || '');
  if (problem) return res.json({ error: problem, rows: [] });
  const ctx = await pricing.loadContext();
  const tree = formula.parse(req.body.formula);
  const rounding = pricing.ROUNDING[req.body.rounding] ? req.body.rounding : 'none';
  const productIds = Array.isArray(req.body.productIds) && req.body.productIds.length ? req.body.productIds : null;
  const rows = [];
  for (const item of ctx.items) {
    if (productIds && !productIds.includes(item._id)) continue;
    const productCategory = ctx.productCategories.get(item.categoryId);
    for (const line of pricing.linesOf(item)) {
      const row = { product: item.name, size: line.name, cost: line.cost ?? null, typed: Number(line.price) || 0 };
      try {
        const result = formula.priceFrom(tree, pricing.variablesFor(item, line, { categoryName: productCategory?.name || '', categoryMode: productCategory?.mode || '' }));
        row.price = pricing.applyRounding(result.price, rounding);
        row.branches = result.trace.map((entry) => `line ${entry.line}: ${entry.branch}`).join(', ');
        if (row.cost != null && row.price < row.cost) row.warning = 'Below cost';
      } catch (error) {
        row.error = error.message;
      }
      rows.push(row);
      if (rows.length >= 300) break;
    }
  }
  res.json({ error: '', rows });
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

// ---- Territories, bands and adjustments ----
router.put('/pricing/company', can('territories.manage'), handle(async (req, res) => {
  res.json({ company: await pricing.setCompanyBand(req.body?.bandPct) });
}));

router.post('/pricing/territories', can('territories.manage'), handle(async (req, res) => {
  res.status(201).json({ territory: await pricing.createTerritory(req.body || {}) });
}));

// Territory owners can't change their own territory's adjustment or band.
router.patch('/pricing/territories/:id', can('territories.manage', 'pricing.formulas'), handle(async (req, res) => {
  const body = req.body || {};
  const changes = allows(req, 'territories.manage') ? body : { adjustmentPct: body.adjustmentPct };
  res.json({ territory: await pricing.updateTerritory(req.params.id, changes) });
}));

router.delete('/pricing/territories/:id', can('territories.manage'), handle(async (req, res) => {
  await pricing.removeTerritory(req.params.id);
  res.json({ ok: true });
}));

router.put('/pricing/stores/:id/adjustment', can('pricing.local'), handle(async (req, res) => {
  await checkPlace(req, `store:${req.params.id}`);
  await pricing.setStoreAdjustment(req.params.id, req.body?.adjustmentPct);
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
  if ((await storesAllowed(req)).length !== all.length) throw fail('Prices outside the band are approved by someone who works for the whole company.', 403);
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
