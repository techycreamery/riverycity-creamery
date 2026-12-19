import Constants from 'expo-constants';

// The server the app talks to. Set EXPO_PUBLIC_API_BASE_URL (or app.json
// extra.apiBaseUrl); defaults to the live site.
export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_BASE_URL ||
  Constants.expoConfig?.extra?.apiBaseUrl ||
  'https://steelbarrelcreamery.com'
).replace(/\/$/, '');

export const SITE_URL = 'https://steelbarrelcreamery.com';

// token: the signed-in customer's session, for their account, store credit and codes.
// raw: a file body (the profile photo) sent as is, with its own Content-Type header.
async function request(path, { method = 'GET', body, headers, token, raw } = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        ...(body && !raw ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(headers || {})
      },
      body: raw ? body : body ? JSON.stringify(body) : undefined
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
export const priceCart = (order, token) => request('/api/payments/price-cart', { method: 'POST', body: order, token });
export const checkPickup = (storeId, pickupTime) => request('/api/stores/check-pickup', { method: 'POST', body: { storeId, pickupTime } });
export const createPaymentIntent = (order, token) => request('/api/payments/create-intent', { method: 'POST', body: { ...order, source: 'app' }, token });
export const confirmPaidOrder = (order, token) => request('/api/payments/confirm-order', { method: 'POST', body: { ...order, source: 'app' }, token });
export const placeFreeOrder = (order, token) => request('/api/payments/free-order', { method: 'POST', body: { ...order, source: 'app' }, token });
export const savePartyOrder = (order) => request('/api/orders/party', { method: 'POST', body: { ...order, source: 'app' } });
export const lookupOrder = (input) => request('/api/orders/lookup', { method: 'POST', body: input });

// ---- Accounts ----
// A 6-digit code by email or text; asking with a new email or phone makes the account.
export const sendSignInCode = ({ email, phone }) => request('/api/account/link', { method: 'POST', body: { email: email || '', phone: email ? '' : phone || '', app: true } });
export const verifySignInCode = ({ email, phone, code }) => request('/api/account/code/verify', { method: 'POST', body: { email: email || '', phone: email ? '' : phone || '', code } });
export const passwordSignIn = (email, password) => request('/api/account/login', { method: 'POST', body: { email, password } });
export const getAccount = (token) => request('/api/account/me', { token });
export const updateProfile = (token, changes) => request('/api/account/me', { method: 'PATCH', body: changes, token });
export const uploadPhoto = (token, blob, type) => request('/api/account/photo', { method: 'POST', body: blob, raw: true, headers: { 'Content-Type': type }, token });
export const removePhoto = (token) => request('/api/account/photo', { method: 'DELETE', token });
export const rateOrderProduct = (token, orderId, productKey, stars) => request(`/api/account/orders/${orderId}/rating`, { method: 'POST', body: { productKey, stars }, token });
export const quoteOrderEdit = (token, orderId, items) => request(`/api/account/orders/${orderId}/edit/quote`, { method: 'POST', body: { items }, token });
export const savePushDevice = (token, device) => request('/api/account/push-device', { method: 'POST', body: device, token });
export const getPushDevice = (token, pushToken) => request(`/api/account/push-device?token=${encodeURIComponent(pushToken)}`, { token });
export const removePushDevice = (token, pushToken) => request('/api/account/push-device', { method: 'DELETE', body: { token: pushToken }, token });
export const saveOrderEdit = (token, orderId, body) => request(`/api/account/orders/${orderId}/edit`, { method: 'POST', body, token });

// Addresses the server gives relative to itself (profile photos).
export const serverUrl = (path) => (!path ? '' : /^https?:/.test(path) ? path : `${API_BASE_URL}${path}`);
