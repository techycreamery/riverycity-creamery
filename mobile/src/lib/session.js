import * as SecureStore from 'expo-secure-store';

// The signed-in customer's session token, kept in the phone's secure storage.
const KEY = 'steelBarrelSession';

export async function readSession() {
  try {
    const saved = await SecureStore.getItemAsync(KEY);
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}

export const saveSession = (session) => SecureStore.setItemAsync(KEY, JSON.stringify(session)).catch(() => {});
export const clearSession = () => SecureStore.deleteItemAsync(KEY).catch(() => {});
