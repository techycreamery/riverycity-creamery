import React from 'react';
import { ActivityIndicator, StyleSheet, Switch, Text, View } from 'react-native';
import usePushSetting from '../lib/usePushSetting';
import { colors, fonts, radius } from '../lib/theme';
import { Button } from './ui';

// The Account tab's switch for order notifications on this phone.
export default function NotificationsCard() {
  const push = usePushSetting();
  const on = push.status === 'on';
  const busy = push.status === 'loading' || push.status === 'working';

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Notifications</Text>
      {push.status === 'unavailable' ? (
        <Text style={styles.small}>{push.reason || 'Notifications work in the iPhone and Android app.'}</Text>
      ) : push.status === 'denied' ? (
        <>
          <Text style={styles.small}>Notifications are turned off for Steel Barrel in your phone's Settings.</Text>
          <Button small variant="secondary" title="Open Settings" onPress={push.openSettings} style={{ alignSelf: 'flex-start', marginTop: 10 }} />
        </>
      ) : (
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Order updates</Text>
            <Text style={styles.small}>When we start making your order, when it's ready, and when it's on its way.</Text>
          </View>
          {busy ? (
            <ActivityIndicator color={colors.navy} />
          ) : (
            <Switch
              value={on}
              onValueChange={(next) => (next ? push.turnOn() : push.turnOff())}
              trackColor={{ true: colors.steel, false: colors.frost }}
              thumbColor={colors.white}
              accessibilityLabel="Order update notifications"
            />
          )}
        </View>
      )}
      {push.reason && push.status !== 'unavailable' ? <Text style={styles.error}>{push.reason}</Text> : null}
    </View>
  );
}

// After an order: a nudge to turn them on, if they're off and can be turned on.
export function NotificationsNudge() {
  const push = usePushSetting();
  if (push.status !== 'off' && push.status !== 'working') return null;
  return (
    <View style={[styles.card, styles.nudge]}>
      <Text style={styles.title}>Want a heads-up when it's ready?</Text>
      <Text style={styles.small}>We'll send a notification when we start making it and when it's ready.</Text>
      <Button small title="Turn on notifications" onPress={push.turnOn} loading={push.status === 'working'} style={{ alignSelf: 'flex-start', marginTop: 10 }} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.white, borderRadius: radius.card, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: 'rgba(12, 41, 64, 0.08)' },
  nudge: { backgroundColor: colors.frost, borderColor: colors.sky },
  title: { fontFamily: fonts.serifSemi, fontSize: 20, color: colors.navy, marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  label: { fontFamily: fonts.sansBold, fontSize: 15, color: colors.navy },
  small: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted, marginTop: 2, lineHeight: 18 },
  error: { fontFamily: fonts.sans, fontSize: 13, color: colors.errorText, marginTop: 8 }
});
