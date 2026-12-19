import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as WebBrowser from 'expo-web-browser';
import * as api from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { orderItems, useCart } from '../context/CartContext';
import { itemDetails, itemTitle } from '../lib/describe';
import { colors, fonts, radius, shadow } from '../lib/theme';
import { currency } from '../lib/format';
import { Button, Choice, CloseButton, Field, Message } from '../components/ui';

// Reviewing and saving changes to a placed order. The changed items come from the
// cart; the server prices them and says what's left to pay or what comes back.
export default function OrderEditScreen({ navigation }) {
  const auth = useAuth();
  const cart = useCart();
  const insets = useSafeAreaInsets();
  const editing = cart.editing;
  const items = useMemo(() => orderItems(cart.items), [cart.items]);
  const [quote, setQuote] = useState(null);
  const [error, setError] = useState('');
  const [notes, setNotes] = useState(editing?.notes || '');
  const [reason, setReason] = useState('');
  const [pay, setPay] = useState('now');
  const [refundMethod, setRefundMethod] = useState('store-credit');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => {
    if (!editing || !auth.token || done || !items.length) return undefined;
    let live = true;
    api
      .quoteOrderEdit(auth.token, editing.id, items)
      .then((payload) => {
        if (!live) return;
        setQuote(payload.quote);
        setError('');
      })
      .catch((quoteError) => {
        if (!live) return;
        if (quoteError.status === 401) auth.signOut();
        setQuote(null);
        setError(quoteError.message);
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, auth.token, items, done]);

  const money = quote?.money;

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const result = await api.saveOrderEdit(auth.token, editing.id, {
        items,
        notes,
        reason,
        expectedTotal: quote.total,
        pay: money.amountDue > 0 ? pay : undefined,
        refundMethod: money.refundDue > 0 ? (money.cardRefundAllowed ? refundMethod : 'store-credit') : undefined
      });
      cart.endEdit();
      setDone(result);
      auth.refresh();
      // Paying now: the card page opens in a browser sheet.
      if (result.payUrl) {
        await WebBrowser.openBrowserAsync(result.payUrl);
        const fresh = await auth.refresh();
        const order = fresh?.orders?.find((entry) => entry.id === result.order.id);
        if (order) setDone({ ...result, order });
      }
    } catch (saveError) {
      setError(saveError.message);
    }
    setSaving(false);
  };

  const close = () => navigation.goBack();

  if (done) {
    const { order, money: settled, refundMethod: method, linkSent } = done;
    return (
      <Shell title={`Order #${order.reference}`} onClose={() => navigation.navigate('Tabs', { screen: 'AccountTab' })}>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Your order is updated</Text>
          <Text style={styles.text}>
            New total: <Text style={styles.strong}>{currency(order.total)}</Text>
          </Text>
          {settled.refundDue > 0 ? (
            <Text style={styles.text}>
              {currency(settled.refundDue)} {method === 'card' ? 'is going back to your card. It can take 5 to 10 days to show up.' : 'is on your account as store credit, for your next order.'}
            </Text>
          ) : null}
          {order.amountDue > 0 ? (
            <Text style={styles.text}>
              There's {currency(order.amountDue)} left to pay. We'll start making your order once it's paid.{linkSent ? ' We emailed you a link to pay.' : ''}
            </Text>
          ) : null}
          {order.amountDue > 0 && order.payLink ? (
            <Button
              title={`Pay ${currency(order.amountDue)}`}
              onPress={async () => {
                await WebBrowser.openBrowserAsync(order.payLink);
                const fresh = await auth.refresh();
                const latest = fresh?.orders?.find((entry) => entry.id === order.id);
                if (latest) setDone({ ...done, order: latest });
              }}
              style={{ marginTop: 12 }}
            />
          ) : null}
          <Button title="Back to your orders" variant="secondary" onPress={() => navigation.navigate('Tabs', { screen: 'AccountTab' })} style={{ marginTop: 10 }} />
        </View>
      </Shell>
    );
  }

  if (!editing) {
    return (
      <Shell title="Change order" onClose={close}>
        <Message>Choose "Change order" on one of your orders to change it.</Message>
      </Shell>
    );
  }

  const title = saving ? 'Saving…' : money?.amountDue > 0 && pay === 'now' ? `Save and pay ${currency(money.amountDue)}` : 'Save changes';

  return (
    <Shell
      title={`Review #${editing.reference}`}
      onClose={close}
      foot={
        <View style={[styles.foot, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          {error ? <Message type="error">{error}</Message> : null}
          <Button title={title} onPress={save} loading={saving} disabled={!quote || !items.length} />
        </View>
      }
    >
      {!items.length ? <Message type="error">Your order needs at least one item. To cancel the whole order, please call the creamery.</Message> : null}
      {quote ? (
        <View style={styles.card}>
          {quote.items.map((item, index) => (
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
            <Row label="Subtotal" value={currency(quote.subtotal)} />
            {quote.deliveryFee ? <Row label="Delivery" value={currency(quote.deliveryFee)} /> : null}
            {(quote.discounts || []).map((line) => (
              <Row key={line.label} label={line.label} value={`-${currency(line.amount)}`} />
            ))}
            <Row label="New total" value={currency(quote.total)} strong />
            <Row label="Was" value={currency(money.oldTotal)} />
          </View>
        </View>
      ) : items.length && !error ? (
        <ActivityIndicator color={colors.navy} style={{ marginVertical: 20 }} />
      ) : null}

      {money?.amountDue > 0 ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>
            {money.paid > 0 ? `You've paid ${currency(money.paid)}. ` : ''}There's {currency(money.amountDue)} {money.paid > 0 ? 'more ' : ''}to pay.
          </Text>
          <Text style={styles.small}>We'll start making your order once it's paid.</Text>
          <Choice label="Pay now with a card" selected={pay === 'now'} onPress={() => setPay('now')} />
          <Choice label="Pay later" detail="We'll email you a link, and it's in your account." selected={pay === 'link'} onPress={() => setPay('link')} />
        </View>
      ) : null}

      {money?.refundDue > 0 ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>You'll get {currency(money.refundDue)} back.</Text>
          {money.cardRefundAllowed ? (
            <>
              <Choice label="Store credit for your next order" selected={refundMethod === 'store-credit'} onPress={() => setRefundMethod('store-credit')} />
              <Choice label="Back to your card" detail="5 to 10 days" selected={refundMethod === 'card'} onPress={() => setRefundMethod('card')} />
            </>
          ) : (
            <Text style={styles.small}>
              It goes on your account as store credit for your next order
              {money.refundDue < money.cardRefundMinimum ? ` (amounts under ${currency(money.cardRefundMinimum)} are always store credit)` : ''}.
            </Text>
          )}
        </View>
      ) : null}
      {money && !money.amountDue && !money.refundDue ? <Message>The price stays the same.</Message> : null}

      <View style={styles.card}>
        <Field label="Order notes" value={notes} onChangeText={setNotes} multiline maxLength={500} placeholder="Allergies, who's picking up, anything to remember" />
        <Field label="Anything we should know about the change? (optional)" value={reason} onChangeText={setReason} maxLength={300} placeholder="More people coming, changed my mind…" />
      </View>
    </Shell>
  );
}

function Shell({ title, onClose, children, foot }) {
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.head}>
        <Text style={styles.title}>{title}</Text>
        <CloseButton onPress={onClose} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        {foot || null}
      </KeyboardAvoidingView>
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
  cardTitle: { fontFamily: fonts.serifSemi, fontSize: 19, color: colors.navy, marginBottom: 6 },
  text: { fontFamily: fonts.sans, fontSize: 15, color: colors.ink, marginTop: 6, lineHeight: 21 },
  strong: { fontFamily: fonts.sansBold, color: colors.navy },
  small: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted, marginBottom: 10 },
  line: { flexDirection: 'row', gap: 10, paddingVertical: 7 },
  lineName: { fontFamily: fonts.sansBold, fontSize: 15, color: colors.navy },
  lineDetail: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted, marginTop: 2 },
  totals: { borderTopWidth: 1, borderTopColor: colors.line, marginTop: 8, paddingTop: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  rowText: { fontFamily: fonts.sans, fontSize: 14, color: colors.muted },
  rowStrong: { fontFamily: fonts.sansBold, fontSize: 16, color: colors.navy },
  foot: { backgroundColor: colors.white, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line, ...shadow }
});
