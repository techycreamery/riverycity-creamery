const express = require('express');
const { timeZone, zonedDate, localDay, formatLocal } = require('../lib/smsSchedule');
const { DELIVERY_STARTS_AT } = require('../lib/launch');
const { holidayOn } = require('../lib/holidays');

const router = express.Router();

// Two-hour delivery windows from noon to 10 PM in the shop's time zone
// (BUSINESS_TIMEZONE, default America/Denver), independent of the host's zone.
const FIRST_HOUR = 12;
const LAST_HOUR = 22;
// How far ahead customers can book delivery, in days from the first delivery day.
const BOOKING_DAYS_AHEAD = 90;

function formatDayLabel(date) {
  return formatLocal(date, { weekday: 'short', month: 'short', day: 'numeric' });
}

function formatTime(date) {
  return formatLocal(date, { hour: 'numeric', minute: '2-digit' });
}

function windowFor(day, hour, tz) {
  const start = zonedDate(day.year, day.month, day.day, hour, 0, tz);
  const end = zonedDate(day.year, day.month, day.day, hour + 2, 0, tz);
  return {
    id: `${start.toISOString()}-${end.toISOString()}`,
    day: `${day.year}-${String(day.month).padStart(2, '0')}-${String(day.day).padStart(2, '0')}`,
    date: formatDayLabel(start),
    time: `${formatTime(start)} - ${formatTime(end)}`,
    label: `${formatDayLabel(start)} • ${formatTime(start)} - ${formatTime(end)}`,
    startsAt: start,
    endsAt: end
  };
}

function windowsBetween(now, fromDay, toDay, { skipHolidays = false } = {}) {
  const tz = timeZone();
  const windows = [];
  for (let offset = fromDay; offset < toDay; offset += 1) {
    const day = localDay(now, offset, tz);
    if (skipHolidays && holidayOn(day)) continue;
    for (let hour = FIRST_HOUR; hour < LAST_HOUR; hour += 2) windows.push(windowFor(day, hour, tz));
  }
  return windows;
}

// Windows start no earlier than the first delivery day (launch.DELIVERY_STARTS_AT), so
// orders placed before launch pick a delivery time on or after it.
// Major holidays (lib/holidays.js) have no windows. Windows that have started are left out.
function buildWindows(now = new Date()) {
  const firstDay = new Date(Math.max(now.getTime(), new Date(DELIVERY_STARTS_AT).getTime()));
  return windowsBetween(firstDay, 0, BOOKING_DAYS_AHEAD + 1, { skipHolidays: true })
    .filter((window) => window.startsAt > now);
}

// Finds the window a customer picked from its label (what checkout stores on the
// order). Labels carry no year, so search the days around `now`.
function resolveDeliveryWindow(label, now = new Date()) {
  if (!label) return null;
  return windowsBetween(now, -2, BOOKING_DAYS_AHEAD + 30).find((window) => window.label === label) || null;
}

// Pickup times come from the chosen store's hours (lib/stores.js).
// `value` is the local "YYYY-MM-DDTHH:mm" checkout stores as the order's pickupTime.
async function buildPickupTimes(now = new Date(), storeId) {
  const stores = require('../lib/stores');
  return stores.pickupTimes(await stores.forPickup(storeId), now);
}

router.get('/', (req, res) => {
  res.json({ windows: buildWindows() });
});

router.get('/pickup', async (req, res) => {
  try {
    res.json({ times: await buildPickupTimes(require('../lib/launch').now(), req.query.store) });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

module.exports = router;
module.exports.buildWindows = buildWindows;
module.exports.resolveDeliveryWindow = resolveDeliveryWindow;
module.exports.buildPickupTimes = buildPickupTimes;
