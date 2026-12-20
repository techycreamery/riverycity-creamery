// Orders to suppliers ("purchase orders").
//
//   draft      filling up: anything bought in that runs low (lib/inventory.js) is
//              added to its supplier's draft, enough to fill it back up; people
//              can add, change or remove lines.
//   ordered    sent by email or API, or marked ordered after calling or using the
//              supplier's website.
//   received   what came in was added to stock (lines can arrive short).
//   cancelled
// Each store orders for itself: an order has a storeId (older orders: the home
// store), low stock fills that store's draft, and what comes in goes on its stock.
// Nothing is emailed or sent to an API unless NOTIFICATIONS_ENABLED=true.
const store = require('./store');
const suppliersLib = require('./suppliers');

const orders = store.collection('supplier_orders');
const items = store.collection('catalog_items');
const STATUSES = ['draft', 'ordered', 'received', 'cancelled'];
const SENT_BY = { email: 'Emailed', api: 'Sent by API', website: 'Ordered on their website', phone: 'Ordered by phone' };
const round = (value, places = 4) => Math.round(value * 10 ** places) / 10 ** places;
const { userError } = suppliersLib;

const ownUnit = (item) => (item.type === 'ingredient' ? item.unit : item.type === 'sellable' ? 'each' : item.yieldUnit);
const madeHere = (item) => item.type === 'product' || (item.type === 'sellable' && Boolean(item.recipeId || (item.components || []).length));
const labelOf = (item, line) => (line ? `${item.name} (${line.name})` : item.name);

// What one unit costs us (the item's own unit), or null.
function unitCostOf(item, line) {
  if (item.type === 'ingredient') return item.cost != null && item.quantity > 0 ? round(item.cost / item.quantity) : null;
  if (line && line.cost != null) return line.cost;
  return item.cost ?? null;
}

function total(order) {
  return round(order.lines.reduce((sum, line) => sum + (line.unitCost != null ? line.unitCost * line.quantity : 0), 0), 2);
}

// When an auto-send supplier's draft goes out by itself ("YYYY-MM-DDTHH:mm" shop
// time), or '' if it won't (not auto-send, held, no delivery date, no lines).
function autoSendAt(order, supplier) {
  if (!supplier?.autoSend || order.status !== 'draft' || order.hold || !order.deliveryDate || !['email', 'api'].includes(supplier.orderMethod)) return '';
  return suppliersLib.addMinutes(suppliersLib.cutoffFor(supplier, order.deliveryDate), -(supplier.autoSendMinutes ?? 60));
}

function withTotals(order, supplier) {
  const sum = total(order);
  return {
    ...order,
    total: sum,
    autoSendAt: autoSendAt(order, supplier),
    cutoffAt: supplier && order.deliveryDate ? suppliersLib.cutoffFor(supplier, order.deliveryDate) : '',
    supplier: supplier ? suppliersLib.publicView(supplier) : null,
    belowMinimum: Boolean(supplier?.minimumOrder && order.status === 'draft' && sum < supplier.minimumOrder)
  };
}

const homeStore = () => require('./storeStock').homeStoreId();
// The store an order is for.
async function storeOf(order) {
  return String(order?.storeId || '') || homeStore();
}

async function newDraft(supplier, by, storeId) {
  const next = suppliersLib.nextDelivery(supplier);
  const shop = (await require('./stores').list()).find((entry) => entry._id === storeId);
  return orders.insert({
    supplierId: supplier._id,
    supplierName: supplier.name,
    storeId,
    storeName: shop?.name || '',
    status: 'draft',
    lines: [],
    deliveryDate: next?.date || '',
    notes: '',
    createdBy: by,
    history: [{ at: new Date().toISOString(), by, text: 'Started' }]
  });
}

