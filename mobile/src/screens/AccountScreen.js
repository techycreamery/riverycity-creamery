import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as api from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { colors, fonts, radius } from '../lib/theme';
import { currency } from '../lib/format';
import { isOpen, whenText } from '../lib/orders';
import SignInPanel from '../components/SignInPanel';
import NotificationsCard from '../components/NotificationsCard';
import { Button, Field, Message, Tag } from '../components/ui';

export default function AccountScreen({ navigation }) {
  const auth = useAuth();

  // Fresh orders and credit each time the tab is opened.
  useFocusEffect(
    useCallback(() => {
      if (auth.signedIn) auth.refresh();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [auth.signedIn])
  );

  if (!auth.ready) {
    return (
      <SafeAreaView style={[styles.screen, styles.center]}>
        <ActivityIndicator color={colors.navy} />
      </SafeAreaView>
    );
  }

  if (!auth.signedIn) {
    return (
      <SafeAreaView style={styles.screen} edges={['top']}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Text style={styles.title}>Account</Text>
            <View style={styles.card}>
              <SignInPanel />
            </View>
            <Pressable accessibilityRole="button" onPress={() => navigation.navigate('OrderLookup')} style={styles.linkRow}>
              <Ionicons name="search" size={18} color={colors.steel} />
              <Text style={styles.linkText}>Find an order without signing in</Text>
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  return <SignedIn navigation={navigation} />;
}

function SignedIn({ navigation }) {
  const auth = useAuth();
  const account = auth.account || {};
  const customer = auth.customer || {};
  const orders = account.orders || [];
  const upcoming = orders.filter(isOpen);
  const past = orders.filter((order) => !isOpen(order));
  const credit = account.storeCredit;
  const codes = account.discountCodes || [];
  const [editing, setEditing] = useState(false);
  const [showPast, setShowPast] = useState(false);

  const name = [customer.firstName, customer.lastName].filter(Boolean).join(' ');

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={auth.loading && Boolean(auth.account)} onRefresh={() => auth.refresh()} tintColor={colors.navy} />}
        >
          <View style={styles.profile}>
            <Photo />
            <View style={{ flex: 1 }}>
              <Text style={styles.hello}>{customer.firstName ? `Hi, ${customer.firstName}` : 'Your account'}</Text>
              <Text style={styles.contact} numberOfLines={1}>
                {customer.email || customer.phone || ''}
              </Text>
            </View>
          </View>
          {auth.error ? <Message type="error">{auth.error}</Message> : null}

          {credit && credit.balance > 0 ? (
            <View style={[styles.card, styles.creditCard]}>
              <Text style={styles.eyebrowLight}>Store credit</Text>
              <Text style={styles.creditAmount}>{currency(credit.balance)}</Text>
              <Text style={styles.creditNote}>Use it at checkout while you're signed in.</Text>
              <Button title="Start an order" variant="secondary" small onPress={() => navigation.navigate('OrderTab')} style={{ alignSelf: 'flex-start', marginTop: 10 }} />
            </View>
          ) : null}

          {codes.length ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Your codes</Text>
              {codes.map((code) => (
                <View key={code.code} style={styles.codeRow}>
                  <Text style={styles.code}>{code.code}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.codeOffer}>{code.offers.join(' + ') || code.description}</Text>
                    <Text style={styles.small}>
                      {[code.minSubtotal ? `On orders of ${currency(code.minSubtotal)}+` : '', code.endsAt ? `Ends ${new Date(code.endsAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}` : '', code.usesLeft != null ? `${code.usesLeft} left` : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                </View>
              ))}
              <Text style={styles.small}>Enter a code at checkout.</Text>
            </View>
          ) : null}

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Your orders</Text>
            {!auth.account && auth.loading ? <ActivityIndicator color={colors.navy} /> : null}
            {auth.account && !orders.length ? <Text style={styles.small}>Orders placed with your email{customer.verifiedPhone ? ' or phone' : ''} show up here.</Text> : null}
            {upcoming.map((order) => (
              <OrderRow key={order.id} order={order} onPress={() => navigation.navigate('OrderDetail', { id: order.id })} />
            ))}
            {past.length ? (
              <>
                <Button variant="link" title={showPast ? 'Hide past orders' : `Past orders (${past.length})`} onPress={() => setShowPast(!showPast)} />
                {showPast ? past.map((order) => <OrderRow key={order.id} order={order} onPress={() => navigation.navigate('OrderDetail', { id: order.id })} />) : null}
              </>
            ) : null}
          </View>

          <NotificationsCard />

          <View style={styles.card}>
            <View style={styles.cardHead}>
              <Text style={styles.cardTitle}>Your details</Text>
              {!editing ? <Button variant="link" title="Edit" onPress={() => setEditing(true)} /> : null}
            </View>
            {editing ? (
              <ProfileForm onDone={() => setEditing(false)} />
            ) : (
              <>
                <Detail label="Name" value={name || 'Not set'} />
                <Detail label="Email" value={customer.email || 'Not set'} />
                <Detail label="Phone" value={customer.phone || 'Not set'} />
              </>
            )}
          </View>

          <Button variant="secondary" title="Sign out" onPress={auth.signOut} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function OrderRow({ order, onPress }) {
  const due = order.amountDue > 0 && !order.cancelled;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.orderRow, pressed && { opacity: 0.7 }]}>
      <View style={{ flex: 1 }}>
        <View style={styles.orderTop}>
          <Text style={styles.orderRef}>#{order.reference}</Text>
          <Tag>{order.status}</Tag>
        </View>
        <Text style={styles.small}>{whenText(order)}</Text>
        <Text style={styles.small} numberOfLines={1}>
          {order.items.map((item) => `${item.quantity} × ${item.flavor || item.name}`).join(', ')}
        </Text>
        {due ? <Text style={styles.due}>{currency(order.amountDue)} left to pay</Text> : null}
        {order.canRate && order.ratings?.some((product) => !product.stars) ? <Text style={styles.rateNudge}>★ Rate your order</Text> : null}
      </View>
      <Text style={styles.orderTotal}>{currency(order.total)}</Text>
      <Ionicons name="chevron-forward" size={18} color={colors.muted} />
    </Pressable>
  );
}

