import { useEffect, useRef } from 'react';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../context/AuthContext';
import { useLastNotificationResponse } from '../lib/notifications';

// Tapping an order notification (with the app open, in the background, or
// closed) opens that order, with fresh details.
export default function NotificationTaps() {
  const auth = useAuth();
  const navigation = useNavigation();
  const response = useLastNotificationResponse();
  const handled = useRef('');

  useEffect(() => {
    const id = response?.notification?.request?.identifier;
    const orderId = response?.notification?.request?.content?.data?.orderId;
    if (!id || !orderId || handled.current === id || !auth.ready) return;
    handled.current = id;
    if (!auth.signedIn) {
      navigation.navigate('Tabs', { screen: 'AccountTab' });
      return;
    }
    auth.refresh().then(() => navigation.navigate('OrderDetail', { id: orderId }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [response, auth.ready, auth.signedIn]);

  return null;
}
