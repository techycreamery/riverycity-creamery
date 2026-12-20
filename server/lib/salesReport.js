// Sales numbers for the back office (Reports → Sales).
//
// Counts every order that wasn't cancelled, on the day it was placed (shop time).
// Sales are what customers paid for: the order total less refunds. Each figure
// comes with the same-length period just before, for "up/down from last time".
const orders = require('./orders');

const tz = () => process.env.BUSINESS_TIMEZONE || 'America/Denver';
const round = (value) => Math.round(Number(value || 0) * 100) / 100;
const DAY = 86400000;

// "YYYY-MM-DD" for an instant, in shop time.
function localDay(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz(), year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(date)).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
function localHourAndWeekday(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz(), hour: 'numeric', hourCycle: 'h23', weekday: 'short' }).formatToParts(new Date(date)).map((part) => [part.type, part.value]));
  return { hour: Number(parts.hour) % 24, weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday) };
}
const addDays = (day, count) => new Date(Date.parse(`${day}T12:00:00Z`) + count * DAY).toISOString().slice(0, 10);
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY) + 1;
const validDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`));

const counted = (order) => order.status !== 'Cancelled';
const netSales = (order) => Math.max(0, round(Number(order.total || 0) - Number(order.refundedAmount || 0)));
const channelOf = (order) => {
  const source = String(order.source || '').toLowerCase();
  if (/app|mobile/.test(source)) return 'App';
  if (/kiosk/.test(source)) return 'Kiosk';
  if (/tablet|counter|pos|staff|phone|admin/.test(source)) return 'In store';
  if (/party/.test(source)) return 'Event';
  return 'Website';
};
const customerKey = (order) => String(order.customer?.email || '').trim().toLowerCase() || String(order.customer?.phone || '').replace(/\D/g, '').slice(-10);

function summarize(list) {
  const sales = round(list.reduce((sum, order) => sum + netSales(order), 0));
  const items = list.reduce((sum, order) => sum + (order.items || []).reduce((count, item) => count + Number(item.quantity || 0), 0), 0);
  return {
    sales,
    orders: list.length,
    average: list.length ? round(sales / list.length) : 0,
    items,
    discounts: round(list.reduce((sum, order) => sum + Number(order.discountTotal || 0), 0)),
    deliveryFees: round(list.reduce((sum, order) => sum + Number(order.deliveryFee || 0), 0)),
    refunds: round(list.reduce((sum, order) => sum + Number(order.refundedAmount || 0), 0)),
    storeCredit: round(list.reduce((sum, order) => sum + Number(order.storeCreditUsed || 0), 0)),
    customers: new Set(list.map(customerKey).filter(Boolean)).size
  };
}

function groupSum(list, keyOf, { limit = 0 } = {}) {
  const map = new Map();
  for (const order of list) {
    const key = keyOf(order) || 'Other';
    const entry = map.get(key) || { label: key, sales: 0, orders: 0 };
    entry.sales = round(entry.sales + netSales(order));
    entry.orders += 1;
    map.set(key, entry);
  }
  const rows = [...map.values()].sort((a, b) => b.sales - a.sales);
  return limit ? rows.slice(0, limit) : rows;
}

// What sold: by flavor/product and size, with quantity and money (item lines, before order discounts).
function products(list) {
  const byProduct = new Map();
  const bySize = new Map();
  for (const order of list) {
    for (const item of order.items || []) {
      const quantity = Number(item.quantity || 0);
      const money = round(quantity * Number(item.price || 0));
      const name = item.flavor || item.name || 'Item';
      const size = item.size || (item.flavor ? item.name : '') || '';
      const product = byProduct.get(name) || { label: name, quantity: 0, sales: 0, sizes: {} };
      product.quantity += quantity;
      product.sales = round(product.sales + money);
      if (size) product.sizes[size] = (product.sizes[size] || 0) + quantity;
      byProduct.set(name, product);
      if (size) {
        const entry = bySize.get(size) || { label: size, quantity: 0, sales: 0 };
        entry.quantity += quantity;
        entry.sales = round(entry.sales + money);
        bySize.set(size, entry);
      }
    }
  }
  return {
    products: [...byProduct.values()].sort((a, b) => b.sales - a.sales || b.quantity - a.quantity),
    sizes: [...bySize.values()].sort((a, b) => b.quantity - a.quantity)
  };
}

// Buckets for the chart: days for up to ~2 months, weeks up to a year, months beyond.
function series(list, from, to) {
  const length = daysBetween(from, to);
  const unit = length <= 62 ? 'day' : length <= 366 ? 'week' : 'month';
  const bucketOf = (day) => {
    if (unit === 'day') return day;
    if (unit === 'month') return `${day.slice(0, 7)}-01`;
    const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
    return addDays(day, -((weekday + 6) % 7)); // weeks start Monday
  };
  const buckets = new Map();
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const key = bucketOf(day);
    if (!buckets.has(key)) buckets.set(key, { start: key, sales: 0, orders: 0 });
  }
  for (const order of list) {
    const bucket = buckets.get(bucketOf(localDay(order.createdAt)));
    if (!bucket) continue;
    bucket.sales = round(bucket.sales + netSales(order));
    bucket.orders += 1;
  }
  return { unit, points: [...buckets.values()] };
}

function busyTimes(list) {
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, orders: 0, sales: 0 }));
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((label) => ({ label, orders: 0, sales: 0 }));
  for (const order of list) {
    const { hour, weekday } = localHourAndWeekday(order.createdAt);
    hours[hour].orders += 1;
    hours[hour].sales = round(hours[hour].sales + netSales(order));
    if (weekdays[weekday]) {
      weekdays[weekday].orders += 1;
      weekdays[weekday].sales = round(weekdays[weekday].sales + netSales(order));
    }
  }
  return { hours, weekdays };
}

// New customers: their first order ever (any time) falls in the period.
function newVsReturning(list, all) {
  const first = new Map();
  for (const order of [...all].filter(counted).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))) {
    const key = customerKey(order);
    if (key && !first.has(key)) first.set(key, String(order._id));
  }
  let fresh = 0;
  let returning = 0;
  for (const order of list) {
    const key = customerKey(order);
    if (!key) continue;
    if (first.get(key) === String(order._id)) fresh += 1;
    else returning += 1;
  }
  return { new: fresh, returning };
}

function topCustomers(list, limit = 8) {
  const map = new Map();
  for (const order of list) {
    const key = customerKey(order);
    if (!key) continue;
    const entry = map.get(key) || { label: order.customer?.fullName || [order.customer?.firstName, order.customer?.lastName].filter(Boolean).join(' ') || key, email: order.customer?.email || '', orders: 0, sales: 0 };
    entry.orders += 1;
    entry.sales = round(entry.sales + netSales(order));
    map.set(key, entry);
  }
  return [...map.values()].sort((a, b) => b.sales - a.sales).slice(0, limit);
}

function discountCodes(list) {
  const map = new Map();
  for (const order of list) {
    const codes = (order.discounts || []).map((entry) => entry.code).filter(Boolean);
    if (!codes.length && order.discountCode) codes.push(order.discountCode);
    for (const code of new Set(codes.map((value) => String(value).toUpperCase()))) {
      const entry = map.get(code) || { label: code, orders: 0, discount: 0, sales: 0 };
      entry.orders += 1;
      entry.discount = round(entry.discount + Number(order.discountTotal || 0));
      entry.sales = round(entry.sales + netSales(order));
      map.set(code, entry);
    }
  }
  return [...map.values()].sort((a, b) => b.orders - a.orders);
}

// storeIds: the stores in the place being looked at (the switcher); storeId: one
// of them, from the report's own store filter. Orders from before stores were
// recorded count as the first store's. `place` adds a breakdown by the groups
// and stores directly inside it (the roll-up).
async function report({ from, to, storeId = '', storeIds = null, place = '' } = {}, { list: given } = {}) {
  const today = localDay(new Date());
  const end = validDay(to) ? to : today;
  const start = validDay(from) ? from : addDays(end, -29);
  if (start > end) throw Object.assign(new Error('The start date is after the end date.'), { status: 400 });
  if (daysBetween(start, end) > 3 * 366) throw Object.assign(new Error('Choose up to three years at a time.'), { status: 400 });
  const places = require('./places');
  const { nodes, defaultStoreId } = await places.load();
  const storeOf = (order) => places.storeOfRecord(order, defaultStoreId);
  const all = (given || (await orders.list())).filter((order) => !storeIds || storeIds.includes(storeOf(order)));
  const inStore = (order) => !storeId || storeOf(order) === String(storeId);
  const pick = (a, b) => all.filter((order) => counted(order) && inStore(order) && order.createdAt && (() => { const day = localDay(order.createdAt); return day >= a && day <= b; })());
  const current = pick(start, end);
  const length = daysBetween(start, end);
  const previousTo = addDays(start, -1);
  const previousFrom = addDays(start, -length);
  const previous = pick(previousFrom, previousTo);
  const sold = products(current);
  const inPeriod = all.filter((order) => counted(order) && order.createdAt && (() => { const day = localDay(order.createdAt); return day >= start && day <= end; })());
  return {
    from: start, to: end, previousFrom, previousTo, storeId,
    totals: summarize(current),
    previous: summarize(previous),
    customersMix: newVsReturning(current, all.filter(inStore)),
    series: series(current, start, end),
    previousSeries: series(previous, previousFrom, previousTo),
    products: sold.products.slice(0, 25),
    sizes: sold.sizes,
    fulfillment: groupSum(current, (order) => (order.fulfillmentMethod === 'delivery' ? 'Delivery' : 'Pickup')),
    channels: groupSum(current, channelOf),
    stores: groupSum(inPeriod, (order) => nodes.get(places.storeKey(storeOf(order)))?.name || order.storeName || 'Removed store'),
    rollup: rollupOf(nodes, place, inPeriod, storeOf),
    storeOptions: (storeIds || [...nodes.values()].filter((node) => node.kind === 'store').map((node) => node.id)).map((id) => ({ id, name: nodes.get(places.storeKey(id))?.name || 'Removed store' })),
    busy: busyTimes(current),
    customers: topCustomers(current),
    codes: discountCodes(current),
    open: { orders: current.filter((order) => !['Completed'].includes(order.status)).length }
  };
}

// Sales for each group or store directly inside the place, this period
// (e.g. each territory in a region): [{ key, label, kind, orders, sales }].
function rollupOf(nodes, place, list, storeOf) {
  const node = nodes.get(place);
  if (!node || node.kind === 'store' || node.children.length < 2) return [];
  const places = require('./places');
  const childOf = (order) => {
    const key = places.storeKey(storeOf(order));
    return node.children.find((child) => places.coversIn(nodes, child, key)) || '';
  };
  return node.children.map((child) => {
    const mine = list.filter((order) => childOf(order) === child);
    const entry = nodes.get(child);
    return { key: child, label: entry.name, kind: entry.kind, level: entry.level, orders: mine.length, sales: round(mine.reduce((sum, order) => sum + netSales(order), 0)) };
  }).sort((a, b) => b.sales - a.sales);
}

// The period's orders as CSV rows, for a spreadsheet.
async function csv({ from, to, storeId = '', storeIds = null } = {}) {
  const data = await report({ from, to, storeId, storeIds });
  const places = require('./places');
  const { nodes, defaultStoreId } = await places.load();
  const storeOf = (order) => places.storeOfRecord(order, defaultStoreId);
  const all = (await orders.list()).filter((order) => counted(order) && (!storeIds || storeIds.includes(storeOf(order))) && (!storeId || storeOf(order) === String(storeId)) && order.createdAt && localDay(order.createdAt) >= data.from && localDay(order.createdAt) <= data.to);
  const quote = (value) => (/[",\n]/.test(String(value ?? '')) ? `"${String(value).replace(/"/g, '""')}"` : String(value ?? ''));
  const header = ['Date', 'Order', 'Customer', 'Email', 'Status', 'Pickup/Delivery', 'Store', 'Items', 'Subtotal', 'Discounts', 'Delivery fee', 'Total', 'Refunded', 'Net sales'];
  const rows = all.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).map((order) => [
    localDay(order.createdAt), orders.reference(order), order.customer?.fullName || order.customer?.firstName || '', order.customer?.email || '', order.status,
    order.fulfillmentMethod === 'delivery' ? 'Delivery' : 'Pickup', nodes.get(places.storeKey(storeOf(order)))?.name || order.storeName || '',
    (order.items || []).map((item) => `${item.quantity} x ${[item.flavor, item.size || item.name].filter(Boolean).join(' ')}`).join('; '),
    round(order.subtotal), round(order.discountTotal), round(order.deliveryFee), round(order.total), round(order.refundedAmount), netSales(order)
  ]);
  return [header, ...rows].map((row) => row.map(quote).join(',')).join('\n');
}

module.exports = { report, csv, localDay, addDays, channelOf };
