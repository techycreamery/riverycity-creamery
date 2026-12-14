import { customerName, itemLine } from './adminApi.js';

export const fullName = (customer) => [customer.firstName, customer.lastName].filter(Boolean).join(' ') || customer.email;

const names = new Intl.Collator('en-US', { sensitivity: 'base', numeric: true });
const shopDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' });
const timestamp = (value) => Date.parse(value) || 0;
const newest = (a, b) => timestamp(b.createdAt) - timestamp(a.createdAt);
const byName = (a, b) => names.compare(fullName(a), fullName(b));

// The first sort in each menu is the default. Sort the filtered copy, never the source list.
export const orderSorts = [
  ['newest', 'Newest first', newest],
  ['oldest', 'Oldest first', (a, b) => newest(b, a)],
  ['name', 'Name A–Z', (a, b) => names.compare(customerName(a), customerName(b))],
  ['nameDesc', 'Name Z–A', (a, b) => names.compare(customerName(b), customerName(a))],
  ['highest', 'Highest total', (a, b) => b.total - a.total],
  ['lowest', 'Lowest total', (a, b) => a.total - b.total],
  ['due', 'Most owed', (a, b) => balance(b) - balance(a)]
];

export const customerSorts = [
  ['activity', 'Recent activity', (a, b) => timestamp(b.lastOrderAt || b.createdAt) - timestamp(a.lastOrderAt || a.createdAt)],
  ['latest', 'Last order', (a, b) => timestamp(b.lastOrderAt) - timestamp(a.lastOrderAt)],
  ['name', 'Name A–Z', byName],
  ['nameDesc', 'Name Z–A', (a, b) => byName(b, a)],
  ['most', 'Most orders', (a, b) => b.orderCount - a.orderCount],
  ['fewest', 'Fewest orders', (a, b) => a.orderCount - b.orderCount],
  ['highest', 'Highest spend', (a, b) => b.totalSpend - a.totalSpend],
  ['lowest', 'Lowest spend', (a, b) => a.totalSpend - b.totalSpend]
];

function comparator(sorts, key) {
  return (sorts.find(([id]) => id === key) || sorts[0])[2];
}

function balance(order) {
  return order.status === 'Cancelled' ? 0 : Number(order.amountDue || 0);
}

const hasTag = (record, tag) => (record.tags || []).some((entry) => entry.toLowerCase() === tag.toLowerCase());

export function visibleOrders(orders, { status = 'open', search = '', method, payment, source, tag, from, through, sort } = {}) {
  const query = search.trim().toLowerCase();
  return orders.filter((order) => {
    const state = order.status || 'Pending';
    if (status === 'open' && ['Completed', 'Cancelled'].includes(state)) return false;
    if (status !== 'open' && status !== 'all' && state !== status) return false;
    if (method && (order.fulfillmentMethod || 'pickup') !== method) return false;
    if (source && (order.source || 'web') !== source) return false;
    if (tag && !hasTag(order, tag)) return false;
    if (payment === 'due' && balance(order) <= 0) return false;
    if (payment === 'paid' && Number(order.amountDue) !== 0) return false;
    if (from || through) {
      const placed = Date.parse(order.createdAt);
      if (!Number.isFinite(placed)) return false;
      const day = shopDay.format(placed);
      if ((from && day < from) || (through && day > through)) return false;
    }
    if (!query) return true;
    return ['#' + order.reference, customerName(order), order.customer?.email, order.customer?.phone, ...(order.tags || []), ...(order.items || []).map(itemLine)]
      .join(' ').toLowerCase().includes(query);
  }).sort(comparator(orderSorts, sort));
}

export function visibleCustomers(customers, { search = '', account, mailing, history, tag, sort } = {}) {
  const query = search.trim().toLowerCase();
  return customers.filter((customer) => {
    const state = !customer.hasAccount ? 'guest' : customer.active ? 'active' : 'deactivated';
    if (account && state !== account) return false;
    if (mailing && Boolean(customer.subscribed) !== (mailing === 'on')) return false;
    if (history === 'none' && customer.orderCount !== 0) return false;
    if (history === 'once' && customer.orderCount !== 1) return false;
    if (history === 'repeat' && customer.orderCount < 2) return false;
    if (tag && !hasTag(customer, tag)) return false;
    return !query || [fullName(customer), customer.email, customer.phone, ...(customer.tags || [])].join(' ').toLowerCase().includes(query);
  }).sort(comparator(customerSorts, sort));
}
