// A customer's addresses, each its own record, so a customer can move without
// losing where past orders went:
//   customer_addresses { _id, customerKey, label, street, unit, city, state, zip,
//                        instructions, primary, movedOutAt, firstUsedAt,
//                        lastUsedAt, orderCount, source, updatedBy }
// customerKey is the same key the Customers screen uses: their email, or
// "phone:<10 digits>" for someone with no email.
//
// Orders keep their own copy of the address they were delivered to (what was
// typed at checkout), so changing or moving an address never rewrites history.
// Addresses from past delivery orders are filled in here when a customer is
// opened (sync), matched by street + ZIP so the same place is one record.
//
// "Current" address: the one marked primary; otherwise the most recently used
// that hasn't been marked moved out.
const store = require('./store');

const docs = store.collection('customer_addresses');

class AddressError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
    this.userFacing = true;
  }
}

const clean = (value, max = 120) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const zipOf = (value) => (String(value ?? '').match(/\d{5}/) || [''])[0];
// Street + ZIP with case, punctuation and common abbreviations evened out.
const ABBREVIATIONS = { street: 'st', avenue: 'ave', road: 'rd', drive: 'dr', lane: 'ln', boulevard: 'blvd', court: 'ct', place: 'pl', north: 'n', south: 's', east: 'e', west: 'w', apartment: 'apt', suite: 'ste' };
function matchKey(street, zip) {
  const words = String(street || '')
    .toLowerCase()
    .replace(/[.,#]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => ABBREVIATIONS[word] || word);
  return `${words.join(' ')}|${zipOf(zip)}`;
}

function cleanAddress(input = {}) {
  const street = clean(input.street, 160);
  if (!street) throw new AddressError('Enter the street address.');
  const state = clean(input.state, 20).toUpperCase();
  const zip = clean(input.zip, 10);
  if (zip && !zipOf(zip)) throw new AddressError('Enter a 5-digit ZIP code.');
  return {
    label: clean(input.label, 40),
    street,
    unit: clean(input.unit, 40),
    city: clean(input.city, 60),
    state,
    zip,
    instructions: clean(input.instructions, 300)
  };
}

const byRecent = (a, b) => String(b.lastUsedAt || b.createdAt || '').localeCompare(String(a.lastUsedAt || a.createdAt || ''));

// Every address for a customer, current first, then by most recent use; moved-out last.
async function listFor(customerKey) {
  const list = await docs.list({ customerKey });
  const current = currentOf(list);
  return list
    .map((entry) => ({ ...entry, current: Boolean(current && entry._id === current._id), movedOut: Boolean(entry.movedOutAt) }))
    .sort((a, b) => Number(b.current) - Number(a.current) || Number(a.movedOut) - Number(b.movedOut) || byRecent(a, b));
}

function currentOf(list) {
  const live = list.filter((entry) => !entry.movedOutAt);
  return live.find((entry) => entry.primary) || [...live].sort(byRecent)[0] || null;
}

async function current(customerKey) {
  return currentOf(await docs.list({ customerKey }));
}

async function owned(customerKey, id) {
  const doc = await docs.get(id);
  if (!doc || doc.customerKey !== customerKey) throw new AddressError('That address no longer exists.', 404);
  return doc;
}

async function add(customerKey, input, { by = '', primary = false } = {}) {
  if (!customerKey) throw new AddressError('Customer not found.', 404);
  const fields = cleanAddress(input);
  const key = matchKey(fields.street, fields.zip);
  const existing = (await docs.list({ customerKey })).find((entry) => matchKey(entry.street, entry.zip) === key);
  if (existing) throw new AddressError('They already have that address. Edit it instead.');
  if (primary) await clearPrimary(customerKey);
  return docs.insert({ customerKey, ...fields, primary: Boolean(primary), movedOutAt: null, orderCount: 0, firstUsedAt: null, lastUsedAt: null, source: 'staff', updatedBy: by });
}

async function edit(customerKey, id, input, { by = '' } = {}) {
  const doc = await owned(customerKey, id);
  const fields = cleanAddress({ ...doc, ...input });
  const key = matchKey(fields.street, fields.zip);
  const clash = (await docs.list({ customerKey })).find((entry) => entry._id !== id && matchKey(entry.street, entry.zip) === key);
  if (clash) throw new AddressError('They already have that address.');
  return docs.update(id, { ...fields, updatedBy: by });
}

async function clearPrimary(customerKey) {
  for (const entry of await docs.list({ customerKey })) if (entry.primary) await docs.update(entry._id, { primary: false });
}

// Makes this the address they're at now (and brings it back if it was moved out of).
async function makeCurrent(customerKey, id, { by = '' } = {}) {
  await owned(customerKey, id);
  await clearPrimary(customerKey);
  return docs.update(id, { primary: true, movedOutAt: null, updatedBy: by });
}

// They don't live there any more. Kept, so past orders still show where they went.
async function moveOut(customerKey, id, { by = '' } = {}) {
  await owned(customerKey, id);
  return docs.update(id, { primary: false, movedOutAt: new Date().toISOString(), updatedBy: by });
}

async function remove(customerKey, id) {
  const doc = await owned(customerKey, id);
  if (doc.orderCount) throw new AddressError(`${doc.orderCount} order${doc.orderCount === 1 ? ' was' : 's were'} delivered here. Mark it "Moved out" instead, so those orders keep it.`);
  await docs.remove(id);
}

// Fills in addresses from a customer's delivery orders. Safe to run again: an
// address already on file just has its use dates and order count brought up to date.
// orders: that customer's orders. Returns Map orderId → addressId.
async function syncFromOrders(customerKey, orders) {
  if (!customerKey) return new Map();
  const existing = await docs.list({ customerKey });
  const byKey = new Map(existing.map((entry) => [matchKey(entry.street, entry.zip), entry]));
  // Checkout sends a saved address as "street, unit": that's the same place.
  for (const entry of existing) if (entry.unit) byKey.set(matchKey(`${entry.street} ${entry.unit}`, entry.zip), entry);
  const seen = new Map(); // matchKey → { first, last, count, street, zip }
  const links = new Map();
  for (const order of orders) {
    if (order.fulfillmentMethod !== 'delivery') continue;
    const street = clean(order.customer?.address, 160);
    if (!street) continue;
    const zip = zipOf(order.deliveryZip || order.customer?.zip);
    const key = matchKey(street, zip);
    const at = order.createdAt ? new Date(order.createdAt).toISOString() : null;
    const entry = seen.get(key) || { first: at, last: at, count: 0, street, zip, orderIds: [] };
    if (at && (!entry.first || at < entry.first)) entry.first = at;
    if (at && (!entry.last || at > entry.last)) {
      entry.last = at;
      entry.street = street; // the latest spelling
    }
    entry.count += 1;
    entry.orderIds.push(String(order._id));
    seen.set(key, entry);
  }
  // Two spellings of one saved address (with and without the unit) count together.
  const merged = new Map();
  for (const [key, used] of seen) {
    const target = byKey.get(key);
    const mergeKey = target ? `id:${target._id}` : key;
    const prior = merged.get(mergeKey);
    if (!prior) merged.set(mergeKey, { ...used, key });
    else {
      prior.count += used.count;
      prior.orderIds.push(...used.orderIds);
      if (used.first && (!prior.first || used.first < prior.first)) prior.first = used.first;
      if (used.last && (!prior.last || used.last > prior.last)) prior.last = used.last;
    }
  }
  for (const used of merged.values()) {
    const key = used.key;
    let doc = byKey.get(key);
    if (!doc) {
      doc = await docs.insert({ customerKey, label: '', street: used.street, unit: '', city: '', state: '', zip: used.zip, instructions: '', primary: false, movedOutAt: null, orderCount: used.count, firstUsedAt: used.first, lastUsedAt: used.last, source: 'orders', updatedBy: '' });
    } else if (doc.orderCount !== used.count || doc.lastUsedAt !== used.last || doc.firstUsedAt !== used.first) {
      doc = await docs.update(doc._id, { orderCount: used.count, firstUsedAt: used.first, lastUsedAt: used.last });
    }
    for (const orderId of used.orderIds) links.set(orderId, doc._id);
  }
  return links;
}

// What a customer sees and picks at checkout: where they can still get deliveries.
async function forCheckout(customerKey) {
  return (await listFor(customerKey))
    .filter((entry) => !entry.movedOut)
    .map((entry) => ({ id: entry._id, label: entry.label, street: entry.street, unit: entry.unit, city: entry.city, state: entry.state, zip: entry.zip, instructions: entry.instructions, current: entry.current, line: line(entry) }));
}

// One line, for lists: "12 Main St, Apt 4, Missoula, MT 59801".
function line(address) {
  if (!address) return '';
  const cityState = [address.city, [address.state, address.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [address.street, address.unit, cityState].filter(Boolean).join(', ');
}

module.exports = { forCheckout, listFor, current, add, edit, makeCurrent, moveOut, remove, syncFromOrders, matchKey, line, AddressError };