async function draftFor(supplierId, by = 'Low stock', storeId = '') {
  const supplier = await suppliersLib.collection.get(supplierId);
  if (!supplier) throw userError('Supplier not found.', 404);
  const home = await homeStore();
  const shop = storeId || home;
  const existing = (await orders.list()).find((order) => order.supplierId === supplierId && order.status === 'draft' && (order.storeId || home) === shop);
  return existing || newDraft(supplier, by, shop);
}

// Something bought in ran low: put enough on its supplier's draft to fill it back
// up (its Fill to, else one pack). A line someone changed by hand isn't touched.
async function addLow(item, line, low = {}, storeId = '') {
  if (!item?.supplierId || madeHere(item)) return null;
  const supplier = await suppliersLib.collection.get(item.supplierId);
  if (!supplier) return null;
  // Rounded up to 2 decimals (unit conversions leave 6552.498 g).
  const quantity = Math.ceil(round(low.toFill > 0 ? low.toFill : item.type === 'ingredient' ? item.quantity || 1 : 1) * 100) / 100;
  const draft = await draftFor(supplier._id, 'Low stock', storeId);
  const lineId = line?.id || '';
  const lines = [...draft.lines];
  const at = lines.findIndex((entry) => entry.itemId === item._id && (entry.lineId || '') === lineId);
  if (at >= 0) {
    if (lines[at].byHand || lines[at].quantity >= quantity) return draft;
    lines[at] = { ...lines[at], quantity };
  } else {
    lines.push({ itemId: item._id, lineId, name: labelOf(item, line), sku: line?.sku || item.sku || '', quantity, unit: line ? 'each' : ownUnit(item), unitCost: unitCostOf(item, line), received: 0, reason: 'Low stock', byHand: false });
  }
  return orders.update(draft._id, { lines, history: [...draft.history, { at: new Date().toISOString(), by: 'Low stock', text: `${labelOf(item, line)}: ${quantity}` }] });
}

// The lines people send from the form: [{ itemId, lineId, quantity, unitCost? }].
async function cleanLines(input, supplierId) {
  const all = await items.list();
  const seen = new Set();
  return (Array.isArray(input) ? input : []).slice(0, 200).map((entry, index) => {
    const item = all.find((candidate) => candidate._id === entry?.itemId);
    if (!item || item.type === 'equipment') throw userError(`Line ${index + 1}: choose an ingredient or product.`);
    const line = entry.lineId ? (item.sizes || []).find((size) => size.id === entry.lineId) : null;
    if (entry.lineId && !line) throw userError(`Line ${index + 1}: that size of ${item.name} no longer exists.`);
    const key = `${item._id}|${line?.id || ''}`;
    if (seen.has(key)) throw userError(`${labelOf(item, line)} is on the order twice.`);
    seen.add(key);
    const quantity = Number(entry.quantity);
    if (!(quantity > 0) || quantity > 1000000) throw userError(`Enter how much ${labelOf(item, line)} to order.`);
    const cost = entry.unitCost === '' || entry.unitCost == null ? unitCostOf(item, line) : Number(entry.unitCost);
    if (cost != null && !(cost >= 0)) throw userError(`${labelOf(item, line)}: the price must be from 0 up.`);
    return {
      itemId: item._id,
      lineId: line?.id || '',
      name: labelOf(item, line),
      sku: line?.sku || item.sku || '',
      quantity: round(quantity),
      unit: line ? 'each' : ownUnit(item),
      unitCost: cost == null ? null : round(cost),
      received: Number(entry.received) || 0,
      reason: entry.reason || 'Added',
      byHand: true,
      otherSupplier: Boolean(item.supplierId && item.supplierId !== supplierId)
    };
  });
}

