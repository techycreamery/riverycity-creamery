// Inventory: stock that keeps itself up to date. (lib/stock.js is the website's sold-out flavors.)
//
//   Sales     when an order is ready, out for delivery or completed, its items come
//             off stock (a flavor's size, a product's variant). Cancelled after
//             that, they go back.
//   Making    "Made" adds what was made and takes off what went into it: the
//             recipe's ingredients and sub-recipes (scaled), and things the product
//             itself uses (a pint container).
//   Counting  a count sets the number.
// Only things that are counted (on hand isn't blank) change. Every change is kept
// in stock_moves. Each store has its own counts (lib/storeStock.js): a sale comes
// off the order's store, a batch is made at one store, and so on; `storeId`
// blank means the home store (Missoula). Something at or under its "Low at" level fires stock.low (a
// task to order or make more); with no level, reaching 0 fires stock.out.
const store = require('./store');
const catalog = require('./catalog');
const storeStock = require('./storeStock');

const items = store.collection('catalog_items');
const moves = store.collection('stock_moves');

const TAKEN_STATUSES = ['Ready', 'Out for Delivery', 'Completed'];
const REASONS = { received: 'Received', sale: 'Sold', return: 'Back from a cancelled order', made: 'Made', used: 'Used to make', count: 'Counted', saved: 'Edited' };
const round = (value) => Math.round(value * 10000) / 10000;
const plain = (text) => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();

class StockError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const ownUnit = (item) => (item.type === 'ingredient' ? item.unit : item.type === 'sellable' ? 'each' : item.yieldUnit);
const labelOf = (item, line) => (line ? `${item.name} (${line.name})` : item.name);

// What to fill a low thing back up to: its Fill to, else twice its Low at (at least 1 more).
function fillTarget(levels) {
  if (levels.fillTo != null && levels.fillTo > (levels.reorderAt ?? -1)) return levels.fillTo;
  return Math.max((levels.reorderAt || 0) * 2, (levels.reorderAt || 0) + 1);
}

// Is this (item, or one of its sizes) low? { onHand, reorderAt, fillTo, toFill } or null.
function lowness(item, line) {
  const source = line || item;
  if (source.onHand == null) return null;
  if (source.reorderAt != null) {
    if (source.onHand > source.reorderAt) return null;
  } else if (source.onHand > 0) return null;
  const fillTo = source.reorderAt != null ? fillTarget(source) : null;
  return { onHand: source.onHand, reorderAt: source.reorderAt ?? null, fillTo, toFill: fillTo != null ? round(fillTo - source.onHand) : null };
}

// Everything that's low now, for the Stock screen.
function lowList(list) {
  const out = [];
  for (const item of list) {
    if (item.type === 'equipment') continue;
    const lines = item.type === 'sellable' && (item.sizes || []).some((line) => line.onHand != null) ? item.sizes : null;
    for (const line of lines || [null]) {
      const low = lowness(item, line);
      if (!low) continue;
      out.push({ itemId: item._id, lineId: line?.id || '', name: labelOf(item, line), type: item.type, unit: line ? 'each' : ownUnit(item), made: madeHere(item), supplierId: item.supplierId || '', ...low });
    }
  }
  return out.sort((a, b) => (a.onHand === 0 ? 0 : 1) - (b.onHand === 0 ? 0 : 1) || a.name.localeCompare(b.name));
}

const madeHere = (item) => item.type === 'product' || (item.type === 'sellable' && Boolean(item.recipeId || (item.components || []).length));

// Fires the task rules for something that just went low (a failure never breaks the change).
async function alertIfLow(item, line, before, storeId = '') {
  const low = lowness(item, line);
  if (!low) return null;
  const source = line || item;
  // Only when it crosses the line, or runs out. (A count passes no `before`, so a
  // count that's still low asks again; an open task for it isn't duplicated.)
  const threshold = source.reorderAt ?? 0;
  if (before != null && before <= threshold && !(low.onHand === 0 && before > 0)) return null;
  try {
    // Bought in: onto its supplier's draft order.
    let draft = null;
    try {
      draft = await require('./supplierOrders').addLow(item, line, low, storeId);
    } catch (error) {
      console.error('Could not add to the supplier order:', error.message);
    }
    const saved = item.supplierId ? await store.collection('suppliers').get(item.supplierId) : null;
    const supplier = saved ? require('./suppliers').publicView(saved) : null;
    const automation = require('./automation');
    const event = source.reorderAt != null ? 'stock.low' : 'stock.out';
    const created = await automation.fire(event, { item: line ? { ...item, name: labelOf(item, line), lineId: line.id, onHand: line.onHand } : item, supplier, low, made: madeHere(item), draft, storeId: storeId || (await storeStock.homeStoreId()) });
    return created[0] || null;
  } catch (error) {
    console.error('Low stock check failed:', error.message);
    return null;
  }
}

async function record(entry) {
  try {
    await moves.insert({ at: new Date().toISOString(), ...entry });
  } catch (error) {
    console.error('Could not record a stock change:', error.message);
  }
}

