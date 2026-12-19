import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';

// Push notifications: asking permission, getting this phone's Expo push token,
// and showing notifications that arrive while the app is open.
export const pushAvailable = true;
const TOKEN_KEY = 'steelBarrelPushToken';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false })
});

// The Expo project the push tokens belong to (set by `eas init`).
const projectId = () => Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId || '';

export async function permission() {
  const { status, canAskAgain } = await Notifications.getPermissionsAsync();
  return { granted: status === 'granted', canAskAgain };
}

// Asks (if it hasn't been answered) and returns { token } or { reason }.
export async function getPushToken({ ask = true } = {}) {
  if (!Device.isDevice) return { reason: 'Notifications only work on a real phone, not the simulator.' };
  if (!projectId()) return { reason: "Notifications aren't set up in this build yet." };
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('orders', { name: 'Order updates', importance: Notifications.AndroidImportance.HIGH, lightColor: '#c2456e' });
  }
  let { granted, canAskAgain } = await permission();
  if (!granted && ask && canAskAgain) granted = (await Notifications.requestPermissionsAsync()).status === 'granted';
  if (!granted) return { reason: 'denied' };
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId: projectId() });
  await AsyncStorage.setItem(TOKEN_KEY, data).catch(() => {});
  return { token: data };
}

export const savedPushToken = () => AsyncStorage.getItem(TOKEN_KEY).catch(() => null);

// The notification the app was opened from (cold start), and taps while it's running.
export const useLastNotificationResponse = Notifications.useLastNotificationResponse;
export const platformName = Platform.OS;
