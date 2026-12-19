import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as api from '../lib/api';
import { clearSession, readSession, saveSession } from '../lib/session';

// The signed-in customer: their session token, and their account (orders, store
// credit, discount codes), loaded from the server and refreshed on demand.
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState('');
  const [account, setAccount] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const signOut = useCallback(async () => {
    await clearSession();
    setToken('');
    setAccount(null);
    setError('');
  }, []);

  const refresh = useCallback(
    async (useToken = token) => {
      if (!useToken) return null;
      setLoading(true);
      try {
        const next = await api.getAccount(useToken);
        setAccount(next);
        setError('');
        return next;
      } catch (loadError) {
        // An expired session: back to signed out.
        if (loadError.status === 401) await signOut();
        else setError(loadError.message);
        return null;
      } finally {
        setLoading(false);
      }
    },
    [token, signOut]
  );

  useEffect(() => {
    readSession().then((saved) => {
      if (saved?.token) {
        setToken(saved.token);
        refresh(saved.token);
      }
      setReady(true);
    });
    // Only once, on start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const signIn = useCallback(
    async (session) => {
      await saveSession({ token: session.token });
      setToken(session.token);
      setAccount((current) => current || { customer: session.customer, orders: [], storeCredit: null, discountCodes: [] });
      return refresh(session.token);
    },
    [refresh]
  );

  // A changed profile or photo comes back as the new customer record.
  const setCustomer = useCallback((customer) => setAccount((current) => (current ? { ...current, customer: { ...current.customer, ...customer } } : current)), []);

  const value = useMemo(
    () => ({ ready, token, signedIn: Boolean(token), account, customer: account?.customer || null, loading, error, signIn, signOut, refresh, setCustomer }),
    [ready, token, account, loading, error, signIn, signOut, refresh, setCustomer]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
