import { useEffect, useMemo, useState } from 'react';
import { isHiddenOrderFilter } from './hiddenProducts';
import { HOLIDAY_END, HOLIDAY_FILTER, HOLIDAY_START, SEASONAL_FILTER } from './seasonal';

// The order page's quick filters and product order. Staff arrange them in the
// back office (Order page), saved on the server; until they do, these built-in
// filters are used, the same ones the page always had.

const pad = (n) => String(n).padStart(2, '0');
const monthDay = ({ month, day }) => `${pad(month)}-${pad(day)}`;

const BUILT_IN_FILTERS = [
  { name: HOLIDAY_FILTER, showFrom: monthDay(HOLIDAY_START), showUntil: monthDay(HOLIDAY_END) },
  { name: SEASONAL_FILTER },
  { name: 'Prepackaged' },
  { name: 'Bundles' },
  { name: 'Ice Cream Sandwiches' },
  { name: 'Cakes' },
  { name: 'Cones and Toppings' },
  { name: 'Party Boxes' },
  { name: 'Affogato' },
  { name: 'Containers and Extras' }
].filter((filter) => !isHiddenOrderFilter(filter.name));

const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'filter';

function belongsTo(product, name) {
  return product.quickFilter === name || (product.filterTags || []).includes(name);
}

// The built-in layout: each product in its own category and its seasonal tags,
// in menu order (holiday shoppers see cakes and party boxes before pints).
export function defaultLayout(products) {
  const filters = BUILT_IN_FILTERS.map((filter) => {
    let members = products.filter((product) => belongsTo(product, filter.name));
    if (filter.name === HOLIDAY_FILTER) {
      members = [...members.filter((product) => product.kind !== 'take-home'), ...members.filter((product) => product.kind === 'take-home')];
    }
    return { id: slug(filter.name), ...filter, products: members.map((product) => product.productKey) };
  });
  return { filters, all: products.map((product) => product.productKey) };
}

// The saved layout, fitted to today's products: products that no longer exist
// drop out, and products added since it was saved go where the built-in
// layout would put them (at the end).
export function resolveLayout(products, saved) {
  const defaults = defaultLayout(products);
  if (!saved || !Array.isArray(saved.filters)) return defaults;
  const keys = new Set(products.map((product) => product.productKey));
  const known = new Set(saved.known || []);
  const fresh = products.filter((product) => !known.has(product.productKey)).map((product) => product.productKey);
  const filters = saved.filters.map((filter) => {
    const kept = (filter.products || []).filter((key) => keys.has(key));
    const builtIn = defaults.filters.find((entry) => entry.name === filter.name) || defaults.filters.find((entry) => entry.id === filter.id);
    const added = builtIn ? fresh.filter((key) => builtIn.products.includes(key) && !kept.includes(key)) : [];
    return { ...filter, products: [...kept, ...added] };
  });
  const savedAll = (saved.all || []).filter((key) => keys.has(key));
  const all = [...savedAll, ...products.map((product) => product.productKey).filter((key) => !savedAll.includes(key))];
  return { filters, all, allSort: saved.allSort || { sort: 'manual' } };
}

// Is today inside the filter's dates? A window like 12-01 to 01-15 wraps the new year.
export function isShowing(filter, date = new Date()) {
  if (!filter.showFrom || !filter.showUntil) return true;
  const today = `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return filter.showFrom <= filter.showUntil
    ? today >= filter.showFrom && today <= filter.showUntil
    : today >= filter.showFrom || today <= filter.showUntil;
}

// The filters a customer sees today: in their dates and not empty.
export function visibleFilters(layout, date = new Date()) {
  return layout.filters.filter((filter) => filter.products.length && isShowing(filter, date));
}

// The filter a link asks for. Links use the website's own names (Prepackaged); a filter
// keeps its id when staff rename it, so those still find it (Prepackaged → Ice Cream).
export function filterFor(filters, wanted) {
  const text = String(wanted || '').trim().toLowerCase();
  if (!text) return undefined;
  return filters.find((filter) => filter.name.toLowerCase() === text) || filters.find((filter) => filter.id === slug(text));
}

let loaded;
let request;

function loadSavedLayout() {
  if (loaded !== undefined) return Promise.resolve(loaded);
  if (!request) {
    request = fetch('/api/menu/order-layout')
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('layout'))))
      .then((data) => {
        loaded = data?.layout || null;
        return loaded;
      })
      .catch(() => {
        request = null;
        return null;
      });
  }
  return request;
}

// The layout the order page shows: built-in at first, then the saved one once it loads.
export function useOrderLayout(products) {
  const [saved, setSaved] = useState(() => (loaded === undefined ? null : loaded));
  const [ready, setReady] = useState(loaded !== undefined);
  useEffect(() => {
    let live = true;
    loadSavedLayout().then((layout) => {
      if (!live) return;
      setSaved(layout);
      setReady(true);
    });
    return () => {
      live = false;
    };
  }, []);
  const layout = useMemo(() => resolveLayout(products, saved), [products, saved]);
  return { layout, ready };
}
