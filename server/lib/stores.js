const store = require('./store');
const { timeZone, zonedDate, localDay, formatLocal } = require('./smsSchedule');
const { holidayOn } = require('./holidays');
const launch = require('./launch');

// Shops customers can pick up from. Each has an address, an owner, weekly hours and
// days it's closed. Pickup times are offered, and checked, against these hours.
const stores = store.collection('stores');

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_NAMES = { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' };
const PICKUP_STEP_MINUTES = 30;
const PICKUP_LEAD_MINUTES = 30;
const BOOKING_DAYS_AHEAD = 90;

const fail = (message, status = 400) => Object.assign(new Error(message), { status, statusCode: status, userFacing: true });
const clean = (value, max = 200) => String(value ?? '').trim().slice(0, max);
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const toMinutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

function timeLabel(hhmm) {
  const minutes = toMinutes(hhmm);
  const hour = Math.floor(minutes / 60) % 24;
  const minute = minutes % 60;
  const suffix = hour < 12 ? 'AM' : 'PM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return minute ? `${h12}:${String(minute).padStart(2, '0')} ${suffix}` : `${h12} ${suffix}`;
}

function defaultHours() {
  return Object.fromEntries(DAYS.map((day) => [day, { closed: false, open: '12:00', close: '22:00' }]));
}

function cleanHours(input = {}) {
  const hours = {};
  for (const day of DAYS) {
    const entry = input[day] || {};
    const closed = entry.closed === true;
    const open = clean(entry.open, 5);
    const close = clean(entry.close, 5);
    if (!closed) {
      if (!TIME.test(open) || !TIME.test(close)) throw fail(`Enter opening and closing times for ${DAY_NAMES[day]}.`);
      if (toMinutes(close) <= toMinutes(open)) throw fail(`${DAY_NAMES[day]}: closing time must be after opening time.`);
    }
    hours[day] = { closed, open: TIME.test(open) ? open : '12:00', close: TIME.test(close) ? close : '22:00' };
  }
  return hours;
}

function cleanClosedDates(list = []) {
  if (!Array.isArray(list)) return [];
  return list
    .map((entry) => ({ date: clean(entry?.date, 10), note: clean(entry?.note, 120) }))
    .filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry.date))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 200);
}

function cleanPerson(input = {}) {
  return { name: clean(input.name, 120), email: clean(input.email, 160).toLowerCase(), phone: clean(input.phone, 40) };
}

function cleanStore(input = {}) {
  const name = clean(input.name, 120);
  if (!name) throw fail('Give the store a name.');
  const address = {
    street: clean(input.address?.street, 160),
    city: clean(input.address?.city, 80),
    state: clean(input.address?.state, 40),
    zip: clean(input.address?.zip, 12)
  };
  if (!address.city) throw fail('Enter the store\'s city.');
  return {
    name,
    address,
    phone: clean(input.phone, 40),
    email: clean(input.email, 160).toLowerCase(),
    owner: cleanPerson(input.owner),
    hours: cleanHours(input.hours),
    closedDates: cleanClosedDates(input.closedDates),
    pickup: input.pickup !== false,
    active: input.active !== false,
    notes: clean(input.notes, 1000),
    ...cleanDelivery(input)
  };
}

// The ZIP codes a store delivers to, and its delivery fee (blank: the usual $7).
// The home store with no ZIPs of its own delivers to the usual list (lib/delivery.js).
function cleanDelivery(input) {
  const raw = Array.isArray(input.deliveryZips) ? input.deliveryZips.join(' ') : String(input.deliveryZips || '');
  const zips = [...new Set(raw.split(/[^0-9-]+/).filter(Boolean))];
  for (const zip of zips) if (!/^\d{5}$/.test(zip)) throw fail(`"${zip}" isn't a 5-digit ZIP code.`);
  if (zips.length > 300) throw fail('Up to 300 delivery ZIP codes.');
  let deliveryFee = null;
  if (input.deliveryFee !== undefined && input.deliveryFee !== null && String(input.deliveryFee).trim() !== '') {
    deliveryFee = Number(input.deliveryFee);
    if (!Number.isFinite(deliveryFee) || deliveryFee < 0 || deliveryFee > 100) throw fail('The delivery fee must be from $0 to $100.');
    deliveryFee = Math.round(deliveryFee * 100) / 100;
  }
  return { deliveryZips: zips.sort(), deliveryFee };
}

