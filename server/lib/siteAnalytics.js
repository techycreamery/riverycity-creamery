// Website traffic and A/B tests (Reports → Traffic, Reports → A/B tests).
//
// Traffic: the site sends small events (a page view, adding to the cart, starting
// checkout, an order placed) with a random visitor id kept in the browser. No
// names, emails or IP addresses are stored. People who haven't allowed counting
// cookies send no ids (`anon`): their page views and orders count, but they can't
// be counted as visitors or visits, or take part in A/B tests. Google Analytics can run alongside:
// its measurement id is set under Traffic and the site loads Google's tag, unless
// the browser asks not to be tracked (Global Privacy Control).
//
// A/B tests: each test changes one thing on the site (words, a picture, the order
// page's starting sort or filter, or an offer banner). Visitors are split between
// versions by their visitor id, so each person keeps seeing the same version, and
// the results compare how many of each version's visitors reached the goal.
const crypto = require('crypto');
const store = require('./store');

const events = store.collection('site_events');
const settingsStore = store.collection('site_analytics_settings');
const experiments = store.collection('site_experiments');

const fail = (message, status = 400) => Object.assign(new Error(message), { status, statusCode: status });
const tz = () => process.env.BUSINESS_TIMEZONE || 'America/Denver';
const DAY = 86400000;
const round = (value) => Math.round(Number(value || 0) * 100) / 100;

function localDay(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz(), year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(date)).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
const addDays = (day, count) => new Date(Date.parse(`${day}T12:00:00Z`) + count * DAY).toISOString().slice(0, 10);
const validDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));

// ---- Settings ----
const DEFAULT_SETTINGS = { gaId: '', tracking: true };
async function getSettings() {
  // The Google Analytics reading key (./googleAnalyticsData.js) is kept in the same
  // record; it never leaves the server.
  const { gaKey, ...settings } = (await settingsStore.get('settings')) || {};
  return { ...DEFAULT_SETTINGS, ...settings, googleConnected: Boolean(gaKey && settings.gaPropertyId) };
}
async function saveSettings(input = {}, by = 'Staff') {
  // A Google Analytics measurement ID (G-…) or a Tag Manager container ID (GTM-…).
  // Pasting Google's whole install snippet works too: the ID is picked out of it.
  const raw = String(input.gaId || '').trim().toUpperCase();
  const gaId = raw.match(/\bGTM-[A-Z0-9]{4,20}\b/)?.[0] || raw.match(/\bG-[A-Z0-9]{4,20}\b/)?.[0] || '';
  if (raw && !gaId) throw fail('Paste a Google Analytics measurement ID (looks like G-ABC123XYZ) or a Tag Manager container ID (looks like GTM-ABC1234).');
  const doc = { gaId, tracking: input.tracking !== false, updatedAt: new Date().toISOString(), updatedBy: by };
  if (await settingsStore.get('settings')) await settingsStore.update('settings', doc);
  else await settingsStore.insert({ _id: 'settings', ...doc });
  return getSettings();
}

