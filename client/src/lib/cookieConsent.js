// Cookie choices for the website (the banner, Cookie settings and /cookies).
//
// Two things are optional, and both are off until the person says yes:
//   visits  our own visit counts and A/B tests (a random id kept in the browser)
//   google  Google Analytics
// Everything else kept in the browser is needed for the cart, sign-in and checkout.
// A browser that sends Global Privacy Control counts as "no" to both, always.
// The choice is asked for again after 12 months.
import { useEffect, useState } from 'react';

const KEY = 'sb_consent';
const VERSION = 1;
const MAX_AGE = 365 * 86400000;
const OFF = { visits: false, google: false };
// What each choice saves in the browser, removed when it's turned off.
const VISIT_KEYS = ['sb_vid', 'sb_sid', 'sb_ab'];
const listeners = new Set();

export const privacySignal = () => typeof navigator !== 'undefined' && navigator.globalPrivacyControl === true;

function read() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) || 'null');
    if (!saved || saved.version !== VERSION || Date.now() - Date.parse(saved.at) > MAX_AGE) return null;
    return { visits: saved.visits === true, google: saved.google === true };
  } catch {
    return null;
  }
}
let choice = read();

export const hasChosen = () => Boolean(choice) || privacySignal();
export const currentChoice = () => (privacySignal() || !choice ? OFF : choice);
export const allows = (kind) => currentChoice()[kind] === true;
export function onConsentChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function clearVisits() {
  try {
    VISIT_KEYS.forEach((key) => window.localStorage.removeItem(key));
    window.sessionStorage.removeItem('sb_ab_seen');
  } catch {
    // storage blocked: nothing was saved
  }
}
function clearGoogle() {
  // Google sets its cookies on the widest domain it can, so clear each level.
  const parts = window.location.hostname.split('.');
  const domains = ['', ...parts.map((_, index) => `; domain=.${parts.slice(index).join('.')}`)];
  document.cookie.split(';').map((entry) => entry.split('=')[0].trim()).filter((name) => /^_(ga|gid|gat|gcl)/.test(name))
    .forEach((name) => domains.forEach((domain) => {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${domain}`;
    }));
}
function clearRefused() {
  if (!allows('visits')) clearVisits();
  if (!allows('google')) clearGoogle();
}
// Also cleans up ids saved before the site asked.
if (typeof window !== 'undefined') clearRefused();

export function saveChoice(next) {
  const before = currentChoice();
  choice = { visits: next.visits === true, google: next.google === true };
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ version: VERSION, at: new Date().toISOString(), ...choice }));
  } catch {
    // private mode: the choice lasts until the page closes
  }
  const now = currentChoice();
  clearRefused();
  listeners.forEach((listener) => listener(now, before));
  // Google's script can't be unloaded, so a "no" after a "yes" reloads the page without it.
  if (before.google && !now.google && window.__sbGa) window.location.reload();
}

// Opens Cookie settings from anywhere (footer, the cookie policy).
export const openCookieSettings = () => window.dispatchEvent(new Event('sb-cookie-settings'));

export function useCookieChoice() {
  const [state, setState] = useState(() => ({ ...currentChoice(), chosen: hasChosen() }));
  useEffect(() => onConsentChange(() => setState({ ...currentChoice(), chosen: hasChosen() })), []);
  return state;
}
