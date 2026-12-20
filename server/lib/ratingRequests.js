// "How was your order?" — after an order is completed, the customer can be sent
// an email (and a text, if they said yes to order texts) with a link straight to
// that order's rating page. The link works without signing in: it is signed for
// that one order and lasts 60 days.
//
// Staff turn it on and word it under Marketing → Campaigns. Messages go through
// the normal message queue, so consent, STOP, quiet hours and the
// NOTIFICATIONS_ENABLED switch all apply.

const store = require('./store');
const auth = require('./auth');
const communicationStore = require('./communicationStore');

const settingsStore = store.collection('rating_request_settings');
const SETTINGS_ID = 'settings';
const LINK_DAYS = 60;
const LINK_KIND = 'rate-order';
const SECRET = () => `${process.env.CUSTOMER_TOKEN_SECRET || `${process.env.ADMIN_TOKEN_SECRET || 'river-city-admin-secret'}:customers`}:ratings`;

const DEFAULTS = {
  enabled: false,
  delayHours: 24,
  email: true,
  sms: false,
  emailSubject: 'How was your Steel Barrel order?',
  emailText: 'Hi {first},\n\nThanks for your order #{order}! How did we do? Tap a few stars for each flavor. It only takes a moment.\n\n{reward}\n\n{link}',
  smsText: 'Steel Barrel Creamery: How was order #{order}? Rate it here: {link} {reward}'
};

const clamp = (value, min, max, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
};

async function getSettings() {
  return { ...DEFAULTS, ...((await settingsStore.get(SETTINGS_ID)) || {}) };
}

async function saveSettings(input = {}, by = 'Staff') {
  const current = await getSettings();
  const next = {
    enabled: input.enabled === undefined ? current.enabled : Boolean(input.enabled),
    delayHours: clamp(input.delayHours ?? current.delayHours, 0, 336, DEFAULTS.delayHours),
    email: input.email === undefined ? current.email : Boolean(input.email),
    sms: input.sms === undefined ? current.sms : Boolean(input.sms),
    emailSubject: String(input.emailSubject ?? current.emailSubject).trim().slice(0, 150) || DEFAULTS.emailSubject,
    emailText: String(input.emailText ?? current.emailText).trim().slice(0, 3000) || DEFAULTS.emailText,
    smsText: String(input.smsText ?? current.smsText).trim().slice(0, 300) || DEFAULTS.smsText,
    updatedAt: new Date().toISOString(),
    updatedBy: by
  };
  if (!next.emailText.includes('{link}') || !next.smsText.includes('{link}')) {
    throw Object.assign(new Error('Keep {link} in both messages, so customers can get to the rating page.'), { status: 400 });
  }
  if (await settingsStore.get(SETTINGS_ID)) await settingsStore.update(SETTINGS_ID, next);
  else await settingsStore.insert({ _id: SETTINGS_ID, ...next });
  return getSettings();
}

// ---- The link ----
const siteBase = () => String(process.env.PUBLIC_SITE_URL || 'https://steelbarrelcreamery.com').replace(/\/+$/, '');
function linkToken(order) {
  return auth.sign({ kind: LINK_KIND, order: String(order._id), expiresAt: Date.now() + LINK_DAYS * 86400000 }, SECRET());
}
const linkFor = (order, base = siteBase()) => `${base}/rate#t=${linkToken(order)}`;

// The order a rating link is for, or null.
async function orderForToken(token) {
  const payload = auth.verify(token, SECRET());
  if (!payload || payload.kind !== LINK_KIND || !payload.order) return null;
  return require('./orders').get(payload.order);
}