// Changes how many there are by `change` (in the thing's own unit). Not counted
// (blank) stays blank unless `startCounting`. Returns { item, before, after } or null.
async function adjust({ itemId, lineId = '', change, reason, by = 'Staff', orderId = '', orderRef = '', note = '', startCounting = false, storeId = '' }) {
  // Unit conversions leave dust (8 pints is 0.99999 gallon): 3 decimals is plenty.
  change = Math.round(change * 1000) / 1000;
  const here = await storeStock.at(storeId);
  storeId = here.storeId;
  const item = await here.get(itemId);
  if (!item || !Number.isFinite(change) || change === 0) return null;
  let before;
  let after;
  let line = null;
  if (lineId) {
    const sizes = (item.sizes || []).map((entry) => {
      if (entry.id !== lineId) return entry;
      if (entry.onHand == null && !startCounting) return entry;
      before = entry.onHand ?? 0;
      after = Math.max(0, round(before + change));
      line = { ...entry, onHand: after };
      return line;
    });
    if (!line) return null;
    const counted = sizes.filter((entry) => entry.onHand != null);
    const total = round(counted.reduce((sum, entry) => sum + entry.onHand, 0));
    const updated = await here.save(itemId, { sizes, onHand: total });
    await record({ itemId, lineId, name: labelOf(item, line), unit: 'each', change: round(after - before), onHand: after, reason, by, orderId, orderRef, note, storeId });
    await alertIfLow(updated, line, before, storeId);
    return { item: updated, before, after };
  }
  if (item.onHand == null && !startCounting) return null;
  before = item.onHand ?? 0;
  after = Math.max(0, round(before + change));
  const updated = await here.save(itemId, { onHand: after });
  await record({ itemId, lineId: '', name: item.name, unit: ownUnit(item), change: round(after - before), onHand: after, reason, by, orderId, orderRef, note, storeId });
  await alertIfLow(updated, null, before, storeId);
  return { item: updated, before, after };
}

// A count (or a typed number) replaces what was there.
async function counted(item, line, before, by, reason = 'count', storeId = '') {
  const after = line ? line.onHand : item.onHand;
  if (after == null) return null;
  storeId = storeId || (await storeStock.homeStoreId());
  if (before !== after) await record({ itemId: item._id, lineId: line?.id || '', name: labelOf(item, line), unit: line ? 'each' : ownUnit(item), change: before == null ? null : round(after - before), onHand: after, reason, by, storeId });
  return alertIfLow(item, line, null, storeId);
}

// --- Orders -------------------------------------------------------------------

// The product and size an order line is, or null. Matches the product's website
// flavor (or its name) to the line's flavor, else the flavor's linked recipe
// (Production's "Sold on the website as") to the product made from it; then the
// size by name. `all` is every catalog item (for the recipe links).
function matchLine(products, orderItem, all = products) {
  const wanted = [orderItem.flavor, orderItem.name].filter(Boolean).map(plain);
  const sellable = products.filter((item) => item.type === 'sellable');
  const recipe = orderItem.flavor ? require('./flavorLinks').resolver(all).recipeFor(orderItem.flavor) : null;
  const product =
    sellable.find((item) => item.siteFlavor && wanted.includes(plain(item.siteFlavor))) ||
    sellable.find((item) => wanted.includes(plain(item.name))) ||
    (recipe ? sellable.find((item) => item.recipeId === recipe._id && (item.sizes || []).length) : null);
  if (!product) return null;
  const sizes = product.sizes || [];
  const line = orderItem.size ? sizes.find((entry) => plain(entry.name) === plain(orderItem.size)) : sizes.length === 1 ? sizes[0] : null;
  if (sizes.length && !line) return null;
  return { product, line };
}

// Takes an order's items off stock (once). Returns what was taken.
async function takeForOrder(order, by = 'Order') {
  if (!order || order.stockTakenAt) return [];
  // From the order's store (older orders: the home store).
  const storeId = String(order.storeId || '') || (await storeStock.homeStoreId());
  const all = await items.list();
  const products = all.filter((item) => item.type === 'sellable');
  const taken = [];
  const ref = order.reference || String(order._id).slice(-6).toUpperCase();
  for (const orderItem of order.items || []) {
    const quantity = Math.max(0, Number(orderItem.quantity) || 0);
    const match = quantity && matchLine(products, orderItem, all);
    if (!match) continue;
    const result = await adjust({ itemId: match.product._id, lineId: match.line?.id || '', change: -quantity, reason: 'sale', by, orderId: String(order._id), orderRef: ref, storeId });
    if (result) taken.push({ itemId: match.product._id, lineId: match.line?.id || '', quantity: round(result.before - result.after), storeId });
  }
  await require('./orders').update(String(order._id), { stockTakenAt: new Date(), stockTaken: taken });
  return taken;
}

