import { useCallback, useEffect, useState } from 'react';
import { Linking } from 'react-native';
import * as api from './api';
import { useAuth } from '../context/AuthContext';
import { getPushToken, permission, platformName, pushAvailable, savedPushToken } from './notifications';

// "Order updates on this phone": on, off, denied (turned off in the phone's
// Settings), or unavailable (the browser, the simulator, a build without push).
export default function usePushSetting() {
  const auth = useAuth();
  const [state, setState] = useState({ status: pushAvailable ? 'loading' : 'unavailable', reason: '' });

  const load = useCallback(async () => {
    if (!pushAvailable || !auth.token) return;
    try {
      const { granted, canAskAgain } = await permission();
      if (!granted) return setState({ status: canAskAgain ? 'off' : 'denied', reason: '' });
      const pushToken = (await savedPushToken()) || (await getPushToken({ ask: false })).token;
      if (!pushToken) return setState({ status: 'off', reason: '' });
      const { device } = await api.getPushDevice(auth.token, pushToken);
      if (!device) {
        await api.savePushDevice(auth.token, { token: pushToken, platform: platformName });
        return setState({ status: 'on', reason: '' });
      }
      setState({ status: device.orderUpdates ? 'on' : 'off', reason: '' });
    } catch {
      setState({ status: 'off', reason: '' });
    }
  }, [auth.token]);

  useEffect(() => {
    load();
  }, [load]);

  const turnOn = useCallback(async () => {
    setState((current) => ({ ...current, status: 'working' }));
    try {
      const result = await getPushToken({ ask: true });
      if (!result.token) return setState({ status: result.reason === 'denied' ? 'denied' : 'unavailable', reason: result.reason === 'denied' ? '' : result.reason });
      await api.savePushDevice(auth.token, { token: result.token, platform: platformName, orderUpdates: true });
      setState({ status: 'on', reason: '' });
    } catch (error) {
      setState({ status: 'off', reason: error.message });
    }
  }, [auth.token]);

  const turnOff = useCallback(async () => {
    setState((current) => ({ ...current, status: 'working' }));
    try {
      const pushToken = await savedPushToken();
      if (pushToken) await api.savePushDevice(auth.token, { token: pushToken, platform: platformName, orderUpdates: false });
      setState({ status: 'off', reason: '' });
    } catch (error) {
      setState({ status: 'on', reason: error.message });
    }
  }, [auth.token]);

  return { ...state, turnOn, turnOff, openSettings: () => Linking.openSettings(), reload: load };
}
