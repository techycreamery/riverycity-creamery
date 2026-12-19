import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as api from '../lib/api';
import { clearSession, readSession, saveSession } from '../lib/session';
import { getPushToken, platformName, savedPushToken } from '../lib/notifications';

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
    // This phone stops getting their notifications.
    const pushToken = await savedPushToken();
    if (token && pushToken) await api.removePushDevice(token, pushToken).catch(() => {});
    await clearSession();
    setToken('');
    setAccount(null);
    setError('');
  }, [token]);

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

  // Notifications already allowed: tell the server this phone is theirs (on each
  // launch, since the token can change). Never asks; the Account tab does that.
  const linkPhone = useCallback(async (useToken) => {
    try {
      const { token: pushToken } = await getPushToken({ ask: false });
      if (pushToken) await api.savePushDevice(useToken, { token: pushToken, platform: platformName });
    } catch {
      // Not important enough to bother them about.
    }
  }, []);

  useEffect(() => {
    readSession().then((saved) => {
      if (saved?.token) {
        setToken(saved.token);
        refresh(saved.token);
        linkPhone(saved.token);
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
      linkPhone(session.token);
      return refresh(session.token);
    },
    [refresh, linkPhone]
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