// The first time stores are needed, start with the Missoula shop and its usual hours.
async function ensureDefault() {
  const existing = await stores.list();
  if (existing.length) return existing;
  await stores.insert({
    name: 'Steel Barrel Creamery Missoula',
    address: { street: '', city: 'Missoula', state: 'MT', zip: '' },
    phone: '(406) 218-6410',
    email: 'hello@steelbarrelcreamery.com',
    owner: { name: '', email: '', phone: '' },
    hours: defaultHours(),
    closedDates: [],
    pickup: true,
    active: true,
    notes: ''
  });
  return stores.list();
}

async function list() {
  return (await ensureDefault()).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

async function get(id) {
  await ensureDefault();
  return stores.get(id);
}

async function create(input) {
  const saved = await stores.insert(cleanStore(input));
  require('./places').changed();
  return saved;
}

async function update(id, input) {
  const current = await get(id);
  if (!current) throw fail('That store no longer exists.', 404);
  const next = cleanStore({ ...current, ...input });
  if (current.active && !next.active && (await list()).filter((entry) => entry.active && entry._id !== current._id).length === 0) {
    throw fail('Keep at least one store active.');
  }
  const saved = await stores.update(id, next);
  require('./places').changed();
  // Pricing formulas that name the store follow its new name.
  if (current.name !== saved.name) await require('./pricingEngine').placeRenamed('store', current.name, saved.name);
  return saved;
}

async function remove(id) {
  const all = await list();
  if (all.filter((entry) => entry._id !== String(id)).length === 0) throw fail('Keep at least one store.');
  const places = require('./places');
  const { nodes } = await places.load();
  const parentKey = nodes.get(places.storeKey(id))?.parent || places.COMPANY;
  const staff = require('./staffUsers');
  if (parentKey === places.COMPANY) await staff.checkNobodyAt(places.storeKey(id), all.find((entry) => entry._id === String(id))?.name || 'that store');
  await stores.remove(id);
  await require('./territories').storeRemoved(String(id));
  places.changed();
  await staff.movePlace(places.storeKey(id), parentKey);
}

// ---- Hours ----
function dayKeyOf(day) {
  return `${day.year}-${String(day.month).padStart(2, '0')}-${String(day.day).padStart(2, '0')}`;
}

function weekdayOf(day) {
  return DAYS[new Date(Date.UTC(day.year, day.month - 1, day.day)).getUTCDay()];
}

function hoursOn(storeDoc, day) {
  const key = dayKeyOf(day);
  const closedDate = (storeDoc.closedDates || []).find((entry) => entry.date === key);
  if (closedDate) return { closed: true, reason: closedDate.note ? `closed ${closedDate.note}` : 'closed that day' };
  const holiday = holidayOn(day);
  if (holiday) return { closed: true, reason: `closed for ${holiday}` };
  const hours = (storeDoc.hours || defaultHours())[weekdayOf(day)];
  if (!hours || hours.closed) return { closed: true, reason: `closed on ${DAY_NAMES[weekdayOf(day)]}s` };
  return { closed: false, open: hours.open, close: hours.close };
}

// "Mon–Fri 12 PM–10 PM" style lines for the site.
function hoursSummary(storeDoc) {
  const hours = storeDoc.hours || defaultHours();
  const order = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const text = (day) => (hours[day]?.closed ? 'Closed' : `${timeLabel(hours[day].open)} – ${timeLabel(hours[day].close)}`);
  const groups = [];
  for (const day of order) {
    const last = groups[groups.length - 1];
    if (last && last.text === text(day)) last.days.push(day);
    else groups.push({ days: [day], text: text(day) });
  }
  const short = (day) => DAY_NAMES[day].slice(0, 3);
  if (groups.length === 1) return [{ days: 'Daily', hours: groups[0].text }];
  return groups.map((group) => ({
    days: group.days.length === 1 ? short(group.days[0]) : `${short(group.days[0])}–${short(group.days[group.days.length - 1])}`,
    hours: group.text
  }));
}

// Pickup times every 30 minutes while the store is open, from opening until 30 minutes
// before closing, at least 30 minutes from now and not before pickup opens (launch.js).
function pickupTimes(storeDoc, now = new Date()) {
  if (!storeDoc || !storeDoc.active || !storeDoc.pickup) return [];
  const tz = timeZone();
  const opens = new Date(launch.PICKUP_STARTS_AT);
  const leadTime = new Date(now.getTime() + PICKUP_LEAD_MINUTES * 60000);
  const earliest = leadTime > opens ? leadTime : opens;
  const firstDay = now > opens ? now : opens;
  const times = [];
  for (let offset = 0; offset <= BOOKING_DAYS_AHEAD; offset += 1) {
    const day = localDay(firstDay, offset, tz);
    const hours = hoursOn(storeDoc, day);
    if (hours.closed) continue;
    const dayKey = dayKeyOf(day);
    for (let minutes = toMinutes(hours.open); minutes <= toMinutes(hours.close) - PICKUP_STEP_MINUTES; minutes += PICKUP_STEP_MINUTES) {
      const hour = Math.floor(minutes / 60);
      const minute = minutes % 60;
      const start = zonedDate(day.year, day.month, day.day, hour, minute, tz);
      if (start < earliest) continue;
      times.push({
        id: start.toISOString(),
        day: dayKey,
        date: formatLocal(start, { weekday: 'short', month: 'short', day: 'numeric' }),
        time: formatLocal(start, { hour: 'numeric', minute: '2-digit' }),
        value: `${dayKey}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
      });
    }
  }
  return times;
}

// Checks a pickup time ("YYYY-MM-DDTHH:mm", the shop's local time) against the store's
// hours. Staff may book any time the store is open, including the past and before launch.
function checkPickupTime(storeDoc, value, { now = launch.now(), staff = false } = {}) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(value || ''));
  if (!match) throw fail('Pick a pickup date and time.');
  if (!storeDoc.active) throw fail(`${storeDoc.name} isn't taking orders right now. Choose another store.`);
  if (!storeDoc.pickup) throw fail(`${storeDoc.name} doesn't offer pickup. Choose another store.`);
  const day = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  const minutes = Number(match[4]) * 60 + Number(match[5]);
  const hours = hoursOn(storeDoc, day);
  const dateText = formatLocal(zonedDate(day.year, day.month, day.day, 12, 0), { weekday: 'long', month: 'short', day: 'numeric' });
  if (hours.closed) throw fail(`${storeDoc.name} is ${hours.reason} (${dateText}). Choose another day.`);
  if (minutes < toMinutes(hours.open) || minutes > toMinutes(hours.close) - PICKUP_STEP_MINUTES) {
    const last = toMinutes(hours.close) - PICKUP_STEP_MINUTES;
    const lastText = timeLabel(`${String(Math.floor(last / 60)).padStart(2, '0')}:${String(last % 60).padStart(2, '0')}`);
    throw fail(`${storeDoc.name} is open ${timeLabel(hours.open)} to ${timeLabel(hours.close)} on ${dateText}. Choose a pickup time between ${timeLabel(hours.open)} and ${lastText}.`);
  }
  if (!staff) {
    const at = zonedDate(day.year, day.month, day.day, Number(match[4]), Number(match[5]), timeZone());
    if (at < new Date(launch.PICKUP_STARTS_AT)) throw fail(`Pickup starts ${launch.PICKUP_STARTS_LABEL}. Choose a later pickup time.`);
    if (at.getTime() < now.getTime() - 5 * 60000) throw fail('That pickup time has passed. Choose a later time.');
  }
}

// The store for a pickup order: the one picked, or the only one that offers pickup.
async function forPickup(storeId) {
  const all = (await list()).filter((entry) => entry.active && entry.pickup);
  if (storeId) {
    const found = all.find((entry) => entry._id === String(storeId));
    if (!found) throw fail('That store isn\'t available for pickup. Choose another store.');
    return found;
  }
  if (all.length === 1) return all[0];
  if (!all.length) throw fail('No stores are taking pickup orders right now.');
  throw fail('Choose a store for pickup.');
}

function mapsUrl(storeDoc) {
  const query = [storeDoc.address?.street, storeDoc.address?.city, storeDoc.address?.state, storeDoc.address?.zip].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${storeDoc.name}, ${query}`)}`;
}

// What the public site sees: no owner details or staff notes.
function publicStore(storeDoc, now = launch.now()) {
  const today = hoursOn(storeDoc, localDay(now, 0, timeZone()));
  return {
    id: storeDoc._id,
    name: storeDoc.name,
    address: storeDoc.address,
    phone: storeDoc.phone,
    email: storeDoc.email,
    pickup: storeDoc.pickup,
    hours: hoursSummary(storeDoc),
    today: today.closed ? 'Closed today' : `Open today ${timeLabel(today.open)} – ${timeLabel(today.close)}`,
    closedDates: (storeDoc.closedDates || []).filter((entry) => entry.date >= dayKeyOf(localDay(now, 0, timeZone()))).slice(0, 10),
    mapsUrl: mapsUrl(storeDoc)
  };
}

async function publicList() {
  return (await list()).filter((entry) => entry.active).map((entry) => publicStore(entry));
}

module.exports = {
  check: cleanStore,
  DAYS,
  list,
  get,
  create,
  update,
  remove,
  hoursOn,
  hoursSummary,
  pickupTimes,
  checkPickupTime,
  forPickup,
  publicStore,
  publicList,
  defaultHours,
  timeLabel
};
