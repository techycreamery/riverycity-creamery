import { useEffect, useState } from 'react';

// The store a customer picks up from, remembered on this device.
const KEY = 'steelBarrelStore';
const EVENT = 'steel-barrel-store-changed';

export function readStoreChoice() {
  try {
    return localStorage.getItem(KEY) || '';
  } catch {
    return '';
  }
}

export function saveStoreChoice(id) {
  try {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch {
    // Private browsing: the choice just isn't remembered.
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: id }));
}

let cache = null;
async function fetchStores() {
  if (!cache) {
    cache = fetch('/api/stores')
      .then((response) => (response.ok ? response.json() : { stores: [] }))
      .then((payload) => payload.stores || [])
      .catch(() => {
        cache = null;
        return [];
      });
  }
  return cache;
}

// { stores, store, storeId, choose }: the open stores, and the one this customer picked
// (or the only one there is).
export function useStores() {
  const [stores, setStores] = useState([]);
  const [status, setStatus] = useState('loading');
  const [storeId, setStoreId] = useState(readStoreChoice());

  useEffect(() => {
    let live = true;
    fetchStores().then((list) => {
      if (!live) return;
      setStores(list);
      setStatus('ready');
    });
    const onChange = (event) => setStoreId(event.detail || '');
    window.addEventListener(EVENT, onChange);
    return () => {
      live = false;
      window.removeEventListener(EVENT, onChange);
    };
  }, []);

  const pickupStores = stores.filter((entry) => entry.pickup);
  const chosen = pickupStores.find((entry) => entry.id === storeId) || (pickupStores.length === 1 ? pickupStores[0] : null);
  return { stores, pickupStores, status, store: chosen, storeId: chosen?.id || '', choose: saveStoreChoice };
}

export function addressLine(store) {
  const a = store?.address || {};
  return [a.street, [a.city, [a.state, a.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(', ');
}
