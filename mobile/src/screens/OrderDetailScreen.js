import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as WebBrowser from 'expo-web-browser';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { itemDetails, itemTitle } from '../lib/describe';
import { colors, fonts, radius, shadow } from '../lib/theme';
import { currency } from '../lib/format';
import { progress, whenText } from '../lib/orders';
import { Button, CloseButton, Message } from '../components/ui';
import RateOrder from '../components/RateOrder';

// One of the customer's orders: where it's at, what's in it, and paying or
// changing it.
export default function OrderDetailScreen({ navigation, route }) {
  const auth = useAuth();
  const cart = useCart();
  const insets = useSafeAreaInsets();
  const order = (auth.account?.orders || []).find((entry) => entry.id === route.params?.id);

  if (!order) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.head}>
          <Text style={styles.title}>Order</Text>
          <CloseButton onPress={() => navigation.goBack()} />
        </View>
        <View style={styles.body}>
          <Message>This order isn't on your account anymore.</Message>
        </View>
      </SafeAreaView>
    );
  }

  const { steps, current } = progress(order);
  const due = order.amountDue > 0 && !order.cancelled;

  // The website's payment page, in a browser sheet; the account reloads after.
  const payNow = async () => {
    await WebBrowser.openBrowserAsync(order.payLink);
    auth.refresh();
  };

  const change = () => {
    cart.startEdit(order);
    navigation.navigate('Tabs', { screen: 'CartTab' });
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.head}>
        <Text style={styles.title}>Order #{order.reference}</Text>
        <CloseButton onPress={() => navigation.goBack()} />
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.card}>
          <Text style={styles.when}>{whenText(order)}</Text>
          {order.cancelled ? (
            <Message type="error">This order was cancelled.</Message>
          ) : (
            <View style={styles.track} accessibilityLabel={`Status: ${order.status}`}>
              {steps.map((step, index) => {
                const done = index <= current;
                return (
                  <View key={step} style={styles.step}>
                    <View style={styles.stepMarks}>
                      <View style={[styles.bar, index === 0 && styles.hidden, done && styles.barDone]} />
                      <View style={[styles.dot, done && styles.dotDone, index === current && styles.dotNow]} />
                      <View style={[styles.bar, index === steps.length - 1 && styles.hidden, index < current && styles.barDone]} />
                    </View>
                    <Text style={[styles.stepText, done && styles.stepTextDone]}>{step}</Text>
                  </View>
                );
              })}
            </View>
          )}
          {due ? <Message>We'll start making your order once it's paid.</Message> : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>What's in it</Text>
          {order.items.map((item, index) => (
            <View key={index} style={styles.line}>
              <View style={{ flex: 1 }}>
                <Text style={styles.lineName}>
                  {item.quantity} × {itemTitle({ ...item, id: item.productId })}
                </Text>
                <Text style={styles.lineDetail}>{itemDetails({ ...item, id: item.productId }).join(' · ')}</Text>
              </View>
              <Text style={styles.lineName}>{currency(item.price * item.quantity)}</Text>
            </View>
          ))}
          <View style={styles.totals}>
            <Row label="Subtotal" value={currency(order.subtotal)} />
            {order.deliveryFee ? <Row label="Delivery" value={currency(order.deliveryFee)} /> : null}
            {(order.discounts || []).map((line, index) => (
              <Row key={index} label={line.label} value={`-${currency(line.amount)}`} />
            ))}
            <Row label="Total" value={currency(order.total)} strong />
            {order.refunded ? <Row label="Refunded" value={currency(order.refunded)} /> : null}
            {due ? <Row label="Left to pay" value={currency(order.amountDue)} strong /> : null}
          </View>
          {order.notes ? <Text style={styles.notes}>Notes: {order.notes}</Text> : null}
        </View>

        <RateOrder order={order} />

        {!order.canEdit && !order.cancelled && order.status !== 'Completed' ? (
          <Text style={styles.help}>We've started on this order, so it can't be changed in the app. Call the creamery if something's wrong.</Text>
        ) : null}
      </ScrollView>
      {due || order.canEdit ? (
        <View style={[styles.foot, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          {due && order.payLink ? <Button title={`Pay ${currency(order.amountDue)}`} onPress={payNow} /> : null}
          {order.canEdit ? <Button title="Change order" variant={due ? 'secondary' : 'primary'} onPress={change} style={due ? { marginTop: 8 } : undefined} /> : null}
          {order.canEdit && cart.editing && cart.editing.id !== order.id ? <Text style={styles.help}>You're already changing order #{cart.editing.reference}. Starting here stops that change.</Text> : null}
        </View>
      ) : null}
    </SafeAreaView>
  );
}

function Row({ label, value, strong }) {
  return (
    <View style={styles.row}>
      <Text style={[styles.rowText, strong && styles.rowStrong]}>{label}</Text>
      <Text style={[styles.rowText, strong && styles.rowStrong]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingVertical: 10 },
  title: { fontFamily: fonts.serif, fontSize: 28, color: colors.navy },
  body: { paddingHorizontal: 16, paddingBottom: 24 },
  card: { backgroundColor: colors.white, borderRadius: radius.card, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: 'rgba(12, 41, 64, 0.08)' },
  cardTitle: { fontFamily: fonts.serifSemi, fontSize: 20, color: colors.navy, marginBottom: 6 },
  when: { fontFamily: fonts.sansBold, fontSize: 16, color: colors.navy, marginBottom: 14 },
  track: { flexDirection: 'row', marginBottom: 6 },
  step: { flex: 1, alignItems: 'center' },
  stepMarks: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  bar: { flex: 1, height: 3, backgroundColor: colors.frost },
  barDone: { backgroundColor: colors.steel },
  hidden: { opacity: 0 },
  dot: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.frost, borderWidth: 2, borderColor: colors.frost },
  dotDone: { backgroundColor: colors.steel, borderColor: colors.steel },
  dotNow: { backgroundColor: colors.raspberry, borderColor: colors.blush, width: 18, height: 18, borderRadius: 9, borderWidth: 3 },
  stepText: { fontFamily: fonts.sans, fontSize: 11, color: colors.muted, textAlign: 'center', marginTop: 6 },
  stepTextDone: { fontFamily: fonts.sansBold, color: colors.navy },
  line: { flexDirection: 'row', gap: 10, paddingVertical: 7 },
  lineName: { fontFamily: fonts.sansBold, fontSize: 15, color: colors.navy },
  lineDetail: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted, marginTop: 2 },
  totals: { borderTopWidth: 1, borderTopColor: colors.line, marginTop: 8, paddingTop: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  rowText: { fontFamily: fonts.sans, fontSize: 14, color: colors.muted },
  rowStrong: { fontFamily: fonts.sansBold, fontSize: 16, color: colors.navy },
  notes: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted, marginTop: 10 },
  help: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted, textAlign: 'center', marginTop: 8, lineHeight: 18 },
  foot: { backgroundColor: colors.white, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line, ...shadow }
});
