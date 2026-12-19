import Constants from 'expo-constants';

// The server the app talks to. Set EXPO_PUBLIC_API_BASE_URL (or app.json
// extra.apiBaseUrl); defaults to the live site.
export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_BASE_URL ||
  Constants.expoConfig?.extra?.apiBaseUrl ||
  'https://steelbarrelcreamery.com'
).replace(/\/$/, '');

export const SITE_URL = 'https://steelbarrelcreamery.com';

async function request(path, { method = 'GET', body, headers } = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(headers || {}) },
      body: body ? JSON.stringify(body) : undefined
    });
  } catch {
    throw new Error("Can't reach Steel Barrel right now. Check your connection and try again.");
  }
  const text = await response.text();
  let payload = {};
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = {};
  }
  if (!response.ok) {
    const error = new Error(payload.error || payload.message || 'Something went wrong. Try again.');
    error.code = payload.code;
    error.status = response.status;
    throw error;
  }
  return payload;
}

export const getCatalog = () => request('/api/menu/catalog');
export const getStores = () => request('/api/stores');
export const getDeliveryWindows = () => request('/api/delivery-windows');
export const getPickupTimes = (storeId) => request(`/api/delivery-windows/pickup?store=${encodeURIComponent(storeId || '')}`);
export const priceCart = (order) => request('/api/payments/price-cart', { method: 'POST', body: order });
export const checkPickup = (storeId, pickupTime) => request('/api/stores/check-pickup', { method: 'POST', body: { storeId, pickupTime } });
export const createPaymentIntent = (order) => request('/api/payments/create-intent', { method: 'POST', body: { ...order, source: 'app' } });
export const confirmPaidOrder = (order) => request('/api/payments/confirm-order', { method: 'POST', body: { ...order, source: 'app' } });
export const placeFreeOrder = (order) => request('/api/payments/free-order', { method: 'POST', body: { ...order, source: 'app' } });
export const savePartyOrder = (order) => request('/api/orders/party', { method: 'POST', body: { ...order, source: 'app' } });
export const lookupOrder = (input) => request('/api/orders/lookup', { method: 'POST', body: input });
