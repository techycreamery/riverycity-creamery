import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getCatalog } from '../lib/api';

// The menu from the server (/api/menu/catalog): flavors, sizes, products, builder
// choices and today's quick filters. The last good copy is kept on the phone so the
// app opens straight away, then refreshes.
const STORAGE_KEY = 'steelBarrelMenu';
const MenuContext = createContext(null);

export function MenuProvider({ children }) {
  const [menu, setMenu] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setError('');
    try {
      const fresh = await getCatalog();
      setMenu(fresh);
      setStatus('ready');
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(fresh)).catch(() => {});
    } catch (loadError) {
      setError(loadError.message);
      setStatus((current) => (current === 'ready' ? 'ready' : 'error'));
    }
  }, []);

  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => {
        if (live && saved) {
          setMenu(JSON.parse(saved));
          setStatus('ready');
        }
      })
      .catch(() => {})
      .finally(() => refresh());
    return () => {
      live = false;
    };
  }, [refresh]);

  const value = useMemo(() => {
    const flavors = menu?.flavors || [];
    const products = menu?.products || [];
    const byKey = new Map([
      ...flavors.map((flavor) => [flavor.key, { ...flavor, type: 'flavor', title: flavor.name }]),
      ...products.map((product) => [product.key, { ...product, type: 'product', title: product.name }])
    ]);
    return { menu, status, error, refresh, byKey };
  }, [menu, status, error, refresh]);

  return <MenuContext.Provider value={value}>{children}</MenuContext.Provider>;
}

export function useMenu() {
  return useContext(MenuContext);
}