// ---- What A/B tests can change ----
// type: text (words), image (a picture URL from the media library), choice (one of a list), offer.
const SLOTS = {
  'home.eyebrow': { area: 'Home page', label: 'Small words above the headline', type: 'text', original: 'Made in Missoula' },
  'home.headline': { area: 'Home page', label: 'Headline', type: 'text', original: 'Ice cream made here, ready to take home' },
  'home.copy': { area: 'Home page', label: 'Words under the headline', type: 'text', original: 'Pints, custom ice cream cakes, and party boxes, ordered online for pickup or local delivery.' },
  'home.button': { area: 'Home page', label: 'Main button', type: 'text', original: 'Start Order' },
  'home.image': { area: 'Home page', label: 'Big picture', type: 'image', original: '' },
  'order.headline': { area: 'Order page', label: 'Headline', type: 'text', original: 'Build your order and send it straight to the creamery.' },
  'order.copy': { area: 'Order page', label: 'Words under the headline', type: 'text', original: 'Choose pickup or local delivery in Missoula, add notes for cakes or party packs, and submit everything in one place.' },
  'order.sort': { area: 'Order page', label: 'Starting sort', type: 'choice', original: '', choices: { '': 'As arranged', popular: 'Most popular', topRated: 'Top rated', name: 'A–Z' } },
  'order.filter': { area: 'Order page', label: 'Starting filter', type: 'filter', original: 'All' },
  'site.offer': { area: 'Whole site', label: 'Offer banner', type: 'offer', original: null }
};
const GOALS = { purchase: 'Places an order', checkout: 'Starts checkout', cart: 'Adds something to the cart' };
const KINDS = { view: 'Page view', cart: 'Add to cart', checkout: 'Start checkout', purchase: 'Order placed', exposure: 'Saw a test' };

function cleanVariantValue(slot, input = {}) {
  const meta = SLOTS[slot];
  if (meta.type === 'offer') {
    const text = String(input.text || '').trim().slice(0, 160);
    const code = String(input.code || '').trim().toUpperCase();
    if (code && !/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code)) throw fail('Discount codes are 3–32 letters or numbers.');
    return text || code ? { text, code } : null;
  }
  const value = String(input.value ?? '').trim();
  if (meta.type === 'text' && value.length > 300) throw fail('Keep it under 300 characters.');
  if (meta.type === 'image' && value && !/^(https:\/\/|\/api\/media\/)/.test(value)) throw fail('Choose a picture from the media library, or paste an https:// link.');
  if (meta.type === 'choice' && !(value in meta.choices)) throw fail('Choose one of the options.');
  return value.slice(0, 500);
}

function cleanExperiment(input = {}, existing = null) {
  const name = String(input.name || '').trim().slice(0, 80);
  if (!name) throw fail('Give the test a name.');
  const slot = existing?.status === 'running' || existing?.status === 'ended' ? existing.slot : input.slot;
  if (!SLOTS[slot]) throw fail('Choose what the test changes.');
  const goal = GOALS[input.goal] ? input.goal : 'purchase';
  const raw = Array.isArray(input.variants) ? input.variants.slice(0, 4) : [];
  if (raw.length < 2) throw fail('A test needs the original and at least one other version.');
  const variants = raw.map((variant, index) => {
    const id = index === 0 ? 'a' : String(variant.id || '').match(/^[b-z]$/) ? variant.id : 'bcd'[index - 1];
    const weight = Math.max(0, Math.min(100, Math.round(Number(variant.weight ?? 50))));
    return {
      id,
      name: String(variant.name || (index === 0 ? 'Original' : `Version ${id.toUpperCase()}`)).trim().slice(0, 40),
      weight,
      // The first version is the site as it is (the control).
      value: index === 0 ? null : cleanVariantValue(slot, variant.value || {})
    };
  });
  if (variants.slice(1).some((variant) => variant.value === null || variant.value === '') && SLOTS[slot].type !== 'choice' && SLOTS[slot].type !== 'filter') throw fail('Fill in what each new version shows.');
  if (variants.reduce((sum, variant) => sum + variant.weight, 0) <= 0) throw fail('Send some visitors to at least one version.');
  if (new Set(variants.map((variant) => variant.id)).size !== variants.length) throw fail('Each version needs its own letter.');
  return { name, slot, goal, variants, note: String(input.note || '').trim().slice(0, 500) };
}

