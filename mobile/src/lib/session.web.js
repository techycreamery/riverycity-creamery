import AsyncStorage from '@react-native-async-storage/async-storage';

// The browser preview has no secure storage, so the session sits in local storage.
const KEY = 'steelBarrelSession';

export async function readSession() {
  try {
    const saved = await AsyncStorage.getItem(KEY);
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}

export const saveSession = (session) => AsyncStorage.setItem(KEY, JSON.stringify(session)).catch(() => {});
export const clearSession = () => AsyncStorage.removeItem(KEY).catch(() => {});
