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
    throw new Error(payload.error || payload.message || 'Request failed.');
  }

  return payload;
}

export async function lookupOrder(input) {
  return request('/api/orders/lookup', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export async function submitOrder(order) {
  return request('/api/orders', {
    method: 'POST',
    body: JSON.stringify(order)
  });
}

export async function createPaymentIntent(input) {
  return request('/api/payments/create-intent', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export async function confirmPaidOrder(order) {
  return request('/api/payments/confirm-order', {
    method: 'POST',
    body: JSON.stringify(order)
  });
}