const listExperiments = async () => (await experiments.list()).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
async function saveExperiment(id, input, by = 'Staff') {
  const now = new Date().toISOString();
  if (!id) return experiments.insert({ ...cleanExperiment(input), status: 'draft', createdAt: now, createdBy: by, updatedAt: now });
  const existing = await experiments.get(id);
  if (!existing) throw fail('That test was not found.', 404);
  const clean = cleanExperiment(input, existing);
  // Once running, versions can't be added or removed (it would muddle the results), only reworded or reweighted.
  if (existing.status !== 'draft' && clean.variants.length !== existing.variants.length) throw fail('Versions can’t be added or removed once a test has started. End it and start a new one.');
  return experiments.update(id, { ...clean, updatedAt: now, updatedBy: by });
}
async function setStatus(id, action, by = 'Staff', winner = '') {
  if (!['start', 'pause', 'end'].includes(action)) throw fail('Unknown action.', 404);
  const existing = await experiments.get(id);
  if (!existing) throw fail('That test was not found.', 404);
  const now = new Date().toISOString();
  if (action === 'start') {
    const clash = (await listExperiments()).find((entry) => entry.status === 'running' && entry.slot === existing.slot && entry._id !== existing._id);
    if (clash) throw fail(`"${clash.name}" is already testing ${SLOTS[existing.slot].label.toLowerCase()} (${SLOTS[existing.slot].area}). End it first.`);
    return experiments.update(id, { status: 'running', startedAt: existing.startedAt || now, pausedAt: '', updatedAt: now, updatedBy: by });
  }
  if (action === 'pause') return experiments.update(id, { status: 'paused', pausedAt: now, updatedAt: now, updatedBy: by });
  if (action === 'end') {
    const keep = existing.variants.find((variant) => variant.id === winner) ? winner : '';
    return experiments.update(id, { status: 'ended', endedAt: now, winner: keep, updatedAt: now, updatedBy: by });
  }
  throw fail('Unknown action.');
}
async function removeExperiment(id) {
  const existing = await experiments.get(id);
  if (!existing) throw fail('That test was not found.', 404);
  if (existing.status === 'running') throw fail('End the test before removing it.');
  await experiments.remove(id);
  return { removed: true };
}

// What the site needs: the GA id, and the running tests (plus ended tests with a
// winner, which everyone now sees), and changes to the home page's banners.
async function publicConfig() {
  const settings = await getSettings();
  const all = await listExperiments();
  return {
    gaId: settings.gaId,
    tracking: settings.tracking,
    experiments: all.filter((entry) => entry.status === 'running').map((entry) => ({ id: entry._id, slot: entry.slot, variants: entry.variants.map(({ id, weight, value }) => ({ id, weight, value })) })),
    winners: all.filter((entry) => entry.status === 'ended' && entry.winner && entry.winner !== 'a').reduce((out, entry) => {
      if (!out[entry.slot]) out[entry.slot] = entry.variants.find((variant) => variant.id === entry.winner)?.value ?? null;
      return out;
    }, {}),
    banners: await require('./homeBanners').forSite()
  };
}

// ---- Events in ----
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|pingdom|monitor/i;
const recent = new Map();
function rateLimited(key, limit = 120) {
  const now = Date.now();
  const entry = recent.get(key) || { at: now, count: 0 };
  if (now - entry.at > 60000) {
    entry.at = now;
    entry.count = 0;
  }
  entry.count += 1;
  recent.set(key, entry);
  if (recent.size > 5000) for (const [name, value] of recent) if (now - value.at > 60000) recent.delete(name);
  return entry.count > limit;
}
const id = (value) => (/^[a-z0-9-]{8,40}$/i.test(String(value || '')) ? String(value) : '');
const short = (value, max = 120) => String(value || '').slice(0, max);

