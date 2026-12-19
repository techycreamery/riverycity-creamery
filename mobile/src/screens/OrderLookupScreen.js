import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { lookupOrder } from '../lib/api';
import { colors, fonts, radius } from '../lib/theme';
import { currency } from '../lib/format';
import { itemDetails, itemTitle } from '../lib/describe';
import { Button, CloseButton, Field, Message } from '../components/ui';

const statusNames = { Pending: 'New', 'In Progress': 'Making it' };

// Find an order by its 6-character number, or by email and phone together.
export default function OrderLookupScreen({ navigation }) {
  const [reference, setReference] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [order, setOrder] = useState(null);

  const find = async () => {
    setError('');
    setOrder(null);
    if (!reference.trim() && !(email.trim() && phone.trim())) {
      setError('Enter your order number, or both your email and phone.');
      return;
    }
    setLoading(true);
    try {
      const payload = await lookupOrder({ reference: reference.trim(), email: email.trim(), phone: phone.trim() });
      setOrder(payload.order);
    } catch (lookupError) {
      setError(lookupError.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <View style={styles.head}>
            <Text style={styles.title}>Find an order</Text>
            {navigation?.canGoBack() ? <CloseButton onPress={() => navigation.goBack()} /> : null}
          </View>
          <Text style={styles.lede}>Use the order number from your confirmation, or the email and phone you ordered with.</Text>
          <View style={styles.card}>
            <Field label="Order number" value={reference} onChangeText={(value) => setReference(value.toUpperCase())} placeholder="e.g. EAE3D4" autoCapitalize="characters" autoCorrect={false} maxLength={24} />
            <Text style={styles.or}>or</Text>
            <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
            <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" />
            <Button title="Find my order" onPress={find} loading={loading} />
          </View>
          {error ? <Message type="error">{error}</Message> : null}
          {order ? (
            <View style={styles.card}>
              <Text style={styles.eyebrow}>Order #{order.reference}</Text>
              <Text style={styles.status}>{statusNames[order.status] || order.status}</Text>
              <Text style={styles.detail}>
                {order.fulfillmentMethod === 'delivery' ? `Delivery · ${order.deliveryWindow}` : `Pickup · ${order.pickupTime ? new Date(order.pickupTime).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''}`}
              </Text>
              {order.items.map((item, index) => (
                <View key={index} style={{ marginTop: 8 }}>
                  <Text style={styles.item}>
                    {item.quantity} × {itemTitle(item)}
                  </Text>
                  <Text style={styles.detail}>{itemDetails(item).join(' · ')}</Text>
                </View>
              ))}
              <Text style={[styles.item, { marginTop: 10 }]}>Total {currency(order.total)}</Text>
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  body: { padding: 16 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: fonts.serif, fontSize: 32, color: colors.navy },
  lede: { fontFamily: fonts.sans, fontSize: 15, color: colors.ink, marginTop: 6, marginBottom: 14, lineHeight: 21 },
  card: { backgroundColor: colors.white, borderRadius: radius.card, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: 'rgba(12, 41, 64, 0.08)' },
  or: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.5, textTransform: 'uppercase', color: colors.steel, textAlign: 'center', marginBottom: 8 },
  eyebrow: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.6, textTransform: 'uppercase', color: colors.steel },
  status: { fontFamily: fonts.serif, fontSize: 26, color: colors.navy, marginTop: 4 },
  item: { fontFamily: fonts.sansBold, fontSize: 15, color: colors.navy },
  detail: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted, marginTop: 2 }
});
