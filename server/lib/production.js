// Production plan: what the open orders need, what's already made (on hand),
// what's left to make, and the date each thing is first needed.
const store = require('./store');
const { UNIT_BY_ID } = require('./catalog');

const stock = store.collection('production_stock');
const settingsStore = store.collection('production_settings');
const SETTINGS_ID = 'settings';
const DEFAULT_SETTINGS = { includeUnpaid: false, picks: {} };

// Orders that still need something made. Ready, out for delivery, completed and
// cancelled orders are left out.
const NEEDS_MAKING = ['Pending', 'Awaiting Payment', 'Paid', 'In Progress'];
const SIZE_UNIT = { Pint: 'pint', Quart: 'quart', 'Half Gallon': 'half gallon' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');

// When the order is due, as "YYYY-MM-DDTHH:mm" in shop time, or '' if unknown.
// Pickup orders save that directly; delivery orders save the window as text
// ("Mon, Dec 21 • 12:00 PM - 2:00 PM"), so the date and start time are read from it.
function dueAt(order, today = new Date()) {
  if (order.fulfillmentMethod !== 'delivery') return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(order.pickupTime || '') ? order.pickupTime.slice(0, 16) : '';
  const match = String(order.deliveryWindow || '').match(/([A-Z][a-z]{2})\w*\.? (\d{1,2})(?:, (\d{4}))?\D+(\d{1,2}):(\d{2}) ?([AP]M)/i);
  if (!match) return '';
  const month = MONTHS.findIndex((name) => name.toLowerCase() === match[1].toLowerCase());
  if (month < 0) return '';
  let year = Number(match[3]) || today.getFullYear();
  // No year written: a December order for a January delivery is next year.
  if (!match[3] && month < today.getMonth() - 6) year += 1;
  let hour = Number(match[4]) % 12;
  if (/pm/i.test(match[6])) hour += 12;
  return `${year}-${pad(month + 1)}-${pad(Number(match[2]))}T${pad(hour)}:${match[5]}`;
}

// One line of the plan per thing that gets made: a flavor in a size, or another item.
function lineFor(item) {
  if (item.flavor && SIZE_UNIT[item.size]) {
    return { key: `${item.flavor}|${item.size}`, label: `${item.flavor} ${item.size}`, flavor: item.flavor, size: item.size, unit: SIZE_UNIT[item.size] };
  }
  const detail = [item.flavor, item.size].filter(Boolean).join(' · ');
  const name = String(item.name || item.productId || 'Item').trim();
  return { key: `${name}|${detail}`, label: detail ? `${name} (${detail})` : name, flavor: '', size: item.size || '', unit: '' };
}

// Paid in full: nothing left to collect.
const cents = (value) => Math.round(Number(value || 0) * 100);
const amountDue = (order) => require('./orderPayments').amountDueCents(order) / 100;

const customerName = (order) => order.customer?.fullName || [order.customer?.firstName, order.customer?.lastName].filter(Boolean).join(' ') || 'Customer';

// Which open orders are in the schedule: paid ones, plus unpaid ones when the
// setting says so, then any order staff added or left out by hand.
function scheduleOrders(orders, settings = DEFAULT_SETTINGS) {
  const picks = settings.picks || {};
  return orders
    .filter((order) => NEEDS_MAKING.includes(order.status || 'Pending'))
    .map((order) => {
      const id = String(order._id);
      const owed = amountDue(order);
      const paid = owed === 0;
      const byDefault = paid || Boolean(settings.includeUnpaid);
      const picked = typeof picks[id] === 'boolean';
      return {
        order,
        summary: {
          orderId: id,
          reference: order.reference || id.slice(-6).toUpperCase(),
          customer: customerName(order),
          due: dueAt(order),
          status: order.status || 'Pending',
          fulfillment: order.fulfillmentMethod,
          paid,
          amountDue: owed,
          total: Number(order.total) || 0,
          items: (order.items || []).map((item) => `${item.quantity || 1} × ${lineFor(item).label}`).join(', '),
          included: picked ? picks[id] : byDefault,
          byHand: picked && picks[id] !== byDefault
        }
      };
    })
    .sort((a, b) => (a.summary.due || '9999').localeCompare(b.summary.due || '9999'));
}

// stockLines: "flavor|size" -> the product size it is ({ productId, lineId, onHand,
// reorderAt, fillTo, unit }), from the products' sizes. Its count wins over the
// schedule's own, and a Low at level adds what's needed to fill stock back up.
function buildPlan(orders, stockByKey = {}, recipes = [], settings = DEFAULT_SETTINGS, stockLines = {}) {
  const candidates = scheduleOrders(orders, settings);
  const lines = new Map();
  for (const { order, summary } of candidates) {
    if (!summary.included) continue;
    const due = summary.due;
    for (const item of order.items || []) {
      const quantity = Math.max(0, Number(item.quantity) || 0);
      if (!quantity) continue;
      const base = lineFor(item);
      if (!lines.has(base.key)) lines.set(base.key, { ...base, needed: 0, dueBy: '', orders: [] });
      const line = lines.get(base.key);
      line.needed += quantity;
      if (due && (!line.dueBy || due < line.dueBy)) line.dueBy = due;
      line.orders.push({ orderId: String(order._id), reference: order.reference || String(order._id).slice(-6).toUpperCase(), customer: customerName(order), quantity, due, status: order.status, fulfillment: order.fulfillmentMethod });
    }
  }

  // Sizes kept in stock that no order needs right now still get a row when low.
  for (const [key, linked] of Object.entries(stockLines)) {
    if (lines.has(key) || linked.reorderAt == null || linked.onHand == null || linked.onHand > linked.reorderAt) continue;
    const [flavor, size] = key.split('|');
    lines.set(key, { key, label: `${flavor} ${size}`, flavor, size, unit: linked.unit || SIZE_UNIT[size] || '', needed: 0, dueBy: '', orders: [] });
  }

  const rows = [...lines.values()].map((line) => {
    const linked = stockLines[line.key];
    const onHand = Math.max(0, Number(linked?.onHand ?? stockByKey[line.key]?.onHand) || 0);
    line.orders.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
    // To make by each due date: on hand covers the earliest orders first.
    let left = onHand;
    let makeBy = '';
    for (const entry of line.orders) {
      const covered = Math.min(left, entry.quantity);
      left -= covered;
      if (covered < entry.quantity && !makeBy) makeBy = entry.due;
    }
    // After the orders, is what's left at or under Low at? Then fill it back up.
    const afterOrders = onHand - line.needed;
    const forStock = linked?.reorderAt != null && afterOrders <= linked.reorderAt ? Math.max(0, require('./inventory').fillTarget(linked) - Math.max(0, afterOrders)) : 0;
    return {
      ...line,
      onHand,
      forOrders: Math.max(0, line.needed - onHand),
      forStock,
      toMake: Math.max(0, line.needed - onHand) + forStock,
      reorderAt: linked?.reorderAt ?? null,
      fillTo: linked ? (linked.reorderAt != null ? require('./inventory').fillTarget(linked) : null) : null,
      productId: linked?.productId || '',
      lineId: linked?.lineId || '',
      makeBy,
      stockUpdatedAt: linked ? '' : stockByKey[line.key]?.updatedAt || ''
    };
  });
  rows.sort((a, b) => (a.toMake ? 0 : 1) - (b.toMake ? 0 : 1) || (a.makeBy || a.dueBy || '9999').localeCompare(b.makeBy || b.dueBy || '9999') || a.label.localeCompare(b.label));

  // Ice cream to churn, by flavor: everything left to make, in half gallons,
  // and in batches of the flavor's recipe when it has one.
  const plain = (text) => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const recipeByName = new Map(recipes.filter((recipe) => recipe.type === 'product').map((recipe) => [plain(recipe.name), recipe]));
  const flavors = new Map();
  for (const row of rows) {
    if (!row.unit || !row.toMake) continue;
    if (!flavors.has(row.flavor)) flavors.set(row.flavor, { flavor: row.flavor, ml: 0, makeBy: '', sizes: [] });
    const flavor = flavors.get(row.flavor);
    flavor.ml += row.toMake * UNIT_BY_ID[row.unit].toBase;
    flavor.sizes.push(`${row.toMake} ${row.size.toLowerCase()}${row.toMake === 1 ? '' : 's'}`);
    if (row.makeBy && (!flavor.makeBy || row.makeBy < flavor.makeBy)) flavor.makeBy = row.makeBy;
  }
  const halfGallon = UNIT_BY_ID['half gallon'].toBase;
  const batches = [...flavors.values()]
    .map((flavor) => {
      const recipe = recipeByName.get(plain(flavor.flavor));
      const yieldUnit = recipe && UNIT_BY_ID[recipe.yieldUnit];
      const batchMl = yieldUnit && yieldUnit.dimension === 'volume' ? yieldUnit.toBase * (Number(recipe.yieldQuantity) || 1) : 0;
      return {
        flavor: flavor.flavor,
        halfGallons: Math.round((flavor.ml / halfGallon) * 100) / 100,
        sizes: flavor.sizes.join(', '),
        makeBy: flavor.makeBy,
        recipeId: recipe?._id || '',
        recipeYield: recipe ? `${recipe.yieldQuantity} ${recipe.yieldUnit}` : '',
        batches: batchMl ? Math.round((flavor.ml / batchMl) * 100) / 100 : null
      };
    })
    .sort((a, b) => (a.makeBy || '9999').localeCompare(b.makeBy || '9999') || a.flavor.localeCompare(b.flavor));

  return {
    rows,
    batches,
    statuses: NEEDS_MAKING,
    includeUnpaid: Boolean(settings.includeUnpaid),
    orders: candidates.map((entry) => entry.summary)
  };
}

// The products' sizes by "flavor|size" (flavors read through recipe links, as orders are).
function stockLinesOf(items) {
  const resolve = require('./flavorLinks').resolver(items);
  const out = {};
  for (const item of items) {
    if (item.type !== 'sellable' || !item.siteFlavor) continue;
    for (const line of item.sizes || []) {
      out[`${resolve(item.siteFlavor)}|${line.name}`] = { productId: item._id, lineId: line.id, onHand: line.onHand ?? null, reorderAt: line.reorderAt ?? null, fillTo: line.fillTo ?? null, unit: line.unit };
    }
  }
  return out;
}

// Counts typed on Production for things that aren't a product size, keyed
// "flavor|size" at the home store and "<storeId>@flavor|size" at the others.
async function stockMap(storeId = '') {
  const home = await require('./storeStock').homeStoreId();
  const prefix = storeId && storeId !== home ? `${storeId}@` : '';
  return Object.fromEntries((await stock.list()).filter((entry) => (prefix ? entry._id.startsWith(prefix) : !entry._id.includes('@'))).map((entry) => [entry._id.slice(prefix.length), entry]));
}

async function setOnHand(key, onHand, by, storeId = '') {
  // A product size: counted on the product (at this store), so the two never disagree.
  const here = await require('./storeStock').at(storeId);
  const items = await here.list();
  const linked = stockLinesOf(items)[key];
  if (linked) {
    const value = Number(onHand);
    if (!Number.isFinite(value) || value < 0 || value > 100000) {
      const error = new Error('On hand must be a number from 0 up.');
      error.status = 400;
      throw error;
    }
    const item = items.find((entry) => entry._id === linked.productId);
    const before = linked.onHand;
    const clean = Math.round(value * 100) / 100;
    const sizes = item.sizes.map((line) => (line.id === linked.lineId ? { ...line, onHand: clean } : line));
    const counted = sizes.filter((line) => line.onHand != null);
    const updated = await here.save(item._id, { sizes, onHand: Math.round(counted.reduce((sum, line) => sum + line.onHand, 0) * 10000) / 10000 });
    await require('./inventory').counted(updated, updated.sizes.find((line) => line.id === linked.lineId), before, by, 'count', here.storeId);
    return { _id: key, onHand: clean, updatedBy: by };
  }
  const value = Number(onHand);
  if (!key || !Number.isFinite(value) || value < 0 || value > 100000) {
    const error = new Error('On hand must be a number from 0 up.');
    error.status = 400;
    throw error;
  }
  const clean = Math.round(value * 100) / 100;
  const id = here.home ? key : `${here.storeId}@${key}`;
  if (await stock.get(id)) return { ...(await stock.update(id, { onHand: clean, updatedBy: by })), _id: key };
  return { ...(await stock.insert({ _id: id, onHand: clean, updatedBy: by })), _id: key };
}

async function getSettings() {
  return { ...DEFAULT_SETTINGS, ...((await settingsStore.get(SETTINGS_ID)) || {}) };
}

async function saveSettings(changes) {
  if (await settingsStore.get(SETTINGS_ID)) return settingsStore.update(SETTINGS_ID, changes);
  return settingsStore.insert({ _id: SETTINGS_ID, ...DEFAULT_SETTINGS, ...changes });
}

// Paid only, or paid and unpaid. Changing it clears the by-hand picks, so the
// schedule starts again from the new rule.
async function setIncludeUnpaid(includeUnpaid) {
  return saveSettings({ includeUnpaid: Boolean(includeUnpaid), picks: {} });
}

// Add an order to the schedule (true), leave it out (false), or go back to the rule (null).
async function pickOrder(orderId, included) {
  const id = String(orderId || '').slice(0, 100);
  if (!id) {
    const error = new Error('Choose an order.');
    error.status = 400;
    throw error;
  }
  const settings = await getSettings();
  const picks = { ...(settings.picks || {}) };
  if (typeof included === 'boolean') picks[id] = included;
  else delete picks[id];
  return saveSettings({ picks });
}

module.exports = { stockLinesOf, dueAt, buildPlan, scheduleOrders, stockMap, setOnHand, getSettings, setIncludeUnpaid, pickOrder, NEEDS_MAKING };
