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

export function staffLogin(input) {
  return request('/api/staff/login', {
    method: 'POST',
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
