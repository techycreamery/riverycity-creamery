// The browser preview has no push notifications.
export const pushAvailable = false;
export const permission = async () => ({ granted: false, canAskAgain: false });
export const getPushToken = async () => ({ reason: 'Notifications work in the iPhone and Android app.' });
export const savedPushToken = async () => null;
export const useLastNotificationResponse = () => null;
export const platformName = 'web';
