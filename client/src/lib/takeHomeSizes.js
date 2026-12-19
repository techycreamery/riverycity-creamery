import { useEffect, useState } from 'react';
import pintIcon from '../assets/pint_icon.svg';
import quartIcon from '../assets/quart_icon.svg';
import halfGallonIcon from '../assets/half_gallon_icon.svg';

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

// A new size shows the pint icon until it gets its own.
export function sizeIcon(name) {
  return ICONS[name] || pintIcon;
}

function withIcons(list) {
  return list.map((size) => ({ ...size, icon: sizeIcon(size.name) }));
}

export const fallbackTakeHomeSizes = withIcons(takeHomeSizes);

let loaded = null;
let request = null;

export function loadTakeHomeSizes() {
  if (loaded) return Promise.resolve(loaded);
  if (!request) {
    request = fetch('/api/menu/sizes')
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('sizes'))))
      .then((data) => {
        const list = (Array.isArray(data?.takeHome) ? data.takeHome : []).filter(
          (size) => size && typeof size.name === 'string' && size.name && Number.isFinite(size.price)
        );
        if (!list.length) throw new Error('sizes');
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

// The take-home sizes, in display order: [{ name, price, short?, icon }].
export function useTakeHomeSizes() {
  const [sizes, setSizes] = useState(() => loaded || fallbackTakeHomeSizes);
  useEffect(() => {
    let live = true;
    loadTakeHomeSizes().then((list) => {
      if (live) setSizes(list);
    });
    return () => {
      live = false;
    };
  }, []);
  return sizes;
}

export function useTakeHomeSizeNames() {
  return useTakeHomeSizes().map((size) => size.name);
}
