// Display options people can turn on to make the website easier to see and use.
// Same site, same content: the choices are classes and a text size on <html>, styled
// in access.css. Not used on back-office pages.
import { useEffect, useState } from 'react';

const KEY = 'sb_display';
export const TEXT_SIZES = [100, 115, 130, 150];
export const DEFAULTS = { text: 100, contrast: false, font: false, links: false, still: false };
export const EASY = { text: 130, contrast: true, font: true, links: true, still: true };
const listeners = new Set();
const staffPage = () => /^\/(admin|live-orders|party-orders)(\/|$)/.test(window.location.pathname);

function clean(value) {
  const input = value && typeof value === 'object' ? value : {};
  return {
    text: TEXT_SIZES.includes(input.text) ? input.text : 100,
    ...Object.fromEntries(['contrast', 'font', 'links', 'still'].map((key) => [key, input[key] === true]))
  };
}
let settings = (() => {
  try {
    return clean(JSON.parse(window.localStorage.getItem(KEY) || 'null'));
  } catch {
    return { ...DEFAULTS };
  }
})();

function apply() {
  if (staffPage()) return;
  const root = document.documentElement;
  root.style.fontSize = settings.text === 100 ? '' : `${settings.text}%`;
  root.classList.toggle('view-large', settings.text > 100);
  ['contrast', 'font', 'links', 'still'].forEach((key) => root.classList.toggle(`view-${key}`, settings[key]));
}
if (typeof window !== 'undefined') apply();

export const isEasy = (value) => Object.keys(EASY).every((key) => value[key] === EASY[key]);
export function saveDisplay(next) {
  settings = clean(next);
  try {
    if (JSON.stringify(settings) === JSON.stringify(DEFAULTS)) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // private mode: lasts until the page closes
  }
  apply();
  listeners.forEach((listener) => listener(settings));
}
// Moving things (carousels) should hold still.
export const prefersStill = () => settings.still || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const openDisplayOptions = () => window.dispatchEvent(new Event('sb-display-options'));

export function useDisplay() {
  const [value, setValue] = useState(settings);
  useEffect(() => {
    listeners.add(setValue);
    return () => listeners.delete(setValue);
  }, []);
  return value;
}