async function save(id, body, by) {
  const order = await orders.get(id);
  if (!order) throw userError('Order not found.', 404);
  if (order.status !== 'draft') throw userError('Only a draft can be changed.');
  const changes = { updatedBy: by };
  if (body.lines !== undefined) {
    const previous = new Map(order.lines.map((line) => [`${line.itemId}|${line.lineId || ''}`, line]));
    changes.lines = (await cleanLines(body.lines, order.supplierId)).map((line) => {
      const before = previous.get(`${line.itemId}|${line.lineId}`);
      // A line left as the low-stock check set it stays "not by hand", so it keeps updating.
      return before && before.quantity === line.quantity && before.unitCost === line.unitCost && !before.byHand ? { ...line, byHand: false, reason: before.reason } : line;
    });
  }
  if (body.notes !== undefined) changes.notes = String(body.notes || '').slice(0, 2000);
  // Held: an auto-send supplier's draft waits for a person.
  if (body.hold !== undefined) changes.hold = Boolean(body.hold);
  if (body.deliveryDate !== undefined) {
    if (body.deliveryDate && !/^\d{4}-\d{2}-\d{2}$/.test(body.deliveryDate)) throw userError('Choose a delivery date.');
    changes.deliveryDate = body.deliveryDate || '';
  }
  return orders.update(id, changes);
}

// The order as text: for the email, and to copy into a website or read on the phone.
// shipTo: the store's name and address, when there's more than one store.
function orderText(order, supplier, shipTo = '') {
  const amount = (value) => String(round(value, 3));
  const lines = order.lines.map((line) => `- ${amount(line.quantity)} ${line.unit} ${line.name}${line.sku ? ` (SKU ${line.sku})` : ''}`);
  return [
    `Order from Steel Barrel Creamery${supplier.accountNumber ? `, account ${supplier.accountNumber}` : ''}`,
    order.deliveryDate ? `For delivery ${order.deliveryDate}` : '',
    shipTo ? `Deliver to: ${shipTo}` : '',
    '',
    ...lines,
    '',
    order.notes ? `Notes: ${order.notes}` : '',
    'Please reply to confirm. Thank you!'
  ].filter((line, index, list) => line !== '' || (list[index - 1] !== '' && index > 0)).join('\n').trim();
}

// Where a store's order is delivered ("Name, street, city"), once there's more than one store.
async function shipToFor(order) {
  const storeList = await require('./stores').list();
  if (storeList.length < 2) return '';
  const home = await homeStore();
  const shop = storeList.find((entry) => entry._id === (order.storeId || home));
  if (!shop) return '';
  const where = [shop.address?.street, [shop.address?.city, shop.address?.state].filter(Boolean).join(', ')].filter(Boolean).join(', ');
  return [shop.name, where].filter(Boolean).join(', ');
}

// Sends it (email, api) or marks it ordered (website, phone).
async function send(id, how, by) {
  const order = await orders.get(id);
  if (!order) throw userError('Order not found.', 404);
  if (order.status !== 'draft') throw userError('This order was already sent.');
  if (!order.lines.length) throw userError('Add something to order first.');
  if (!SENT_BY[how]) throw userError('Choose how it was ordered.');
  const supplier = await suppliersLib.collection.get(order.supplierId);
  if (!supplier) throw userError('Supplier not found.', 404);
  const communications = require('./communications');
  const sendingOn = process.env.NOTIFICATIONS_ENABLED === 'true';
  let sentTo = '';
  if (how === 'email') {
    sentTo = supplier.orderEmail || supplier.email;
    if (!sentTo) throw userError(`Add an order email for ${supplier.name} first.`);
    if (!sendingOn) throw userError('Sending is turned off on this server, so nothing was emailed. Copy the order, send it yourself, then mark it ordered.', 409);
    await communications.sendEmail(sentTo, `Order from Steel Barrel Creamery${order.deliveryDate ? ` for ${order.deliveryDate}` : ''}`, orderText(order, supplier, await shipToFor(order)), 'orders');
  }
  if (how === 'api') {
    const connections = require('./connections');
    const connection = (await connections.list()).find((entry) => entry._id === supplier.connectionId);
    if (!connection) throw userError(`${supplier.name}'s API connection no longer exists. Choose one on the supplier.`);
    if (!sendingOn) throw userError('Sending is turned off on this server, so nothing went to the API. Mark it ordered once you have ordered another way.', 409);
    const result = await connections.call(connection, {
      method: 'POST',
      path: supplier.apiPath || '',
      body: { account: supplier.accountNumber, deliveryDate: order.deliveryDate, notes: order.notes, reference: String(order._id), deliverTo: await shipToFor(order), lines: order.lines.map((line) => ({ sku: line.sku, name: line.name, quantity: line.quantity, unit: line.unit })) }
    });
    if (!result.ok) throw userError(`${supplier.name}'s API answered ${result.status}: ${result.preview.slice(0, 200)}`, 502);
    sentTo = connection.name || connection.baseUrl;
  }
  return orders.update(id, {
    status: 'ordered',
    sentBy: how,
    sentTo,
    orderedAt: new Date().toISOString(),
    orderedBy: by,
    history: [...order.history, { at: new Date().toISOString(), by, text: `${SENT_BY[how]}${sentTo ? ` (${sentTo})` : ''}` }]
  });
}

