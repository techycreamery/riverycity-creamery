// Website traffic and A/B tests, on the site's side.
//
// - Only for people who allowed it (./cookieConsent.js): a random visitor id (kept
//   in this browser) and a visit id (new after 30 minutes away). No names or emails.
//   Everyone else's events carry no id, nothing is saved in their browser, and they
//   see the site without A/B test versions.
// - Events: page views, add to cart, start checkout, order placed, and which
//   A/B test version someone saw. They go to our own server (Reports → Traffic)
//   and, when a Google Analytics id is set and the person allowed it, to Google.
// - Nothing is tracked on back-office or staff pages.
import { useEffect, useState } from 'react';
import { allows, onConsentChange } from './cookieConsent';

const VISITOR_KEY = 'sb_vid';
const SESSION_KEY = 'sb_sid';
const ASSIGN_KEY = 'sb_ab';
const SEEN_KEY = 'sb_ab_seen';
const SESSION_MINUTES = 30;

const CONFIG_KEY = 'sb_cfg';
// The last settings seen this visit, so test versions show at once on later pages
// (no flash of the original); refreshed from the server on every page load.
let config = (() => {
  try {
    return JSON.parse(window.sessionStorage.getItem(CONFIG_KEY) || 'null');
  } catch {
    return null;
  }
})();
let configPromise = null;
const listeners = new Set();

const randomId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);
// Decided once per page load, so a test version never swaps in while someone reads.
const inTests = allows('visits');
const staffPage = () => /^\/(admin|live-orders|party-orders)(\/|$)/.test(window.location.pathname);