// Puts a cancelled order's items back.
async function returnForOrder(order, by = 'Order') {
  if (!order?.stockTakenAt) return;
  const ref = order.reference || String(order._id).slice(-6).toUpperCase();
  for (const entry of order.stockTaken || []) {
    if (entry.quantity > 0) await adjust({ itemId: entry.itemId, lineId: entry.lineId, change: entry.quantity, reason: 'return', by, orderId: String(order._id), orderRef: ref, storeId: entry.storeId || order.storeId || '' });
  }
  await require('./orders').update(String(order._id), { stockTakenAt: null, stockTaken: [] });
}

// Called when an order's status changes.
async function onOrderStatus(order, previousStatus, by) {
  try {
    if (TAKEN_STATUSES.includes(order.status) && !order.stockTakenAt) await takeForOrder(order, by);
    else if (order.status === 'Cancelled' && order.stockTakenAt) await returnForOrder(order, by);
  } catch (error) {
    console.error('Stock update for an order failed:', error.message);
  }
}

// --- Making -------------------------------------------------------------------

// What `amount` of `item` (in `unit`) uses, scaled from its recipe, and takes it
// off stock. Recipes that aren't counted are followed down to what they use.
async function useComponents(item, scale, all, context, depth = 0) {
  if (depth > 8) return;
  for (const component of item.components || []) {
    const used = all.find((entry) => entry._id === component.itemId);
    const unit = catalog.UNIT_BY_ID[component.unit];
    if (!used || !unit) continue;
    const quantity = component.quantity * scale;
    if (used.onHand == null && used.type === 'product') {
      const base = catalog.inUsedBase(quantity, unit, used);
      const yieldBase = used.yieldQuantity * (catalog.UNIT_BY_ID[used.yieldUnit]?.toBase || 0);
      if (base != null && yieldBase) await useComponents(used, base / yieldBase, all, context, depth + 1);
      continue;
    }
    const base = catalog.inUsedBase(quantity, unit, used);
    const own = catalog.UNIT_BY_ID[ownUnit(used)];
    if (base == null || !own) continue;
    await adjust({ itemId: used._id, change: -(base / own.toBase), reason: 'used', by: context.by, note: context.note, storeId: context.storeId });
  }
}

// Made `count` of a product (or one of its sizes), or `quantity` of a recipe in
// its own yield unit. Adds it (starting to count it) and takes off what went in.
async function made({ itemId, lineId = '', count, by = 'Staff', storeId = '' }) {
  const here = await storeStock.at(storeId);
  storeId = here.storeId;
  const all = await here.list();
  const item = all.find((entry) => entry._id === itemId);
  if (!item || !['product', 'sellable'].includes(item.type)) throw new StockError('Choose a recipe or product.', 404);
  const amount = Number(count);
  if (!(amount > 0) || amount > 100000) throw new StockError('Enter how many were made.');
  const line = lineId ? (item.sizes || []).find((entry) => entry.id === lineId) : null;
  if (lineId && !line) throw new StockError('That size no longer exists.', 404);
  const note = `Made ${round(amount)} ${line ? line.name : ownUnit(item)} of ${item.name}`;
  const context = { by, note, storeId };
  if (item.type === 'product') {
    const yieldBase = item.yieldQuantity * (catalog.UNIT_BY_ID[item.yieldUnit]?.toBase || 0);
    const madeBase = amount * (catalog.UNIT_BY_ID[item.yieldUnit]?.toBase || 0);
    if (yieldBase) await useComponents(item, madeBase / yieldBase, all, context);
  } else {
    // Its recipe, by how much each size holds, then what the product itself uses.
    const recipe = item.recipeId ? all.find((entry) => entry._id === item.recipeId) : null;
    if (recipe && line) {
      const base = catalog.inUsedBase(line.quantity * amount, catalog.UNIT_BY_ID[line.unit], recipe);
      const yieldBase = recipe.yieldQuantity * (catalog.UNIT_BY_ID[recipe.yieldUnit]?.toBase || 0);
      if (recipe.onHand != null && base != null) {
        const own = catalog.UNIT_BY_ID[recipe.yieldUnit];
        await adjust({ itemId: recipe._id, change: -(base / own.toBase), reason: 'used', by, note, storeId });
      } else if (base != null && yieldBase) await useComponents(recipe, base / yieldBase, all, context);
    }
    await useComponents(item, amount, all, context);
  }
  const result = await adjust({ itemId, lineId, change: amount, reason: 'made', by, note, startCounting: true, storeId });
  return result.item;
}

// Recent changes, newest first (optionally for one item), at one store or at
// several (storeIds; changes from before stores were recorded are the home store's).
async function history({ itemId = '', limit = 200, storeIds = null } = {}) {
  const home = await storeStock.homeStoreId();
  const list = (await moves.list()).filter((entry) => (!itemId || entry.itemId === itemId) && (!storeIds || storeIds.includes(entry.storeId || home)));
  list.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return list.slice(0, limit).map((entry) => ({ ...entry, reasonLabel: REASONS[entry.reason] || entry.reason }));
}

module.exports = { TAKEN_STATUSES, REASONS, StockError, fillTarget, lowness, lowList, matchLine, adjust, counted, takeForOrder, returnForOrder, onOrderStatus, made, history, alertIfLow };
