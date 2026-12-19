import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { orderItems, useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import * as api from '../lib/api';
import { usePaymentSheet, paymentsAvailable } from '../lib/payments';
import { stripePublishableKey } from '../lib/StripeRoot';
import { itemDetails, itemTitle } from '../lib/describe';
import { colors, fonts, radius, shadow } from '../lib/theme';
import { currency } from '../lib/format';
import { Button, Checkbox, Choice, CloseButton, Field, Message, Pill } from '../components/ui';

const blankForm = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  fulfillmentMethod: 'pickup',
  address: '',
  deliveryZip: '',
  pickupTime: '',
  deliveryWindow: '',
  notes: '',
  orderEmail: true,
  orderSms: false,
  marketingEmail: false,
  marketingSms: false,
  agreeTerms: false
};

const groupByDay = (slots) => {
  const days = [];
  for (const slot of slots) {
    let day = days.find((entry) => entry.day === slot.day);
    if (!day) {
      day = { day: slot.day, date: slot.date, slots: [] };
      days.push(day);
    }
    day.slots.push(slot);
  }
  return days;
};

export default function CheckoutScreen({ navigation }) {
  const cart = useCart();
  const auth = useAuth();
  const pay = usePaymentSheet();
  const insets = useSafeAreaInsets();
  const [form, setForm] = useState(blankForm);
  const set = (name) => (value) => setForm((current) => ({ ...current, [name]: value }));

  const [stores, setStores] = useState([]);
  const [storeId, setStoreId] = useState('');
  const [pickupTimes, setPickupTimes] = useState({ status: 'loading', times: [] });
  const [windows, setWindows] = useState({ status: 'idle', windows: [] });
  const [pickupDay, setPickupDay] = useState('');
  const [deliveryDay, setDeliveryDay] = useState('');

  const [pricing, setPricing] = useState(null);
  const [pricingError, setPricingError] = useState('');
  const [zipMessage, setZipMessage] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [appliedCode, setAppliedCode] = useState('');
  const [codeMessage, setCodeMessage] = useState({ type: 'idle', text: '' });
  const [status, setStatus] = useState({ type: 'idle', message: '' });
  const [useCredit, setUseCredit] = useState(true);

  // Signed in: their details are filled in (anything already typed stays).
  const customer = auth.customer;
  useEffect(() => {
    if (!customer) return;
    setForm((current) => ({
      ...current,
      firstName: current.firstName || customer.firstName || '',
      lastName: current.lastName || customer.lastName || '',
      email: current.email || customer.email || '',
      phone: current.phone || customer.phone || ''
    }));
  }, [customer]);

  const isDelivery = form.fulfillmentMethod === 'delivery';
  const zip = form.deliveryZip.trim();
  const zipReady = /^\d{5}$/.test(zip);
  const items = useMemo(() => orderItems(cart.items), [cart.items]);

  // Stores open for pickup; one store is chosen for the customer.
  useEffect(() => {
    api
      .getStores()
      .then((payload) => {
        const pickup = (payload.stores || []).filter((store) => store.pickup);
        setStores(pickup);
        if (pickup.length === 1) setStoreId(pickup[0].id);
        else if (!pickup.length) setPickupTimes({ status: 'ready', times: [] });
      })
      .catch(() => setPickupTimes({ status: 'error', times: [] }));
  }, []);

  useEffect(() => {
    if (!storeId) return;
    let live = true;
    setPickupTimes({ status: 'loading', times: [] });
    api
      .getPickupTimes(storeId)
      .then((payload) => {
        if (!live) return;
        const times = payload.times || [];
        setPickupTimes({ status: 'ready', times });
        setPickupDay((day) => (times.some((slot) => slot.day === day) ? day : times[0]?.day || ''));
        setForm((current) => ({ ...current, pickupTime: times.some((slot) => slot.value === current.pickupTime) ? current.pickupTime : '' }));
      })
      .catch(() => live && setPickupTimes({ status: 'error', times: [] }));
    return () => {
      live = false;
    };
  }, [storeId]);

  useEffect(() => {
    if (!isDelivery || windows.status !== 'idle') return;
    setWindows({ status: 'loading', windows: [] });
    api
      .getDeliveryWindows()
      .then((payload) => {
        const list = payload.windows || [];
        setWindows({ status: 'ready', windows: list });
        setDeliveryDay(list[0]?.day || '');
      })
      .catch(() => setWindows({ status: 'error', windows: [] }));
  }, [isDelivery, windows.status]);

  // Server prices: items, delivery fee, discount and total. Re-priced when the cart,
  // delivery ZIP or code changes.
  useEffect(() => {
    if (!items.length) return;
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const priced = await api.priceCart({
          items,
          fulfillmentMethod: form.fulfillmentMethod,
          deliveryZip: isDelivery && zipReady ? zip : '',
          discountCode: appliedCode,
          customer: { email: form.email.trim(), phone: form.phone.trim() },
          useStoreCredit: useCredit
        }, auth.token);
        if (!live) return;
        setPricingError('');
        setZipMessage('');
        // A cart saved before a price change takes the current prices.
        cart.items.forEach((item, index) => {
          const fresh = priced.items[index]?.price;
          if (fresh !== undefined && Math.round(fresh * 100) !== Math.round(item.price * 100)) {
            cart.replace(item.cartId, { ...item, price: fresh });
          }
        });
        if (appliedCode) setCodeMessage({ type: 'success', text: `${priced.discountCode} applied.` });
        setPricing(priced);
      } catch (error) {
        if (!live) return;
        if (error.code === 'DISCOUNT_CODE') {
          setCodeMessage({ type: 'error', text: error.message });
          setAppliedCode('');
        } else if (error.code === 'DELIVERY_CLOSED') {
          setForm((current) => ({ ...current, fulfillmentMethod: 'pickup', address: '', deliveryWindow: '', deliveryZip: '' }));
        } else if (error.code === 'DELIVERY_ZIP') {
          setZipMessage(error.message);
          setPricing(null);
        } else {
          setPricingError(error.message);
        }
      }
    }, 350);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // The email and phone only matter for a code tied to a customer; they're read when a code is applied.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, form.fulfillmentMethod, zip, zipReady, appliedCode, useCredit, auth.token]);

  const partyNight = Boolean(pricing?.partyNight);
  // Store credit the server says they have, and how much comes off this order.
  const credit = { available: Number(pricing?.storeCredit?.available || 0), applied: Number(pricing?.storeCredit?.applied || 0) };
  const savedCodes = (auth.account?.discountCodes || []).filter((code) => code.code !== appliedCode);
  const amountDue = pricing ? Number(pricing.amountDue ?? pricing.total) : null;
  const freeOrder = pricing && !partyNight && Math.round(amountDue * 100) === 0 && !pricing.needsDeliveryZip;
  const deliveryClosed = pricing ? !pricing.deliveryOpen : false;

  const applyCode = (picked) => {
    const next = (typeof picked === 'string' ? picked : codeInput).trim().toUpperCase();
    if (typeof picked === 'string') setCodeInput(next);
    if (!next) {
      setCodeMessage({ type: 'error', text: 'Enter a code.' });
      return;
    }
    setCodeMessage({ type: 'loading', text: 'Checking code…' });
    if (next === appliedCode) setAppliedCode('');
    setTimeout(() => setAppliedCode(next), 0);
  };

  const payload = () => ({
    communicationPreferences: { orderEmail: form.orderEmail, orderSms: form.orderSms, marketingEmail: form.marketingEmail, marketingSms: form.marketingSms },
    termsAccepted: form.agreeTerms === true,
    fulfillmentMethod: form.fulfillmentMethod,
    deliveryZip: isDelivery ? zip : '',
    discountCode: pricing?.discountCode || '',
    pickupTime: isDelivery ? '' : form.pickupTime,
    storeId: isDelivery ? '' : storeId,
    deliveryWindow: isDelivery ? form.deliveryWindow : '',
    notes: form.notes.trim(),
    customer: {
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      fullName: `${form.firstName} ${form.lastName}`.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      address: isDelivery ? form.address.trim() : ''
    },
    total: pricing.total,
    useStoreCredit: Boolean(credit.applied),
    items
  });

  const fail = (message) => setStatus({ type: 'error', message });

  const finish = (order) => {
    cart.clear();
    if (auth.signedIn) auth.refresh();
    navigation.reset({ index: 1, routes: [{ name: 'Tabs' }, { name: 'Confirmation', params: { order } }] });
  };

  const submit = async () => {
    if (!pricing) return fail(pricingError || 'Your total is still loading.');
    if (!form.firstName.trim() || !form.lastName.trim()) return fail('Enter your first and last name.');
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) return fail('Enter a valid email.');
    if (form.phone.replace(/\D/g, '').length < 10) return fail('Enter a phone number we can reach you at.');
    if (isDelivery) {
      if (!form.address.trim()) return fail('Enter the delivery address.');
      if (!zipReady || pricing.needsDeliveryZip) return fail('Enter a 5-digit delivery ZIP code.');
      if (!form.deliveryWindow) return fail('Choose a delivery window.');
    } else if (!form.pickupTime) {
      return fail('Choose a pickup time.');
    }
    if (!form.agreeTerms) return fail('Please agree to the Terms of Service and Privacy Policy.');

    setStatus({ type: 'loading', message: '' });
    try {
      if (!isDelivery) await api.checkPickup(storeId, form.pickupTime);
      const order = payload();
      if (partyNight) return finish(await api.savePartyOrder(order));
      if (freeOrder) return finish(await api.placeFreeOrder(order, auth.token));
      if (!paymentsAvailable) throw new Error('Card payment works in the iPhone and Android app, not in the browser preview.');
      if (!stripePublishableKey) throw new Error('Card payments are not set up in this build.');

      const intent = await api.createPaymentIntent(order, auth.token);
      const result = await pay({ clientSecret: intent.clientSecret, customer: order.customer, testMode: stripePublishableKey.startsWith('pk_test_') });
      if (result === 'cancelled') {
        setStatus({ type: 'idle', message: '' });
        return;
      }
      finish(await api.confirmPaidOrder({ ...order, paymentIntentId: intent.paymentIntentId }, auth.token));
    } catch (error) {
      fail(error.message || 'There was a problem placing your order.');
    }
  };

  const pickupDays = groupByDay(pickupTimes.times);
  const deliveryDays = groupByDay(windows.windows);
  const shownPickup = pickupDays.find((day) => day.day === pickupDay) || pickupDays[0];
  const shownDelivery = deliveryDays.find((day) => day.day === deliveryDay) || deliveryDays[0];
  const buttonTitle = partyNight ? `Save order ${currency(pricing.total)}` : freeOrder ? 'Place order ($0.00)' : pricing ? `Pay ${currency(amountDue)}` : 'Pay';

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.head}>
        <Text style={styles.title}>Checkout</Text>
        <CloseButton onPress={() => navigation.goBack()} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Section title="Your order">
            {cart.items.map((item) => (
              <View key={item.cartId} style={styles.summaryLine}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.summaryName}>
                    {item.quantity} × {itemTitle(item)}
                  </Text>
                  <Text style={styles.summaryDetail} numberOfLines={2}>
                    {itemDetails(item).join(' · ')}
                  </Text>
                </View>
                <Text style={styles.summaryPrice}>{currency(item.price * item.quantity)}</Text>
              </View>
            ))}
          </Section>

          <Section title="Pickup or delivery">
            <View style={styles.toggle}>
              <Choice label="Pickup" selected={!isDelivery} onPress={() => setForm((current) => ({ ...current, fulfillmentMethod: 'pickup', address: '', deliveryWindow: '', deliveryZip: '' }))} style={styles.toggleChoice} />
              <Choice
                label="Local delivery"
                detail={deliveryClosed ? `Starts ${pricing.deliveryStartsOn}` : undefined}
                selected={isDelivery}
                disabled={deliveryClosed}
                onPress={() => setForm((current) => ({ ...current, fulfillmentMethod: 'delivery', pickupTime: '' }))}
                style={styles.toggleChoice}
              />
            </View>
            {!isDelivery ? (
              <>
                {stores.length > 1 ? (
                  <View style={{ marginBottom: 8 }}>
                    {stores.map((store) => (
                      <Choice key={store.id} label={store.name} detail={store.today} selected={store.id === storeId} onPress={() => setStoreId(store.id)} />
                    ))}
                  </View>
                ) : stores[0] ? (
                  <Text style={styles.storeLine}>
                    {stores[0].name} · {stores[0].today}
                  </Text>
                ) : null}
                <TimePicker status={pickupTimes.status} days={pickupDays} shown={shownPickup} onDay={setPickupDay} value={form.pickupTime} valueOf={(slot) => slot.value} onPick={set('pickupTime')} empty="No pickup times are open right now. Call us and we'll help." label="Pickup time" />
              </>
            ) : (
              <>
                <Field label="Delivery address" value={form.address} onChangeText={set('address')} placeholder="Street address" autoComplete="street-address" textContentType="fullStreetAddress" />
                <Field label="ZIP code" value={form.deliveryZip} onChangeText={(value) => set('deliveryZip')(value.replace(/\D/g, '').slice(0, 5))} keyboardType="number-pad" placeholder="59801" autoComplete="postal-code" textContentType="postalCode" />
                {zipMessage ? <Message type="error">{zipMessage}</Message> : null}
                <TimePicker status={windows.status} days={deliveryDays} shown={shownDelivery} onDay={setDeliveryDay} value={form.deliveryWindow} valueOf={(slot) => slot.label} onPick={set('deliveryWindow')} empty="No delivery times are open right now. Choose pickup or call us." label="Delivery window" />
              </>
            )}
          </Section>

          <Section title="Your details">
            {!auth.signedIn ? (
              <Text style={styles.signIn} onPress={() => navigation.navigate('SignIn')} accessibilityRole="link">
                Ordered with us before? Sign in for your details, store credit and codes.
              </Text>
            ) : null}
            <View style={styles.row}>
              <Field label="First name" value={form.firstName} onChangeText={set('firstName')} style={{ flex: 1 }} autoComplete="given-name" textContentType="givenName" />
              <Field label="Last name" value={form.lastName} onChangeText={set('lastName')} style={{ flex: 1 }} autoComplete="family-name" textContentType="familyName" />
            </View>
            <Field label="Email" value={form.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" />
            <Field label="Phone" value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" />
            <Field label="Notes (optional)" value={form.notes} onChangeText={set('notes')} placeholder="Anything we should know" multiline maxLength={500} />
          </Section>

          <Section title="Stay in the loop">
            <Text style={styles.groupTitle}>Order updates</Text>
            <Checkbox checked={form.orderEmail} onChange={set('orderEmail')} title="Email me order updates" detail="Your confirmation and pickup or delivery reminders, sent to the email above." />
            <Checkbox checked={form.orderSms} onChange={set('orderSms')} title="Text me order updates" detail="Order confirmations and pickup or delivery reminders from Steel Barrel Creamery, sent to the phone number above. About 2 messages per order." />
            <Text style={[styles.groupTitle, { marginTop: 10 }]}>New flavors and offers (optional)</Text>
            <Checkbox checked={form.marketingEmail} onChange={set('marketingEmail')} title="Email me new flavors, offers, and creamery news" detail="We'll send a verification link before subscribing you. Unsubscribe in any marketing email or manage preferences in your account." />
            <Checkbox checked={form.marketingSms} onChange={set('marketingSms')} title="Text me new flavors and offers" detail="Recurring automated marketing texts about new flavors, specials and events from Steel Barrel Creamery, sent to the phone number above. Up to 4 messages per month, never between 9 PM and 8 AM." />
            <Text style={styles.disclosure}>
              Msg & data rates may apply. Message frequency varies by message type. You are not required to consent as a condition of purchase. Reply STOP to opt out of any or all messages at any time. Reply HELP for help or contact us at hello@steelbarrelcreamery.com.
            </Text>
          </Section>

          <Section title="Total">
            <View style={styles.codeRow}>
              {appliedCode && codeMessage.type === 'success' ? (
                <>
                  <Text style={[styles.summaryName, { flex: 1 }]}>Code {appliedCode}</Text>
                  <Button
                    small
                    variant="secondary"
                    title="Remove"
                    onPress={() => {
                      setAppliedCode('');
                      setCodeInput('');
                      setCodeMessage({ type: 'idle', text: '' });
                    }}
                  />
                </>
              ) : (
                <>
                  <Field value={codeInput} onChangeText={setCodeInput} placeholder="Discount code" autoCapitalize="characters" autoCorrect={false} style={{ flex: 1, marginBottom: 0 }} accessibilityLabel="Discount code" />
                  <Button small variant="secondary" title="Apply" onPress={applyCode} loading={codeMessage.type === 'loading'} />
                </>
              )}
            </View>
            {codeMessage.type === 'error' ? <Message type="error">{codeMessage.text}</Message> : null}
            {savedCodes.length && !(appliedCode && codeMessage.type === 'success') ? (
              <View style={styles.savedCodes}>
                <Text style={styles.savedLabel}>Your codes:</Text>
                {savedCodes.map((code) => (
                  <Pill key={code.code} label={code.code} onPress={() => applyCode(code.code)} />
                ))}
              </View>
            ) : null}
            {credit.available > 0 && !partyNight ? (
              <Checkbox checked={useCredit} onChange={setUseCredit} title={`Use my store credit (${currency(credit.available)})`} detail={useCredit && credit.applied ? `${currency(credit.applied)} comes off this order.` : undefined} />
            ) : null}
            {pricing ? (
              <View style={{ marginTop: 10 }}>
                <TotalLine label="Subtotal" value={currency(pricing.subtotal)} />
                {isDelivery ? <TotalLine label="Delivery" value={pricing.needsDeliveryZip || !zipReady ? 'Enter ZIP' : currency(pricing.deliveryFee)} /> : null}
                {(pricing.discounts || []).map((line, index) => (
                  <TotalLine key={index} label={line.label} value={`-${currency(line.amount)}`} discount />
                ))}
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>Total</Text>
                  <Text style={styles.total}>{currency(pricing.total)}</Text>
                </View>
                {credit.applied > 0 ? (
                  <>
                    <TotalLine label="Store credit" value={`-${currency(credit.applied)}`} discount />
                    <TotalLine label="Left to pay" value={currency(amountDue)} />
                  </>
                ) : null}
              </View>
            ) : pricingError ? (
              <Message type="error">{pricingError}</Message>
            ) : (
              <ActivityIndicator color={colors.navy} style={{ marginTop: 12 }} />
            )}
            {partyNight ? <Message>Tonight's party orders are paid later by payment link.</Message> : null}
          </Section>

          <Checkbox
            checked={form.agreeTerms}
            onChange={set('agreeTerms')}
            title="I have read and agree to the Terms of Service and Privacy Policy."
          />
          <View style={styles.links}>
            <Text style={styles.link} onPress={() => Linking.openURL(`${api.SITE_URL}/terms`)} accessibilityRole="link">
              Terms of Service
            </Text>
            <Text style={styles.link} onPress={() => Linking.openURL(`${api.SITE_URL}/privacy`)} accessibilityRole="link">
              Privacy Policy
            </Text>
          </View>
        </ScrollView>
        <View style={[styles.foot, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          {status.type === 'error' ? <Message type="error">{status.message}</Message> : null}
          <Button title={buttonTitle} onPress={submit} loading={status.type === 'loading'} disabled={!pricing || !cart.items.length} />
          {!partyNight && !freeOrder ? <Text style={styles.secure}>Card, Apple Pay or Google Pay · processed securely by Stripe</Text> : null}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Section({ title, children }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function TotalLine({ label, value, discount }) {
  return (
    <View style={styles.totalLine}>
      <Text style={[styles.totalLineText, discount && { color: colors.veganText }]}>{label}</Text>
      <Text style={[styles.totalLineText, discount && { color: colors.veganText }]}>{value}</Text>
    </View>
  );
}

// Date pills, then the times on that date.
function TimePicker({ status, days, shown, onDay, value, valueOf, onPick, empty, label }) {
  if (status === 'loading' || status === 'idle') return <ActivityIndicator color={colors.navy} style={{ marginVertical: 12 }} />;
  if (status === 'error') return <Message type="error">Times couldn't load. Pull back and try again.</Message>;
  if (!days.length) return <Message>{empty}</Message>;
  return (
    <View>
      <Text style={styles.pickLabel}>{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
        {days.map((day) => (
          <Pill key={day.day} label={day.date} active={day.day === shown.day} onPress={() => onDay(day.day)} />
        ))}
      </ScrollView>
      <View style={styles.times}>
        {shown.slots.map((slot) => (
          <Choice key={slot.id} label={slot.time} selected={value === valueOf(slot)} onPress={() => onPick(valueOf(slot))} style={styles.time} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingVertical: 10 },
  title: { fontFamily: fonts.serif, fontSize: 30, color: colors.navy },
  body: { paddingHorizontal: 16, paddingBottom: 24 },
  section: { backgroundColor: colors.white, borderRadius: radius.card, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: 'rgba(12, 41, 64, 0.08)' },
  sectionTitle: { fontFamily: fonts.serifSemi, fontSize: 20, color: colors.navy, marginBottom: 10 },
  summaryLine: { flexDirection: 'row', gap: 10, paddingVertical: 6 },
  summaryName: { fontFamily: fonts.sansBold, fontSize: 15, color: colors.navy },
  summaryDetail: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted, marginTop: 2 },
  summaryPrice: { fontFamily: fonts.sansBold, fontSize: 15, color: colors.navy },
  toggle: { flexDirection: 'row', gap: 8, marginBottom: 6 },
  toggleChoice: { flex: 1, alignItems: 'center' },
  storeLine: { fontFamily: fonts.sans, fontSize: 14, color: colors.muted, marginBottom: 10 },
  pickLabel: { fontFamily: fonts.sansBold, fontSize: 14, color: colors.navy, marginBottom: 8, marginTop: 4 },
  times: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  time: { width: '31.5%', alignItems: 'center', paddingHorizontal: 4, marginBottom: 0 },
  row: { flexDirection: 'row', gap: 10 },
  signIn: { fontFamily: fonts.sansBold, fontSize: 14, color: colors.steel, marginBottom: 12, lineHeight: 20 },
  savedCodes: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 10 },
  savedLabel: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted },
  groupTitle: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.4, textTransform: 'uppercase', color: colors.steel },
  disclosure: { fontFamily: fonts.sans, fontSize: 12, color: colors.muted, lineHeight: 17, marginTop: 8 },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  totalLine: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  totalLineText: { fontFamily: fonts.sans, fontSize: 15, color: colors.ink },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', borderTopWidth: 1, borderTopColor: colors.line, marginTop: 6, paddingTop: 8 },
  totalLabel: { fontFamily: fonts.sansBold, fontSize: 16, color: colors.navy },
  total: { fontFamily: fonts.serif, fontSize: 24, color: colors.navy },
  links: { flexDirection: 'row', gap: 18, marginLeft: 36, marginBottom: 8 },
  link: { fontFamily: fonts.sansBold, fontSize: 14, color: colors.steel, textDecorationLine: 'underline' },
  foot: { backgroundColor: colors.white, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line, ...shadow },
  secure: { fontFamily: fonts.sans, fontSize: 12, color: colors.muted, textAlign: 'center', marginTop: 6 }
});