function sourceOf(input = {}) {
  if (input.utmSource) return { source: short(input.utmSource, 60).toLowerCase(), medium: short(input.utmMedium, 40).toLowerCase(), campaign: short(input.utmCampaign, 80) };
  let host = '';
  try {
    host = input.referrer ? new URL(input.referrer).hostname.replace(/^www\./, '') : '';
  } catch {
    host = '';
  }
  const own = (() => {
    try {
      return new URL(process.env.PUBLIC_SITE_URL || 'https://steelbarrelcreamery.com').hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  })();
  if (!host || host === own) return { source: 'direct', medium: '', campaign: '' };
  const known = [[/google\./, 'google', 'search'], [/bing\./, 'bing', 'search'], [/duckduckgo/, 'duckduckgo', 'search'], [/yahoo\./, 'yahoo', 'search'],
    [/facebook|fb\.com|fb\.me/, 'facebook', 'social'], [/instagram/, 'instagram', 'social'], [/t\.co$|twitter|x\.com/, 'x', 'social'], [/tiktok/, 'tiktok', 'social'], [/pinterest/, 'pinterest', 'social'], [/yelp/, 'yelp', 'referral']];
  const match = known.find(([pattern]) => pattern.test(host));
  return match ? { source: match[1], medium: match[2], campaign: '' } : { source: host, medium: 'referral', campaign: '' };
}

// Events are read a day at a time, so index the day (once, when MongoDB is in use).
let indexed = false;
function ensureIndex() {
  const mongoose = require('mongoose');
  if (indexed || mongoose.connection.readyState !== 1) return;
  indexed = true;
  mongoose.connection.collection('office_site_events').createIndex({ day: 1, type: 1 }).catch(() => { indexed = false; });
}

async function record(input = {}, { userAgent = '', ip = '' } = {}) {
  ensureIndex();
  if (BOT.test(userAgent)) return { ok: true, skipped: 'bot' };
  const settings = await getSettings();
  if (!settings.tracking) return { ok: true, skipped: 'off' };
  const anon = input.anon === true;
  const visitor = anon ? '' : id(input.visitor);
  const session = anon ? '' : id(input.session);
  const type = KINDS[input.type] ? input.type : '';
  if (!type || (!anon && (!visitor || !session)) || (anon && type === 'exposure')) return { ok: false };
  const ipKey = crypto.createHash('sha256').update(String(ip)).digest('hex').slice(0, 16);
  if (rateLimited(ipKey)) return { ok: false, skipped: 'busy' };
  const now = new Date();
  const doc = {
    day: localDay(now), at: now.toISOString(), type, visitor, session,
    path: short(String(input.path || '/').split('?')[0], 120),
    device: /mobi|android|iphone|ipad/i.test(userAgent) ? 'Phone' : 'Computer'
  };
  if (anon) doc.anon = true;
  // They allowed counting part-way through a page that was already counted.
  if (input.upgraded === true && type === 'view') doc.upgraded = true;
  if (!anon && input.newSession) Object.assign(doc, sourceOf(input), { landing: true });
  if (!anon && input.x && typeof input.x === 'object') {
    doc.x = Object.fromEntries(Object.entries(input.x).slice(0, 10).filter(([key, value]) => /^[a-z0-9-]{8,40}$/i.test(key) && /^[a-d]$/.test(String(value))).map(([key, value]) => [key, String(value)]));
  }
  if (type === 'purchase') {
    doc.orderId = short(input.orderId, 40);
    doc.value = Math.max(0, Math.min(10000, round(input.value)));
    // One per order, even if the confirmation page is reloaded.
    if (doc.orderId && (await events.list({ day: doc.day, type: 'purchase', orderId: doc.orderId })).length) return { ok: true, skipped: 'duplicate' };
  }
  if (type === 'exposure') doc.experiment = id(input.experiment);
  if (type === 'cart') doc.item = short(input.item, 80);
  await events.insert(doc);
  return { ok: true };
}

// ---- Reading events ----
async function eventsBetween(from, to) {
  const days = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  const chunks = await Promise.all(days.map((day) => events.list({ day })));
  return chunks.flat();
}

// Events with a visitor id, and how many page views to count (once per page).
const known = (list) => list.filter((event) => !event.anon);
const viewCount = (list) => list.filter((event) => event.type === 'view' && !event.upgraded).length;

function funnel(everyone) {
  const list = known(everyone);
  const visitors = (type) => new Set(list.filter((event) => event.type === type).map((event) => event.visitor)).size;
  const all = new Set(list.map((event) => event.visitor)).size;
  return { visitors: all, cart: visitors('cart'), checkout: visitors('checkout'), purchase: visitors('purchase') };
}

async function trafficReport({ from, to } = {}) {
  const end = validDay(to) ? to : localDay();
  const start = validDay(from) ? from : addDays(end, -29);
  if (start > end) throw fail('The start date is after the end date.');
  const length = Math.round((Date.parse(`${end}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / DAY) + 1;
  if (length > 366) throw fail('Choose up to a year at a time.');
  const list = await eventsBetween(start, end);
  const previousList = await eventsBetween(addDays(start, -length), addDays(start, -1));
  const summary = (everything) => {
    const items = known(everything);
    const views = items.filter((event) => event.type === 'view');
    const sessions = new Set(items.map((event) => event.session)).size;
    const orders = everything.filter((event) => event.type === 'purchase');
    const sessionViews = {};
    for (const event of views) sessionViews[event.session] = (sessionViews[event.session] || 0) + 1;
    const bounced = Object.values(sessionViews).filter((count) => count === 1).length;
    const purchasers = new Set(known(orders).map((event) => event.visitor)).size;
    const visitors = new Set(items.map((event) => event.visitor)).size;
    return {
      visitors, sessions, views: viewCount(everything), anonViews: viewCount(everything.filter((event) => event.anon)), orders: orders.length, revenue: round(orders.reduce((sum, event) => sum + Number(event.value || 0), 0)),
      conversion: visitors ? Math.round((purchasers / visitors) * 1000) / 10 : 0,
      bounce: sessions ? Math.round((bounced / sessions) * 100) : 0,
      pagesPerSession: sessions ? Math.round((views.length / sessions) * 10) / 10 : 0
    };
  };
  const byDay = [];
  for (let day = start; day <= end; day = addDays(day, 1)) {
    const items = list.filter((event) => event.day === day);
    byDay.push({ start: day, visitors: new Set(known(items).map((event) => event.visitor)).size, views: viewCount(items), orders: items.filter((event) => event.type === 'purchase').length });
  }
  const count = (items, keyOf, limit = 10, byViews = false) => {
    const map = new Map();
    for (const event of items) {
      const key = keyOf(event);
      if (!key) continue;
      const entry = map.get(key) || { label: key, sessions: new Set(), visitors: new Set(), views: 0 };
      if (!event.anon) {
        entry.sessions.add(event.session);
        entry.visitors.add(event.visitor);
      }
      entry.views += event.type === 'view' && !event.upgraded ? 1 : 0;
      map.set(key, entry);
    }
    return [...map.values()].map((entry) => ({ label: entry.label, sessions: entry.sessions.size, visitors: entry.visitors.size, views: entry.views }))
      .sort((a, b) => (byViews ? b.views - a.views : b.sessions - a.sessions || b.views - a.views)).slice(0, limit);
  };
  const landings = list.filter((event) => event.landing);
  // Orders by where the visit came from (the session's first page).
  const sessionSource = new Map(landings.map((event) => [event.session, event.source || 'direct']));
  const sources = count(landings, (event) => event.source || 'direct').map((row) => {
    const orders = list.filter((event) => event.type === 'purchase' && sessionSource.get(event.session) === row.label);
    return { ...row, orders: orders.length, revenue: round(orders.reduce((sum, event) => sum + Number(event.value || 0), 0)) };
  });
  return {
    from: start, to: end,
    totals: summary(list), previous: summary(previousList),
    days: byDay,
    funnel: funnel(list),
    sources,
    campaigns: count(landings.filter((event) => event.campaign), (event) => `${event.campaign} (${event.source})`),
    pages: count(list.filter((event) => event.type === 'view'), (event) => event.path, 12, true),
    landingPages: count(landings, (event) => event.path, 8),
    devices: count(known(list), (event) => event.device)
  };
}

// ---- A/B results ----
// Normal CDF, for "chance this version beats the original".
function normalCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}
function chanceToBeat(control, variant) {
  if (!control.visitors || !variant.visitors) return null;
  const p1 = control.converted / control.visitors;
  const p2 = variant.converted / variant.visitors;
  const se = Math.sqrt((p1 * (1 - p1)) / control.visitors + (p2 * (1 - p2)) / variant.visitors);
  if (!se) return p2 > p1 ? 100 : p2 < p1 ? 0 : 50;
  return Math.round(normalCdf((p2 - p1) / se) * 100);
}

async function results(experimentId) {
  const experiment = await experiments.get(experimentId);
  if (!experiment) throw fail('That test was not found.', 404);
  if (!experiment.startedAt) return { experiment, variants: experiment.variants.map((variant) => ({ ...variant, visitors: 0, converted: 0, rate: 0, revenue: 0, chance: null })), days: 0 };
  const from = localDay(experiment.startedAt);
  const to = experiment.endedAt ? localDay(experiment.endedAt) : localDay();
  const list = await eventsBetween(from, to > addDays(from, 365) ? addDays(from, 365) : to);
  const goalType = experiment.goal || 'purchase';
  // Each visitor counts for the version they first saw.
  const seen = new Map();
  for (const event of list.filter((entry) => entry.type === 'exposure' && entry.experiment === experimentId).sort((a, b) => String(a.at).localeCompare(String(b.at)))) {
    const variant = event.x?.[experimentId];
    if (variant && !seen.has(event.visitor)) seen.set(event.visitor, { variant, at: event.at });
  }
  const converted = new Set();
  const revenue = new Map();
  for (const event of list) {
    const exposure = seen.get(event.visitor);
    if (!exposure || event.at < exposure.at) continue;
    if (event.type === goalType) converted.add(event.visitor);
    if (event.type === 'purchase') revenue.set(event.visitor, (revenue.get(event.visitor) || 0) + Number(event.value || 0));
  }
  const rows = experiment.variants.map((variant) => {
    const visitors = [...seen.entries()].filter(([, entry]) => entry.variant === variant.id).map(([visitor]) => visitor);
    const done = visitors.filter((visitor) => converted.has(visitor)).length;
    const money = round(visitors.reduce((sum, visitor) => sum + (revenue.get(visitor) || 0), 0));
    return { ...variant, visitors: visitors.length, converted: done, rate: visitors.length ? Math.round((done / visitors.length) * 1000) / 10 : 0, revenue: money, perVisitor: visitors.length ? round(money / visitors.length) : 0 };
  });
  const control = rows[0];
  for (const row of rows.slice(1)) row.chance = chanceToBeat(control, row);
  control.chance = null;
  const days = Math.max(1, Math.round((Date.parse(experiment.endedAt || new Date().toISOString()) - Date.parse(experiment.startedAt)) / DAY));
  const total = rows.reduce((sum, row) => sum + row.visitors, 0);
  const best = rows.slice(1).filter((row) => row.chance !== null).sort((a, b) => b.chance - a.chance)[0];
  let verdict = 'Not enough visitors yet.';
  if (total >= 100 && best) {
    if (best.chance >= 95) verdict = `${best.name} is very likely better than ${control.name} (${best.chance}% chance).`;
    else if (best.chance <= 5) verdict = `${control.name} is very likely better than the other versions.`;
    else verdict = 'No clear winner yet. Keep it running.';
  }
  return { experiment, variants: rows, days, total, verdict };
}

module.exports = {
  SLOTS, GOALS, getSettings, saveSettings, publicConfig, record, sourceOf, trafficReport,
  listExperiments, saveExperiment, setStatus, removeExperiment, results, chanceToBeat, localDay, cleanExperiment
};