// What came in: [{ index, quantity }] (blank: everything still to come). Adds it to
// stock (starting to count anything that wasn't counted). Done when all is in, or `close`.
async function receive(id, received = [], by, close = false) {
  const order = await orders.get(id);
  if (!order) throw userError('Order not found.', 404);
  if (order.status !== 'ordered') throw userError(order.status === 'draft' ? 'Send it first.' : 'This order is closed.');
  const inventory = require('./inventory');
  const given = new Map((Array.isArray(received) ? received : []).map((entry) => [Number(entry.index), entry.quantity]));
  const lines = [];
  for (const [index, line] of order.lines.entries()) {
    const left = Math.max(0, round(line.quantity - (line.received || 0)));
    const raw = given.has(index) ? given.get(index) : received.length ? 0 : left;
    const quantity = raw === '' || raw == null ? 0 : Number(raw);
    if (!(quantity >= 0)) throw userError(`${line.name}: enter how much came in.`);
    if (quantity > 0) await inventory.adjust({ itemId: line.itemId, lineId: line.lineId, change: quantity, reason: 'received', by, note: `From ${order.supplierName}`, startCounting: true, storeId: await storeOf(order) });
    lines.push({ ...line, received: round((line.received || 0) + quantity) });
  }
  const done = close || lines.every((line) => line.received >= line.quantity);
  return orders.update(id, {
    lines,
    status: done ? 'received' : 'ordered',
    ...(done ? { receivedAt: new Date().toISOString(), receivedBy: by } : {}),
    history: [...order.history, { at: new Date().toISOString(), by, text: done ? 'Received' : 'Part received' }]
  });
}

async function cancel(id, by) {
  const order = await orders.get(id);
  if (!order) throw userError('Order not found.', 404);
  if (!['draft', 'ordered'].includes(order.status)) throw userError('This order is closed.');
  return orders.update(id, { status: 'cancelled', history: [...order.history, { at: new Date().toISOString(), by, text: 'Cancelled' }] });
}

// Orders for the given stores (all of them when storeIds is null).
async function list(storeIds = null) {
  const [all, supplierList, home] = await Promise.all([orders.list(), suppliersLib.collection.list(), homeStore()]);
  const byId = new Map(supplierList.map((supplier) => [supplier._id, supplier]));
  const rank = { draft: 0, ordered: 1, received: 2, cancelled: 3 };
  return all
    .map((order) => ({ ...order, storeId: order.storeId || home }))
    .filter((order) => !storeIds || storeIds.includes(order.storeId))
    .map((order) => withTotals(order, byId.get(order.supplierId)))
    .sort((a, b) => rank[a.status] - rank[b.status] || String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));
}