function storage(kind) {
  try {
    return kind === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

function visitorId() {
  const store = storage('local');
  let id = store?.getItem(VISITOR_KEY);
  if (!id) {
    id = randomId();
    store?.setItem(VISITOR_KEY, id);
  }
  return id;
}

// { id, fresh } — fresh when this is the first event of a new visit.
function sessionId() {
  const store = storage('local');
  const now = Date.now();
  let saved = null;
  try {
    saved = JSON.parse(store?.getItem(SESSION_KEY) || 'null');
  } catch {
    saved = null;
  }
  const fresh = !saved || now - saved.at > SESSION_MINUTES * 60000;
  const id = fresh ? randomId() : saved.id;
  store?.setItem(SESSION_KEY, JSON.stringify({ id, at: now }));
  return { id, fresh };
}

// ---- A/B versions ----
function hashToUnit(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 10000) / 10000;
}
function assignments() {
  try {
    return JSON.parse(storage('local')?.getItem(ASSIGN_KEY) || '{}');
  } catch {
    return {};
  }
}
function assignmentFor(experiment) {
  const saved = assignments();
  if (saved[experiment.id] && experiment.variants.some((variant) => variant.id === saved[experiment.id])) return saved[experiment.id];
  const total = experiment.variants.reduce((sum, variant) => sum + variant.weight, 0) || 1;
  let point = hashToUnit(`${visitorId()}:${experiment.id}`) * total;
  let chosen = experiment.variants[0].id;
  for (const variant of experiment.variants) {
    if (point < variant.weight) {
      chosen = variant.id;
      break;
    }
    point -= variant.weight;
  }
  saved[experiment.id] = chosen;
  storage('local')?.setItem(ASSIGN_KEY, JSON.stringify(saved));
  return chosen;
}
// The versions this visitor is in, for every event.
function activeAssignments() {
  const out = {};
  if (!inTests) return out;
  for (const experiment of config?.experiments || []) out[experiment.id] = assignmentFor(experiment);
  return out;
}

// ---- Sending ----
function send(type, data = {}) {
  if (staffPage()) return;
  if (config && config.tracking === false) return;
  const params = new URLSearchParams(window.location.search);
  const session = allows('visits') ? sessionId() : null;
  const body = session
    ? { type, visitor: visitorId(), session: session.id, path: window.location.pathname, x: activeAssignments(), ...data }
    : { type, anon: true, path: window.location.pathname, ...data };
  if (session?.fresh) {
    Object.assign(body, {
      newSession: true, referrer: document.referrer || '',
      utmSource: params.get('utm_source') || '', utmMedium: params.get('utm_medium') || '', utmCampaign: params.get('utm_campaign') || ''
    });
  }
  const payload = JSON.stringify(body);
  try {
    if (navigator.sendBeacon && navigator.sendBeacon('/api/t', new Blob([payload], { type: 'text/plain' }))) return;
  } catch {
    // fall through to fetch
  }
  fetch('/api/t', { method: 'POST', body: payload, headers: { 'Content-Type': 'text/plain' }, keepalive: true }).catch(() => {});
}

const tagManager = () => /^GTM-/.test(window.__sbGa || '');

// Sends one event to Google. With a Google Analytics ID it goes through gtag;
// with a Tag Manager container it is pushed to the dataLayer as
// { event, ...details } (shop events under `ecommerce`, as GA4 tags expect),
// for the container's triggers to pick up.
function googleEvent(name, params = {}) {
  if (!window.__sbGa || !allows('google')) return;
  if (tagManager()) {
    const { items, currency, value, transaction_id: transactionId, ...rest } = params;
    const shop = currency !== undefined;
    if (shop) window.dataLayer.push({ ecommerce: null });
    window.dataLayer.push({
      event: name,
      ...rest,
      ...(shop ? { ecommerce: { currency, value, ...(transactionId ? { transaction_id: transactionId } : {}), ...(items ? { items } : {}) } } : {}),
    });
    return;
  }
  if (window.gtag) window.gtag('event', name, params);
}
function loadGoogle(id) {
  if (!id || !allows('google') || staffPage() || window.__sbGa) return;
  window.__sbGa = id;
  window.dataLayer = window.dataLayer || [];
  const script = document.createElement('script');
  script.async = true;
  window.gtag = function gtagShim() {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer.push(arguments);
  };
  // Visit counts only: nothing for advertising, whatever is set up on Google's side.
  window.gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
  if (/^GTM-/.test(id)) {
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    script.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(id)}`;
  } else {
    window.gtag('js', new Date());
    // Page views are sent by us on each page change (the site doesn't reload between pages).
    window.gtag('config', id, { send_page_view: false });
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  }
  document.head.appendChild(script);
}

export function loadSiteConfig() {
  if (!configPromise) {
    configPromise = fetch('/api/site-config')
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null)
      .then((payload) => {
        config = payload || config || { gaId: '', tracking: true, experiments: [], winners: {} };
        try {
          if (payload) window.sessionStorage.setItem(CONFIG_KEY, JSON.stringify(payload));
        } catch {
          // private mode: no cache
        }
        loadGoogle(config.gaId);
        listeners.forEach((listener) => listener(config));
        return config;
      });
  }
  return configPromise;
}

// Call on every page change.
const googlePageView = () => googleEvent('page_view', { page_path: window.location.pathname, page_location: window.location.href, page_title: document.title });
export async function trackPageView() {
  await loadSiteConfig();
  send('view');
  googlePageView();
}
// Someone just made or changed their cookie choice: start with the page they're on.
onConsentChange((now, before) => {
  loadSiteConfig().then(() => {
    if (now.visits && !before.visits) send('view', { upgraded: true });
    if (now.google && !before.google) {
      loadGoogle(config.gaId);
      googlePageView();
    }
  });
});
export function trackAddToCart(item = {}) {
  loadSiteConfig().then(() => {
    send('cart', { item: [item.flavor, item.size || item.name].filter(Boolean).join(' ') });
    googleEvent('add_to_cart', { currency: 'USD', value: Number(item.price || 0) * Number(item.quantity || 1), items: [{ item_name: item.flavor || item.name, item_variant: item.size || '', price: Number(item.price || 0), quantity: Number(item.quantity || 1) }] });
  });
}
export function trackCheckout(value = 0) {
  loadSiteConfig().then(() => {
    send('checkout');
    googleEvent('begin_checkout', { currency: 'USD', value: Number(value || 0) });
  });
}
export function trackPurchase(order = {}) {
  const orderId = String(order._id || order.id || order.reference || '');
  if (!orderId) return;
  const key = `sb_bought_${orderId}`;
  if (storage('local')?.getItem(key)) return;
  storage('local')?.setItem(key, '1');
  loadSiteConfig().then(() => {
    send('purchase', { orderId: orderId.slice(-40), value: Number(order.total || 0) });
    googleEvent('purchase', { transaction_id: orderId, currency: 'USD', value: Number(order.total || 0) });
  });
}

// The site's settings from the server, for things other than tests (the home page's
// banners). `ready` turns true once they're in, or after a short wait without them.
export function useSiteConfig(waitMs = 700) {
  const [state, setState] = useState(() => ({ config, ready: Boolean(config) }));
  useEffect(() => {
    let alive = true;
    const update = (next) => {
      if (alive) setState({ config: next, ready: true });
    };
    loadSiteConfig().then(update);
    const timer = setTimeout(() => alive && setState((current) => (current.ready ? current : { ...current, ready: true })), waitMs);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [waitMs]);
  return state;
}

// What a test slot shows for this visitor: the test version's value, the winner
// of an ended test, or `fallback` (the site as it is). Records that they saw it.
export function useSlot(slot, fallback) {
  const [current, setCurrent] = useState(() => (config ? resolve(slot, fallback) : { value: fallback, ready: false }));
  useEffect(() => {
    let alive = true;
    const update = (next) => {
      if (alive) setCurrent(resolve(slot, fallback, next));
    };
    if (config) update(config);
    else loadSiteConfig().then(update);
    listeners.add(update);
    return () => {
      alive = false;
      listeners.delete(update);
    };
  }, [slot, fallback]);
  useEffect(() => {
    if (!current.experiment || staffPage()) return;
    // One "saw it" per visit per test.
    const store = storage('session');
    const seen = new Set(JSON.parse(store?.getItem(SEEN_KEY) || '[]'));
    if (seen.has(current.experiment)) return;
    seen.add(current.experiment);
    store?.setItem(SEEN_KEY, JSON.stringify([...seen]));
    send('exposure', { experiment: current.experiment });
  }, [current.experiment]);
  return current.value;
}
function resolve(slot, fallback, source = config) {
  const experiment = source?.experiments?.find((entry) => entry.slot === slot);
  if (experiment && !inTests) return { value: fallback, ready: true };
  if (experiment) {
    const chosen = assignmentFor(experiment);
    const variant = experiment.variants.find((entry) => entry.id === chosen);
    const value = variant && variant.value !== null && variant.value !== '' && chosen !== 'a' ? variant.value : fallback;
    return { value, experiment: experiment.id, ready: true };
  }
  const winner = source?.winners?.[slot];
  return { value: winner !== undefined && winner !== null && winner !== '' ? winner : fallback, ready: Boolean(source) };
}
