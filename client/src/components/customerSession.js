// The signed-in customer (Rewards account). Accounts live on the server; the
// browser keeps only the login token.
const KEY = 'steelBarrelCustomerSession';

export function readCustomerSession() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {
    return null;
  }
}

export function saveCustomerSession(session) {
  localStorage.setItem(KEY, JSON.stringify(session));
  // Older pages read this; keep it in step.
  localStorage.setItem('riverCityCurrentUser', JSON.stringify({
    firstName: session.customer?.firstName || '',
    lastName: session.customer?.lastName || '',
    email: session.customer?.email || ''
  }));
}

export function clearCustomerSession() {
  localStorage.removeItem(KEY);
  localStorage.removeItem('riverCityCurrentUser');
}

export async function accountRequest(path, { method = 'GET', body, token } = {}) {
  const response = await fetch(`/api/account${path}`, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await response.text();
  let payload = {};
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    throw new Error("We can't reach the creamery right now. Please try again in a moment.");
  }
  if (!response.ok) {
    const error = new Error(payload.error || 'Something went wrong.');
    error.status = response.status;
    throw error;
  }
  return payload;
}

// Accounts made before this change were saved only in this browser. Move a
// matching one to the server the first time its owner logs in.
export async function migrateBrowserAccount(email, password) {
  let accounts = [];
  try {
    accounts = JSON.parse(localStorage.getItem('riverCityAccounts') || '[]');
  } catch {
    accounts = [];
  }
  const match = accounts.find((item) => String(item.email).toLowerCase() === String(email).toLowerCase() && item.password === password);
  if (!match) return null;
  const session = await accountRequest('/signup', {
    method: 'POST',
    body: { firstName: match.firstName, lastName: match.lastName, email: match.email, password }
  });
  localStorage.setItem('riverCityAccounts', JSON.stringify(accounts.filter((item) => item !== match)));
  return session;
}