// ---- Auto-send ---------------------------------------------------------------
// Every few minutes: an auto-send supplier's draft goes out (email or API) once it
// is within its lead time of the cutoff. It doesn't go if it's held, empty or under
// the supplier's minimum (managers are told instead, once). A draft whose cutoff
// passed moves to the next delivery. Only when NOTIFICATIONS_ENABLED=true.
async function tellManagers(title, body, storeId = '') {
  try {
    const automation = require('./automation');
    const place = require('./places').storeKey(storeId || (await homeStore()));
    await automation.notify(await automation.recipients('managers', '', place), { type: 'trigger', title, body, link: { tab: 'Supplier orders' }, fromName: 'Supplier orders' });
  } catch (error) {
    console.error('Supplier order notice failed:', error.message);
  }
}

async function autoSendDue(now = new Date()) {
  const done = { sent: [], moved: [], held: [] };
  if (process.env.NOTIFICATIONS_ENABLED !== 'true') return done;
  const current = suppliersLib.shopNow(now);
  const supplierList = await suppliersLib.collection.list();
  for (const order of (await orders.list()).filter((entry) => entry.status === 'draft')) {
    const supplier = supplierList.find((entry) => entry._id === order.supplierId);
    const sendAt = autoSendAt(order, supplier);
    if (!sendAt || current < sendAt) continue;
    const cutoff = suppliersLib.cutoffFor(supplier, order.deliveryDate);
    const note = (text) => [...order.history, { at: new Date().toISOString(), by: 'Auto-send', text }];
    if (current >= cutoff) {
      // Missed (the server was down, or it was held back): on to the next delivery.
      const next = suppliersLib.nextDelivery(supplier, now);
      await orders.update(order._id, { deliveryDate: next?.date || '', autoNotice: '', history: note(`Missed the ${cutoff.replace('T', ' ')} cutoff${next ? `; now for ${next.label}` : ''}`) });
      await tellManagers(`${supplier.name} order missed its cutoff`, next ? `It's now for ${next.label}, going out by itself before ${next.cutoff.replace('T', ' ')}.` : 'Set a delivery date to send it.', order.storeId);
      done.moved.push(order._id);
      continue;
    }
    const why = !order.lines.length ? '' : supplier.minimumOrder && total(order) < supplier.minimumOrder ? `It's $${total(order).toFixed(2)}, under the $${supplier.minimumOrder} minimum.` : '';
    if (!order.lines.length) continue;
    if (why) {
      if (order.autoNotice !== cutoff) {
        await orders.update(order._id, { autoNotice: cutoff, history: note(`Not sent: ${why}`) });
        await tellManagers(`${supplier.name} order wasn't sent`, `${why} Add to it or send it yourself before ${cutoff.replace('T', ' ')}.`, order.storeId);
      }
      done.held.push(order._id);
      continue;
    }
    try {
      await send(order._id, supplier.orderMethod, 'Auto-send');
      await tellManagers(`${supplier.name} order sent`, `${order.lines.length} item${order.lines.length === 1 ? '' : 's'}, $${total(order).toFixed(2)}, for delivery ${order.deliveryDate}. Sent by itself before the cutoff.`, order.storeId);
      done.sent.push(order._id);
    } catch (error) {
      if (order.autoNotice !== `${cutoff}:error`) {
        await orders.update(order._id, { autoNotice: `${cutoff}:error`, history: note(`Couldn't send: ${error.message}`) });
        await tellManagers(`${supplier.name} order couldn't be sent`, `${error.message} Send it yourself before ${cutoff.replace('T', ' ')}.`, order.storeId);
      }
      done.held.push(order._id);
    }
  }
  return done;
}

function startAutoSend(everyMinutes = 5) {
  const run = () => autoSendDue()
    .then((done) => { if (done.sent.length || done.moved.length) console.log(`Supplier orders: ${done.sent.length} sent, ${done.moved.length} moved.`); })
    .catch((error) => console.error('Supplier auto-send failed:', error.message));
  setTimeout(run, 30000).unref();
  setInterval(run, everyMinutes * 60000).unref();
}

module.exports = { autoSendAt, autoSendDue, startAutoSend, STATUSES, SENT_BY, unitCostOf, total, draftFor, addLow, cleanLines, save, orderText, shipToFor, storeOf, send, receive, cancel, list, collection: orders };
