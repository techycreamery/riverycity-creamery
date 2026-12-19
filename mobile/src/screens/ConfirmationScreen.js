import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, fonts, radius } from '../lib/theme';
import { currency, orderReference } from '../lib/format';
import { itemDetails, itemTitle } from '../lib/describe';
import { Button } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { NotificationsNudge } from '../components/NotificationsCard';

export default function ConfirmationScreen({ navigation, route }) {
  const auth = useAuth();
  const order = route.params?.order || {};
  const when = order.fulfillmentMethod === 'delivery' ? order.deliveryWindow : order.pickupTime ? new Date(order.pickupTime).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.eyebrow}>Order #{orderReference(order)}</Text>
        <Text style={styles.title}>Thanks{order.customer?.firstName ? `, ${order.customer.firstName}` : ''}!</Text>
        <Text style={styles.lede}>
          {order.paymentStatus === 'pay-at-pickup' ? "Your order is saved. We'll send a payment link." : "Your order is in. We'll send a confirmation shortly."}
        </Text>
        <View style={styles.card}>
          <Text style={styles.label}>{order.fulfillmentMethod === 'delivery' ? 'Delivery' : 'Pickup'}</Text>
          <Text style={styles.value}>{when || '—'}</Text>
          {order.fulfillmentMethod === 'delivery' && order.customer?.address ? <Text style={styles.detail}>{order.customer.address}</Text> : null}
        </View>
        <View style={styles.card}>
          {(order.items || []).map((item, index) => (
            <View key={index} style={styles.line}>
              <View style={{ flex: 1 }}>
                <Text style={styles.value}>
                  {item.quantity} × {itemTitle(item)}
                </Text>
                <Text style={styles.detail}>{itemDetails(item).join(' · ')}</Text>
              </View>
              <Text style={styles.value}>{currency(item.price * item.quantity)}</Text>
            </View>
          ))}
          <View style={[styles.line, styles.totalLine]}>
            <Text style={styles.value}>Total</Text>
            <Text style={styles.total}>{currency(order.total)}</Text>
          </View>
        </View>
        {auth.signedIn ? <NotificationsNudge /> : null}
        <Button title="Back to the menu" onPress={() => navigation.navigate('Tabs', { screen: 'OrderTab' })} />
        <Button
          variant="secondary"
          title={auth.signedIn ? 'Track it in your account' : 'Sign in to track your orders'}
          onPress={() => navigation.navigate('Tabs', { screen: 'AccountTab' })}
          style={{ marginTop: 10 }}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  body: { padding: 20 },
  eyebrow: { fontFamily: fonts.mono, fontSize: 13, letterSpacing: 1.8, color: colors.steel, textTransform: 'uppercase', marginTop: 20 },
  title: { fontFamily: fonts.serif, fontSize: 38, color: colors.navy, marginTop: 6 },
  lede: { fontFamily: fonts.sans, fontSize: 16, color: colors.ink, marginTop: 8, marginBottom: 18, lineHeight: 22 },
  card: { backgroundColor: colors.white, borderRadius: radius.card, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: 'rgba(12, 41, 64, 0.08)' },
  label: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.4, color: colors.steel, textTransform: 'uppercase', marginBottom: 4 },
  value: { fontFamily: fonts.sansBold, fontSize: 15, color: colors.navy },
  detail: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted, marginTop: 2 },
  line: { flexDirection: 'row', gap: 10, paddingVertical: 6 },
  totalLine: { borderTopWidth: 1, borderTopColor: colors.line, marginTop: 6, paddingTop: 10, alignItems: 'baseline' },
  total: { fontFamily: fonts.serif, fontSize: 22, color: colors.navy }
});
