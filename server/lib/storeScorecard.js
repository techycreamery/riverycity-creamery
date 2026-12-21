// Reports → Sales → Compare stores: one row per store (or per group directly
// inside the place being looked at), side by side.
//
// For the period: sales (order totals less refunds, cancelled orders left out),
// the same-length period before and the change, orders, average order, how many
// were delivery, and what was ordered from suppliers. Right now: open orders and
// how many items are low on stock.
const orders = require('./orders');
const places = require('./places');
const salesReport = require('./salesReport');

const round = (value) => Math.round(Number(value || 0) * 100) / 100;
const DAY = 86400000;
const addDays = (day, count) => new Date(Date.parse(`${day}T12:00:00Z`) + count * DAY).toISOString().slice(0, 10);
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY) + 1;
const validDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`));
const netSales = (order) => Math.max(0, round(Number(order.total || 0) - Number(order.refundedAmount || 0)));

function blank() {
  return { sales: 0, previousSales: 0, orders: 0, delivery: 0, openOrders: 0, lowItems: 0, outItems: 0, supplierSpend: 0 };
}

function finish(row) {
  return {
    ...row,
    sales: round(row.sales),
    previousSales: round(row.previousSales),
    supplierSpend: round(row.supplierSpend),
    averageOrder: row.orders ? round(row.sales / row.orders) : 0,
    change: row.previousSales ? round(((row.sales - row.previousSales) / row.previousSales) * 100) : null,
    deliveryShare: row.orders ? Math.round((row.delivery / row.orders) * 100) : 0
  };
}

// { from, to, previousFrom, previousTo, byGroup: [...], byStore: [...], total }.
// storeIds: the stores the person may see; place: the place being looked at.
async function report({ from, to, storeIds, place } = {}, given = {}) {
  const today = salesReport.localDay(new Date());
  const end = validDay(to) ? to : today;
  const start = validDay(from) ? from : addDays(end, -29);
  if (start > end) throw Object.assign(new Error('The start date is after the end date.'), { status: 400 });
  const length = daysBetween(start, end);
  const previousTo = addDays(start, -1);
  const previousFrom = addDays(start, -length);

  const { nodes, defaultStoreId } = await places.load();
  const storeOf = (record) => places.storeOfRecord(record, defaultStoreId);
  const shown = new Set(storeIds);
  const perStore = new Map([...shown].map((id) => [id, blank()]));
  const row = (record) => perStore.get(storeOf(record));

  for (const order of given.orders || (await orders.list())) {
    const target = row(order);
    if (!target) continue;
    if (orders.OPEN_STATUSES.includes(order.status || 'Pending')) target.openOrders += 1;
    if (order.status === 'Cancelled' || !order.createdAt) continue;
    const day = salesReport.localDay(order.createdAt);
    if (day >= start && day <= end) {
      target.sales += netSales(order);
      target.orders += 1;
      if (order.fulfillmentMethod === 'delivery') target.delivery += 1;
    } else if (day >= previousFrom && day <= previousTo) {
      target.previousSales += netSales(order);
    }
  }

  const supplierOrders = require('./supplierOrders');
  for (const order of given.supplierOrders || (await supplierOrders.list())) {
    if (!['ordered', 'received'].includes(order.status) || !order.orderedAt) continue;
    const target = row(order);
    const day = salesReport.localDay(order.orderedAt);
    if (target && day >= start && day <= end) target.supplierSpend += supplierOrders.total(order);
  }

  const inventory = require('./inventory');
  const storeStock = require('./storeStock');
  for (const [id, target] of perStore) {
    const low = inventory.lowList(given.stock?.[id] || (await (await storeStock.at(id)).list()));
    target.lowItems = low.length;
    target.outItems = low.filter((entry) => entry.onHand <= 0).length;
  }

  const nameOf = (key) => nodes.get(key)?.name || 'Removed store';
  const byStore = [...perStore].map(([id, totals]) => finish({ key: places.storeKey(id), id, label: nameOf(places.storeKey(id)), kind: 'store', level: 'Store', ...totals }));

  // Groups directly inside the place, each adding up its stores.
  const node = nodes.get(place);
  let byGroup = [];
  if (node && node.kind !== 'store' && node.children.some((child) => nodes.get(child)?.kind === 'group')) {
    byGroup = node.children.map((child) => {
      const sum = blank();
      for (const [id, totals] of perStore) {
        if (!places.coversIn(nodes, child, places.storeKey(id))) continue;
        for (const field of Object.keys(sum)) sum[field] += totals[field];
      }
      const entry = nodes.get(child);
      return finish({ key: child, id: entry.id, label: entry.name, kind: entry.kind, level: entry.level, storeCount: places.storesUnderIn(nodes, child).filter((id) => shown.has(id)).length, ...sum });
    }).filter((entry) => entry.kind === 'store' || entry.storeCount);
  }

  const total = blank();
  for (const totals of perStore.values()) for (const field of Object.keys(total)) total[field] += totals[field];
  const sortBySales = (a, b) => b.sales - a.sales || a.label.localeCompare(b.label);
  return { from: start, to: end, previousFrom, previousTo, byGroup: byGroup.sort(sortBySales), byStore: byStore.sort(sortBySales), total: finish({ label: 'All', ...total }) };
}

// The comparison as CSV, one store per row.
async function csv(options) {
  const data = await report(options);
  const cell = (value) => (/[",\n]/.test(String(value)) ? `"${String(value).replace(/"/g, '""')}"` : String(value));
  const header = ['Store', 'Sales', `Sales ${data.previousFrom} to ${data.previousTo}`, 'Change %', 'Orders', 'Average order', 'Delivery %', 'Open orders now', 'Low items now', 'Out of stock now', 'Ordered from suppliers'];
  const rows = data.byStore.map((entry) => [entry.label, entry.sales, entry.previousSales, entry.change ?? '', entry.orders, entry.averageOrder, entry.deliveryShare, entry.openOrders, entry.lowItems, entry.outItems, entry.supplierSpend]);
  return { filename: `store-comparison-${data.from}-to-${data.to}.csv`, text: [header, ...rows].map((line) => line.map(cell).join(',')).join('\n') };
}

module.exports = { report, csv };
