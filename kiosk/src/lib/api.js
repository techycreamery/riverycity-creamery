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
    // unpaired: the kiosk was removed in the back office and needs pairing again.
    throw Object.assign(new Error(payload.error || payload.message || 'Request failed.'), { status: response.status, unpaired: Boolean(payload.unpaired) });
  }

  return payload;
}

// Pairing: the code from the back office (Settings > Devices) ties this kiosk to a store.
export function pairDevice(code) {
  return request('/api/staff/pair', {
    method: 'POST',
    body: JSON.stringify({ code })
  });
}

export function getDevice(deviceKey) {
  return request('/api/staff/device', { headers: { 'X-Device-Key': deviceKey } });
}

// A paired kiosk's orders go to its store.
export function submitKioskOrder(order, deviceKey = '') {
  return request('/api/orders', {
    method: 'POST',
    headers: deviceKey ? { 'X-Device-Key': deviceKey } : {},
    body: JSON.stringify(order)
  });
}
