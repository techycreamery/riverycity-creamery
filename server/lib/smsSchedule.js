// Time handling for SMS: business time zone, quiet hours and reminder times.
// Everything is computed in BUSINESS_TIMEZONE (default America/Denver, Missoula)
// so results do not depend on the host's clock zone.
const DEFAULT_TZ = 'America/Denver';

// Building an Intl.DateTimeFormat is slow (pickup and delivery times format
// thousands of dates per request), so each one is built once and reused.
const formatters = new Map();
function formatter(options) {
  const key = JSON.stringify(options);
  let found = formatters.get(key);
  if (!found) {
    found = new Intl.DateTimeFormat('en-US', options);
    formatters.set(key, found);
  }
  return found;
}

const zoneChecks = new Map();
function timeZone() {
  const tz = process.env.BUSINESS_TIMEZONE || DEFAULT_TZ;
  if (!zoneChecks.has(tz)) {
    let valid = true;
    try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch { valid = false; }
    zoneChecks.set(tz, valid);
  }
  return zoneChecks.get(tz) ? tz : DEFAULT_TZ;
}

function localParts(date, tz = timeZone()) {
  const parts = {};
  for (const { type, value } of formatter({
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  }).formatToParts(date)) if (type !== 'literal') parts[type] = Number(value);
  return parts;
}

// Milliseconds the zone is ahead of UTC at the given instant.
function offsetAt(date, tz) {
  const p = localParts(date, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(date.getTime() / 1000) * 1000;
}

// The instant at which the wall clock in `tz` shows the given local time.
function zonedDate(year, month, day, hour = 0, minute = 0, tz = timeZone()) {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  let time = guess - offsetAt(new Date(guess), tz);
  const corrected = guess - offsetAt(new Date(time), tz);
  if (corrected !== time) time = corrected;
  return new Date(time);
}

// Local calendar date `days` after the date `now` falls on in the business zone.
function localDay(now, days = 0, tz = timeZone()) {
  const p = localParts(now, tz);
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + days));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

function hourSetting(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value >= 0 && value <= 23 ? value : fallback;
}

// Quiet hours default to 9 PM–8 AM local time (the federal TCPA calling window
// is 8 AM–9 PM in the recipient's time zone; some states are stricter).
function quietHours() {
  return { start: hourSetting('SMS_QUIET_HOURS_START', 21), end: hourSetting('SMS_QUIET_HOURS_END', 8) };
}

function inQuietHours(date = new Date()) {
  const { start, end } = quietHours();
  if (start === end) return false;
  const hour = localParts(date).hour;
  return start > end ? hour >= start || hour < end : hour >= start && hour < end;
}

// Earliest instant at or after `date` that is outside quiet hours.
function nextAllowedTime(date = new Date()) {
  if (!inQuietHours(date)) return date;
  const { end } = quietHours();
  const tz = timeZone();
  const today = localDay(date, 0, tz);
  const endToday = zonedDate(today.year, today.month, today.day, end, 0, tz);
  if (endToday > date) return endToday;
  const tomorrow = localDay(date, 1, tz);
  return zonedDate(tomorrow.year, tomorrow.month, tomorrow.day, end, 0, tz);
}

// Pickup times come from an <input type="datetime-local"> ("2026-12-11T14:30"),
// interpreted in the shop's time zone.
function parsePickupTime(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(value || ''));
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number);
  const date = zonedDate(y, mo, d, h, mi);
  return Number.isNaN(date.getTime()) ? null : date;
}

function minutesSetting(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 && value <= 24 * 60 ? value : fallback;
}

// When the order's window starts, or null if it cannot be determined.
function windowStart(order, resolveDeliveryWindow) {
  if (order.fulfillmentMethod === 'delivery') return resolveDeliveryWindow(order.deliveryWindow)?.startsAt || null;
  return parsePickupTime(order.pickupTime);
}

// Reminder plan for an order: { sendAfter, expiresAt } or { skip: reason }.
function reminderPlan(order, resolveDeliveryWindow, now = new Date()) {
  const start = windowStart(order, resolveDeliveryWindow);
  if (!start) return { skip: 'window-unknown' };
  const lead = order.fulfillmentMethod === 'delivery'
    ? minutesSetting('SMS_DELIVERY_REMINDER_MINUTES', 120)
    : minutesSetting('SMS_PICKUP_REMINDER_MINUTES', 60);
  const remindAt = new Date(start.getTime() - lead * 60000);
  // Ordered inside the lead time: the confirmation text already covers it.
  if (remindAt < now) return { skip: 'ordered-within-reminder-lead', start };
  const sendAfter = nextAllowedTime(remindAt);
  // Not worth a reminder if it could only arrive within 15 minutes of the window.
  if (start.getTime() - sendAfter.getTime() < 15 * 60000) return { skip: 'window-too-soon', start };
  return { sendAfter, expiresAt: start, start };
}

function formatLocal(date, options) {
  return formatter({ timeZone: timeZone(), ...options }).format(date);
}

module.exports = {
  timeZone, localParts, zonedDate, localDay, quietHours, inQuietHours, nextAllowedTime,
  parsePickupTime, windowStart, reminderPlan, formatLocal
};
