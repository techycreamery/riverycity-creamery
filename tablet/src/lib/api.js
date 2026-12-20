const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL || 'http://127.0.0.1:5001';

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    ...options
  });

  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    // status 401 + unpaired: the tablet was removed in the back office.
    throw Object.assign(new Error(payload.error || payload.message || 'Request failed.'), { status: response.status, unpaired: Boolean(payload.unpaired) });
  }

  return payload;
}

// Pairing: the code from the back office (Settings > Devices) ties this tablet to a store.
export function pairDevice(code) {
  return request('/api/staff/pair', {
    method: 'POST',
    body: JSON.stringify({ code })
  });
}

// The paired tablet's store and the people who can sign in on it.
export function getDevice(deviceKey) {
  return request('/api/staff/device', {
    headers: { 'X-Device-Key': deviceKey }
  });
}

// With deviceKey: { userId, pin }, the person's own PIN. Without: the old shared PIN { name, pin }.
export function staffLogin(input, deviceKey = '') {
  return request('/api/staff/login', {
    method: 'POST',
    headers: deviceKey ? { 'X-Device-Key': deviceKey } : {},
    body: JSON.stringify(input)
  });
}

export function getStaffOrders(token) {
  return request('/api/staff/orders', {
    headers: {
      Authorization: `Bearer ${token}`
    }
  });
}

export function updateStaffOrderStatus(token, orderId, status) {
  return request(`/api/staff/orders/${orderId}/status`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ status })
  });
}
