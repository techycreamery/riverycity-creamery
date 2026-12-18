// A discount code chosen from the customer's account, carried to checkout:
// /order?code=ABC remembers the code and checkout applies it.
const CODE_KEY = 'steelBarrelPendingCode';

export function pendingCode() {
  try {
    return localStorage.getItem(CODE_KEY) || '';
  } catch {
    return '';
  }
}

export function clearPendingCode() {
  localStorage.removeItem(CODE_KEY);
}

// Read ?code=... from the address, remember it, and tidy the address.
export function rememberCodeFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const code = String(params.get('code') || '').trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code)) return;
  localStorage.setItem(CODE_KEY, code);
  params.delete('code');
  const query = params.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
}