// ---- Wording ----
const ref = (order) => String(order._id).slice(-6).toUpperCase();
function firstName(order) {
  const name = String(order.customer?.firstName || order.customer?.name || '').trim().split(/\s+/)[0];
  return name || 'there';
}
async function rewardLine(order) {
  const offers = await require('./rewards').ratingOffer(order);
  if (!offers.length) return '';
  const best = offers[0];
  return `Earn ${best.each} ${best.each === 1 ? best.unit.replace(/s$/, '') : best.unit} for each flavor you rate.`;
}
function fill(template, values) {
  return String(template).replace(/\{(first|order|link|reward)\}/g, (match, key) => values[key] ?? '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
async function preview(order, settings) {
  const values = { first: firstName(order), order: ref(order), link: linkFor(order), reward: await rewardLine(order) };
  return {
    subject: fill(settings.emailSubject, values),
    email: fill(settings.emailText, values),
    sms: fill(settings.smsText, values)
  };
}

// ---- Sending ----
const contactOf = (order) => ({
  email: String(order.customer?.email || '').trim().toLowerCase(),
  phone: String(order.customer?.phone || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
});

// Queues the ask for one completed order. Returns how many messages were queued.
async function queueFor(order, { settings, sendAfter } = {}) {
  const ratings = require('./ratings');
  if (!ratings.canRate(order)) return 0;
  const config = settings || (await getSettings());
  const { email, phone } = contactOf(order);
  if (!email) return 0;
  const words = await preview(order, config);
  const when = sendAfter || new Date(Date.now() + config.delayHours * 3600000);
  const expiresAt = new Date(when.getTime() + 14 * 86400000);
  const db = communicationStore.current();
  let count = 0;
  if (config.email) {
    await db.messages.queue({ key: `rate:${order._id}:email`, orderId: String(order._id), email, kind: 'rate-email', category: 'transactional', subject: words.subject, text: words.email, sendAfter: when, expiresAt });
    count += 1;
  }
  if (config.sms && phone.length === 10 && order.communicationConsent?.orderSms === true) {
    await db.messages.queue({ key: `rate:${order._id}:sms`, orderId: String(order._id), email, phone, kind: 'sms-rate', category: 'transactional', text: words.sms, sendAfter: when, expiresAt });
    count += 1;
  }
  return count;
}

async function onOrderStatus(order, previousStatus) {
  if (order.status !== 'Completed' || previousStatus === 'Completed') return 0;
  try {
    const settings = await getSettings();
    return settings.enabled ? await queueFor(order, { settings }) : 0;
  } catch (error) {
    console.error('Could not queue a rating request:', error.message);
    return 0;
  }
}

// Asks orders completed in the last so many days that weren't asked yet (sent now).
async function askRecent(days = 14) {
  const settings = await getSettings();
  const since = Date.now() - Math.min(90, Math.max(1, Number(days) || 14)) * 86400000;
  const db = communicationStore.current();
  let orders = 0;
  for (const order of await require('./orders').list()) {
    if (order.status !== 'Completed') continue;
    const completed = [...(order.statusHistory || [])].reverse().find((entry) => entry.status === 'Completed')?.at || order.updatedAt || order.createdAt;
    if (!completed || Date.parse(completed) < since) continue;
    const already = await db.messages.list({ key: `rate:${order._id}:email` }, 1);
    if (already.length) continue;
    if (await queueFor(order, { settings, sendAfter: new Date() })) orders += 1;
  }
  return { orders };
}

// Whether every product in the order already has stars (then the ask isn't sent).
async function fullyRated(order) {
  const ratings = require('./ratings');
  const given = await ratings.forOrder(order._id);
  return ratings.rateableProducts(order).every((product) => given[product.key]);
}

// Recent asks, for the Campaigns screen.
async function recent(limit = 30) {
  const db = communicationStore.current();
  const list = await db.messages.list({}, 400);
  return list.filter((message) => ['rate-email', 'sms-rate'].includes(message.kind)).slice(0, limit).map((message) => ({
    orderRef: String(message.orderId || '').slice(-6).toUpperCase(),
    kind: message.kind === 'sms-rate' ? 'Text' : 'Email',
    to: message.kind === 'sms-rate' ? message.phone : message.email,
    status: message.status,
    reason: message.reason || '',
    sendAfter: message.sendAfter,
    sentAt: message.sentAt
  }));
}

module.exports = { DEFAULTS, getSettings, saveSettings, linkFor, linkToken, orderForToken, preview, queueFor, onOrderStatus, askRecent, fullyRated, recent };
