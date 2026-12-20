import { useCallback, useMemo, useState } from 'react';

export function readAdminSession() {
  try {
    return JSON.parse(localStorage.getItem('riverCityAdminSession') || 'null');
  } catch {
    return null;
  }
}

export function logoutAdmin() {
  localStorage.removeItem('riverCityAdminSession');
  localStorage.removeItem(PLACE_KEY);
  localStorage.removeItem(STOCK_STORE_KEY);
  window.location.assign('/admin/login');
}

export const currency = (value) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(value || 0));

export function shortDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

// "2026-12-18T12:00" -> "Fri, Dec 18, 12:00 PM"
export function pickupLabel(value) {
  if (!value) return '';
  const [day, time] = String(value).split('T');
  const date = new Date(`${day}T12:00:00`);
  const [hour, minute] = (time || '00:00').split(':').map(Number);
  const clock = `${((hour + 11) % 12) + 1}:${String(minute).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
  return `${date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}, ${clock}`;
}

export function whenLabel(order) {
  if (order.fulfillmentMethod === 'delivery') return order.deliveryWindow ? `Delivery ${order.deliveryWindow}` : 'Delivery (no time yet)';
  const at = order.storeName ? ` at ${order.storeName}` : '';
  return order.pickupTime ? `Pickup${at} ${pickupLabel(order.pickupTime)}` : `Pickup${at} (no time yet)`;
}

export function itemLine(item) {
  return `${item.quantity} x ${[item.flavor, item.size].filter(Boolean).join(' ') || item.name}`;
}

export function customerName(order) {
  const customer = order.customer || {};
  return customer.fullName || [customer.firstName, customer.lastName].filter(Boolean).join(' ') || customer.email || 'Customer';
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// The place the back office is looking at (a store, a group of stores, or the
// whole company), chosen with the switcher at the top. Sent with every request;
// the server only answers for places the person may see.
const PLACE_KEY = 'sb_admin_place';
export function readAdminPlace() {
  try {
    return localStorage.getItem(PLACE_KEY) || '';
  } catch {
    return '';
  }
}
export function saveAdminPlace(key) {
  try {
    if (key) localStorage.setItem(PLACE_KEY, key);
    else localStorage.removeItem(PLACE_KEY);
  } catch {
    // private mode: the server's default place is used
  }
}

// The store the stock screens count at, when the place has several ("Counting at").
const STOCK_STORE_KEY = 'sb_stock_store';
export function readStockStore() {
  try {
    return localStorage.getItem(STOCK_STORE_KEY) || '';
  } catch {
    return '';
  }
}
export function saveStockStore(id) {
  try {
    if (id) localStorage.setItem(STOCK_STORE_KEY, id);
    else localStorage.removeItem(STOCK_STORE_KEY);
  } catch {
    // the server picks
  }
}

// Fetch helper for /api/admin with the login token. A 401 sends you back to login.
export function useAdminApi() {
  const [session] = useState(readAdminSession);
  const [place] = useState(readAdminPlace);
  const [stockStore] = useState(readStockStore);
  const headers = useMemo(() => ({
    ...(session?.token ? { Authorization: `Bearer ${session.token}` } : {}),
    ...(place ? { 'X-Place': place } : {}),
    ...(stockStore ? { 'X-Stock-Store': stockStore } : {})
  }), [session, place, stockStore]);

  const request = useCallback(
    async (path, { method = 'GET', body } = {}) => {
      const response = await fetch(`/api/admin${path}`, {
        method,
        headers: { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined
      });
      const text = await response.text();
      let payload = {};
      try {
        payload = text ? JSON.parse(text) : {};
      } catch {
        throw new Error("Can't reach the server right now. Is the API running?");
      }
      if (response.status === 401) {
        logoutAdmin();
        throw new Error('Please log in again.');
      }
      if (!response.ok) throw new Error(payload.error || 'Request failed.');
      return payload;
    },
    [headers]
  );

  return { session, request, authHeaders: headers };
}
