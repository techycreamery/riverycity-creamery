import { useEffect, useState } from 'react';
import pintIcon from '../assets/pint_icon.svg';
import quartIcon from '../assets/quart_icon.svg';
import halfGallonIcon from '../assets/half_gallon_icon.svg';
import { readStoreChoice } from '../components/storeChoice';

// Pints, quarts and half gallons. The real list comes from the server
// (GET /api/menu/sizes, from TAKE_HOME_SIZE_LIST in server/lib/pricing.js): to
// add or change a size, change it there. This copy is only shown until that
// loads, or if it can't; server/scripts/pricing.test.cjs checks it still matches.
const takeHomeSizes = [
  { name: 'Pint', price: 7.95 },
  { name: 'Quart', price: 11.95 },
  { name: 'Half Gallon', price: 17.95, short: '½ Gal' }
];

const ICONS = { Pint: pintIcon, Quart: quartIcon, 'Half Gallon': halfGallonIcon };

// The size icons a product's purchase lines can pick (back office Products).
export const BUILT_IN_SIZE_ICONS = [
  { id: 'pint', label: 'Pint', src: pintIcon },
  { id: 'quart', label: 'Quart', src: quartIcon },
  { id: 'half-gallon', label: 'Half gallon', src: halfGallonIcon }
];
const BUILT_IN_BY_ID = Object.fromEntries(BUILT_IN_SIZE_ICONS.map((icon) => [icon.id, icon.src]));

// A purchase line's icon as a picture address: a built-in icon, or an upload.
export function purchaseLineIcon(icon) {
  if (!icon) return '';
  return BUILT_IN_BY_ID[icon] || (/^(\/api\/|https:\/\/)/.test(icon) ? icon : '');
}

// A new size shows the pint icon until it gets its own.
export function sizeIcon(name) {
  return ICONS[name] || pintIcon;
}

function withIcons(list) {
  return list.map((size) => ({ ...size, icon: purchaseLineIcon(size.icon) || sizeIcon(size.name) }));
}

const validSizes = (list) =>
  (Array.isArray(list) ? list : []).filter((size) => size && typeof size.name === 'string' && size.name && Number.isFinite(size.price));

// Flavors whose product has its own sizes: { flavor: [{ name, price, short, icon }] }.
let byFlavor = {};
// Flavors with a product: { flavor: { online, available, reason, photos, photoStyle } }.
let statusByFlavor = {};
const flavorKey = (name) => String(name || '').trim().toLowerCase();

export const fallbackTakeHomeSizes = withIcons(takeHomeSizes);

let loaded = null;
let request = null;

// Prices and "sold out" are the customer's chosen store's (each store sets its
// own); picking another store loads them again.
const listeners = new Set();
if (typeof window !== 'undefined') {
  window.addEventListener('steel-barrel-store-changed', () => {
    loaded = null;
    request = null;
    loadTakeHomeSizes().then((list) => listeners.forEach((listener) => listener(list)));
  });
}

export function loadTakeHomeSizes() {
  if (loaded) return Promise.resolve(loaded);
  if (!request) {
    const store = readStoreChoice();
    request = fetch(`/api/menu/sizes${store ? `?store=${encodeURIComponent(store)}` : ''}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('sizes'))))
      .then((data) => {
        const list = validSizes(data?.takeHome);
        if (!list.length) throw new Error('sizes');
        byFlavor = Object.fromEntries(
          Object.entries(data?.byFlavor || {})
            .map(([flavor, sizes]) => [flavorKey(flavor), withIcons(validSizes(sizes))])
            .filter(([, sizes]) => sizes.length)
        );
        statusByFlavor = Object.fromEntries(
          Object.entries(data?.status || {})
            .filter(([, status]) => status && typeof status === 'object')
            .map(([flavor, status]) => [flavorKey(flavor), status])
        );
        // A new array each load, so screens showing it redraw with the new store's prices.
        loaded = withIcons(list);
        return loaded;
      })
      .catch(() => {
        request = null;
        return fallbackTakeHomeSizes;
      });
  }
  return request;
}

// A flavor's product settings (for sale online, available and why not, its
// pictures), or null when it has no product or they haven't loaded yet.
export function flavorStatus(flavor) {
  return statusByFlavor[flavorKey(flavor)] || null;
}

// A flavor's own sizes when its product has them, otherwise the usual list.
export function sizesForFlavor(flavor, usual = loaded || fallbackTakeHomeSizes) {
  return byFlavor[flavorKey(flavor)] || usual;
}

// The take-home sizes, in display order: [{ name, price, short?, icon }].
// Give a flavor to get that flavor's sizes.
export function useTakeHomeSizes(flavor) {
  const usual = useUsualSizes();
  return flavor ? sizesForFlavor(flavor, usual) : usual;
}

function useUsualSizes() {
  const [sizes, setSizes] = useState(() => loaded || fallbackTakeHomeSizes);
  useEffect(() => {
    let live = true;
    loadTakeHomeSizes().then((list) => {
      if (live) setSizes(list);
    });
    const onStore = (list) => setSizes(list);
    listeners.add(onStore);
    return () => {
      live = false;
      listeners.delete(onStore);
    };
  }, []);
  return sizes;
}

export function useTakeHomeSizeNames() {
  return useTakeHomeSizes().map((size) => size.name);
}