function Detail({ label, value }) {
  return (
    <View style={styles.detail}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

function ProfileForm({ onDone }) {
  const auth = useAuth();
  const customer = auth.customer || {};
  const [form, setForm] = useState({ firstName: customer.firstName || '', lastName: customer.lastName || '', phone: customer.phone || '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key) => (value) => setForm((current) => ({ ...current, [key]: value }));

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const { customer: updated } = await api.updateProfile(auth.token, form);
      auth.setCustomer(updated);
      onDone();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Field label="First name" value={form.firstName} onChangeText={set('firstName')} style={{ flex: 1 }} autoComplete="given-name" />
        <Field label="Last name" value={form.lastName} onChangeText={set('lastName')} style={{ flex: 1 }} autoComplete="family-name" />
      </View>
      <Field label="Phone" value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" autoComplete="tel" />
      {error ? <Message type="error">{error}</Message> : null}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="Save" onPress={save} loading={busy} style={{ flex: 1 }} />
        <Button title="Cancel" variant="secondary" onPress={onDone} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

// Tap the circle to add or change a photo: picked, cropped square and shrunk on
// the phone, then sent (the server takes up to 400 KB).
function Photo() {
  const auth = useAuth();
  const customer = auth.customer || {};
  const [busy, setBusy] = useState(false);
  const initials = `${customer.firstName?.[0] || ''}${customer.lastName?.[0] || ''}`.toUpperCase() || (customer.email?.[0] || '?').toUpperCase();

  const pick = async () => {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 });
    if (picked.canceled || !picked.assets?.[0]) return;
    setBusy(true);
    try {
      const small = await ImageManipulator.manipulateAsync(picked.assets[0].uri, [{ resize: { width: 400, height: 400 } }], { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG });
      const blob = await (await fetch(small.uri)).blob();
      const { customer: updated } = await api.uploadPhoto(auth.token, blob, 'image/jpeg');
      auth.setCustomer(updated);
    } catch (failure) {
      Alert.alert("That photo didn't upload", failure.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      const { customer: updated } = await api.removePhoto(auth.token);
      auth.setCustomer(updated);
    } catch (failure) {
      Alert.alert("That didn't work", failure.message);
    } finally {
      setBusy(false);
    }
  };

  const choose = () => {
    if (!customer.photoUrl) return pick();
    if (Platform.OS === 'web') return pick();
    Alert.alert('Profile photo', '', [
      { text: 'Choose a new photo', onPress: pick },
      { text: 'Remove photo', style: 'destructive', onPress: remove },
      { text: 'Cancel', style: 'cancel' }
    ]);
  };

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={customer.photoUrl ? 'Change profile photo' : 'Add a profile photo'} onPress={choose} disabled={busy} style={styles.avatar}>
      {customer.photoUrl ? <Image source={{ uri: api.serverUrl(customer.photoUrl) }} style={styles.avatarImage} /> : <Text style={styles.initials}>{initials}</Text>}
      <View style={styles.avatarBadge}>{busy ? <ActivityIndicator size="small" color={colors.navy} /> : <Ionicons name="camera" size={13} color={colors.navy} />}</View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  rateNudge: { color: colors.raspberry, fontWeight: '700', marginTop: 2 },
  screen: { flex: 1, backgroundColor: colors.cream },
  center: { alignItems: 'center', justifyContent: 'center' },
  body: { padding: 16, paddingBottom: 32 },
  title: { fontFamily: fonts.serif, fontSize: 32, color: colors.navy, marginBottom: 12 },
  card: { backgroundColor: colors.white, borderRadius: radius.card, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: 'rgba(12, 41, 64, 0.08)' },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontFamily: fonts.serifSemi, fontSize: 20, color: colors.navy, marginBottom: 8 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'center', paddingVertical: 12 },
  linkText: { fontFamily: fonts.sansBold, fontSize: 15, color: colors.steel },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 14 },
  hello: { fontFamily: fonts.serif, fontSize: 28, color: colors.navy },
  contact: { fontFamily: fonts.sans, fontSize: 14, color: colors.muted },
  avatar: { width: 68, height: 68, borderRadius: 34, backgroundColor: colors.sky, alignItems: 'center', justifyContent: 'center' },
  avatarImage: { width: 68, height: 68, borderRadius: 34 },
  initials: { fontFamily: fonts.serif, fontSize: 26, color: colors.navy },
  avatarBadge: { position: 'absolute', right: -2, bottom: -2, width: 26, height: 26, borderRadius: 13, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.line },
  creditCard: { backgroundColor: colors.navy, borderColor: colors.navy },
  eyebrowLight: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.5, textTransform: 'uppercase', color: colors.sky },
  creditAmount: { fontFamily: fonts.serif, fontSize: 38, color: colors.cream, marginTop: 2 },
  creditNote: { fontFamily: fonts.sans, fontSize: 14, color: colors.frost },
  codeRow: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.line },
  code: { fontFamily: fonts.mono, fontSize: 14, color: colors.navy, backgroundColor: colors.blush, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, overflow: 'hidden' },
  codeOffer: { fontFamily: fonts.sansBold, fontSize: 14, color: colors.navy },
  small: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted, marginTop: 4, lineHeight: 18 },
  orderRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.line },
  orderTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  orderRef: { fontFamily: fonts.mono, fontSize: 15, color: colors.navy },
  orderTotal: { fontFamily: fonts.sansBold, fontSize: 15, color: colors.navy },
  due: { fontFamily: fonts.sansBold, fontSize: 13, color: colors.raspberry, marginTop: 4 },
  detail: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
  detailLabel: { fontFamily: fonts.sans, fontSize: 14, color: colors.muted },
  detailValue: { fontFamily: fonts.sansBold, fontSize: 14, color: colors.navy, flexShrink: 1, textAlign: 'right' }
});
