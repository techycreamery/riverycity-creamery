import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = 'riverCityMobileUser';
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      try {
        const saved = await AsyncStorage.getItem(STORAGE_KEY);
        if (!cancelled && saved) {
          setUser(JSON.parse(saved));
        }
      } finally {
        if (!cancelled) {
          setHydrated(true);
        }
      }
    }

    hydrate();

    return () => {
      cancelled = true;
    };
  }, []);

  const value = useMemo(
    () => ({
      user,
      hydrated,
      signIn: async ({ firstName = 'River City', lastName = 'Customer', email }) => {
        const nextUser = { firstName, lastName, email };
        setUser(nextUser);
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(nextUser));
      },
      signOut: async () => {
        setUser(null);
        await AsyncStorage.removeItem(STORAGE_KEY);
      }
    }),
    [hydrated, user]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}
