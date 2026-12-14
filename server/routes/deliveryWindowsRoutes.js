const express = require('express');
const { timeZone, zonedDate, localDay, formatLocal } = require('../lib/smsSchedule');
const { DELIVERY_STARTS_AT, PICKUP_STARTS_AT } = require('../lib/launch');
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

// Pickup: a time every 30 minutes while the shop is open (noon to 10 PM), at least
// 30 minutes from now, BOOKING_DAYS_AHEAD days out, skipping the same holidays.
// `value` is the local "YYYY-MM-DDTHH:mm" checkout stores as the order's pickupTime.
const PICKUP_STEP_MINUTES = 30;
const PICKUP_LEAD_MINUTES = 30;

function buildPickupTimes(now = new Date()) {
  const tz = timeZone();
  const opens = new Date(PICKUP_STARTS_AT);
  const leadTime = new Date(now.getTime() + PICKUP_LEAD_MINUTES * 60000);
  const earliest = leadTime > opens ? leadTime : opens;
  const firstDay = now > opens ? now : opens;
  const times = [];
  for (let offset = 0; offset <= BOOKING_DAYS_AHEAD; offset += 1) {
    const day = localDay(firstDay, offset, tz);
    if (holidayOn(day)) continue;
    const dayKey = `${day.year}-${String(day.month).padStart(2, '0')}-${String(day.day).padStart(2, '0')}`;
    for (let minutes = FIRST_HOUR * 60; minutes < LAST_HOUR * 60; minutes += PICKUP_STEP_MINUTES) {
      const hour = Math.floor(minutes / 60);
      const minute = minutes % 60;
      const start = zonedDate(day.year, day.month, day.day, hour, minute, tz);
      if (start < earliest) continue;
      times.push({
        id: start.toISOString(),
        day: dayKey,
        date: formatDayLabel(start),
        time: formatTime(start),
        value: `${dayKey}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
      });
    }
  }
  return times;
}

router.get('/', (req, res) => {
  res.json({ windows: buildWindows() });
});

router.get('/pickup', (req, res) => {
  res.json({ times: buildPickupTimes() });
});

module.exports = router;
module.exports.buildWindows = buildWindows;
module.exports.resolveDeliveryWindow = resolveDeliveryWindow;
module.exports.buildPickupTimes = buildPickupTimes;
