import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useStripe } from '@stripe/stripe-react-native';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { confirmPaidOrder, createPaymentIntent } from '../lib/api';
import { palette } from '../lib/theme';

const STORE_OPEN_HOUR = 12;
const STORE_CLOSE_HOUR = 19;
const SLOT_INTERVAL_MINUTES = 10;
const DATE_OPTIONS_DAYS = 5;

function getItemLeadHours(item) {
  switch (item.id) {
    case 'ice-cream-cake':
      return 24;
    case 'ice-cream-boxes':
    case 'party-box':
      return 12;
    case 'take-home-scoops':
      return 2;
    default:
      return 0.5;
  }
}

function roundUpToSlot(date) {
  const rounded = new Date(date);
  rounded.setSeconds(0, 0);
  const minutes = rounded.getMinutes();
  const remainder = minutes % SLOT_INTERVAL_MINUTES;
  if (remainder !== 0) {
    rounded.setMinutes(minutes + (SLOT_INTERVAL_MINUTES - remainder));
  }
  return rounded;
}

function startOfPickupWindow(date) {
  const next = new Date(date);
  next.setHours(STORE_OPEN_HOUR, 0, 0, 0);
  return next;
}

function endOfPickupWindow(date) {
  const next = new Date(date);
  next.setHours(STORE_CLOSE_HOUR, 0, 0, 0);
  return next;
}

function moveIntoPickupWindow(date) {
  const next = new Date(date);
  const dayStart = startOfPickupWindow(next);
  const dayEnd = endOfPickupWindow(next);

  if (next < dayStart) {
    return dayStart;
  }

  if (next > dayEnd) {
    const tomorrow = new Date(next);
    tomorrow.setDate(tomorrow.getDate() + 1);
    return startOfPickupWindow(tomorrow);
  }

  return next;
}

function formatDateChip(date) {
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  });
}

function formatDateForOrder(date) {
  return date.toLocaleDateString('en-US', {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric'
  });
}

function formatTimeChip(date, isQuickest = false) {
  const time = date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit'
  });
  return isQuickest ? `${time} (Quickest)` : time;
}

function sameDay(left, right) {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

function buildOrderPayload({ fulfillmentMethod, pickupDate, pickupTime, form, includeNapkins, roundUp, items, total }) {
  return {
    fulfillmentMethod,
    pickupTime:
      fulfillmentMethod === 'pickup'
        ? `${formatDateForOrder(pickupDate)} ${pickupTime.toLocaleTimeString('en-US', {
            hour: 'numeric',
            minute: '2-digit'
          })}`
        : '',
    deliveryWindow: fulfillmentMethod === 'delivery' ? 'ASAP' : '',
    notes: `${form.notes}${includeNapkins ? '\nInclude napkins & utensils.' : ''}${roundUp ? '\nRound up donation enabled.' : ''}`.trim(),
    customer: {
      firstName: form.firstName,
      lastName: form.lastName,
      fullName: `${form.firstName} ${form.lastName}`.trim(),
      email: form.email,
      phone: form.phone,
      address: fulfillmentMethod === 'delivery' ? 'Delivery requested' : ''
    },
    total: Number(total.toFixed(2)),
    items: items.map((item) => ({
      productId: item.id,
      name: item.name,
      quantity: item.quantity,
      price: item.price,
      flavor: item.flavor,
      size: item.size,
      cakeBuild: item.cakeBuild,
      customizations: item.customizations
    }))
  };
}

export default function CheckoutScreen({ navigation }) {
  const { items, subtotal, clearCart } = useCart();
  const { user } = useAuth();
  const { initPaymentSheet, presentPaymentSheet } = useStripe();
  const [fulfillmentMethod, setFulfillmentMethod] = useState('pickup');
  const [tipAmount, setTipAmount] = useState(0);
  const [includeNapkins, setIncludeNapkins] = useState(true);
  const [roundUp, setRoundUp] = useState(false);
  const [form, setForm] = useState({
    firstName: user?.firstName || '',
    lastName: user?.lastName || '',
    email: user?.email || '',
    phone: '',
    notes: ''
  });
  const [submitting, setSubmitting] = useState(false);

  const earliestPickup = useMemo(() => {
    const leadHours = items.reduce((maxLead, item) => Math.max(maxLead, getItemLeadHours(item)), 0.5);
    const withLead = new Date(Date.now() + leadHours * 60 * 60 * 1000);
    return moveIntoPickupWindow(roundUpToSlot(withLead));
  }, [items]);

  const pickupDates = useMemo(() => {
    return Array.from({ length: DATE_OPTIONS_DAYS }, (_, index) => {
      const next = new Date(earliestPickup);
      next.setDate(earliestPickup.getDate() + index);
      return startOfPickupWindow(next);
    });
  }, [earliestPickup]);

  const [pickupDate, setPickupDate] = useState(() => pickupDates[0] || new Date());

  useEffect(() => {
    if (!pickupDates.some((date) => sameDay(date, pickupDate))) {
      setPickupDate(pickupDates[0] || new Date());
    }
  }, [pickupDate, pickupDates]);

  const pickupTimeOptions = useMemo(() => {
    const options = [];
    const current = sameDay(pickupDate, earliestPickup)
      ? new Date(earliestPickup)
      : startOfPickupWindow(pickupDate);
    const dayEnd = endOfPickupWindow(pickupDate);

    while (current <= dayEnd && options.length < 8) {
      options.push(new Date(current));
      current.setMinutes(current.getMinutes() + SLOT_INTERVAL_MINUTES);
    }

    return options;
  }, [earliestPickup, pickupDate]);

  const [pickupTime, setPickupTime] = useState(() => pickupTimeOptions[0] || earliestPickup);

  useEffect(() => {
    if (!pickupTimeOptions.some((time) => time.getTime() === pickupTime.getTime())) {
      setPickupTime(pickupTimeOptions[0] || earliestPickup);
    }
  }, [earliestPickup, pickupTime, pickupTimeOptions]);

  const total = subtotal + tipAmount;

  const onCheckout = async () => {
    if (!items.length) {
      navigation.goBack();
      return;
    }

    if (!form.firstName || !form.lastName || !form.email || !form.phone) {
      Alert.alert('Missing info', 'Enter first name, last name, email, and phone before paying.');
      return;
    }

    if (!process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY) {
      Alert.alert('Stripe not configured', 'Add EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY to the mobile app to enable payments.');
      return;
    }

    setSubmitting(true);
    try {
      const orderPayload = buildOrderPayload({
        fulfillmentMethod,
        pickupDate,
        pickupTime,
        form,
        includeNapkins,
        roundUp,
        items,
        total
      });

      const paymentSetup = await createPaymentIntent({
        source: 'mobile',
        total: orderPayload.total,
        items: orderPayload.items,
        customer: orderPayload.customer
      });

      const { error: initError } = await initPaymentSheet({
        merchantDisplayName: 'River City Creamery',
        paymentIntentClientSecret: paymentSetup.clientSecret,
        defaultBillingDetails: {
          name: orderPayload.customer.fullName,
          email: orderPayload.customer.email,
          phone: orderPayload.customer.phone,
          address: orderPayload.customer.address ? { line1: orderPayload.customer.address } : undefined
        },
        returnURL: 'rivercitycreamery://stripe-redirect'
      });

      if (initError) {
        throw new Error(initError.message || 'Unable to initialize secure payment.');
      }

      const { error: paymentError } = await presentPaymentSheet();

      if (paymentError) {
        throw new Error(paymentError.message || 'Payment was canceled.');
      }

      const payload = await confirmPaidOrder({
        ...orderPayload,
        paymentIntentId: paymentSetup.paymentIntentId
      });

      clearCart();
      Alert.alert('Order placed', `Reference: ${String(payload._id || '').slice(-6).toUpperCase()}`, [
        {
          text: 'OK',
          onPress: () => navigation.navigate('Main', { screen: 'Cart' })
        }
      ]);
    } catch (error) {
      Alert.alert('Checkout failed', error.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.totalHeader}>
          <Text style={styles.totalHeaderLabel}>Total {formatCurrency(total)}</Text>
        </View>

        <View style={styles.toggleWrap}>
          <Pressable
            style={[styles.toggleButton, fulfillmentMethod === 'pickup' && styles.toggleButtonActive]}
            onPress={() => setFulfillmentMethod('pickup')}
          >
            <Text style={[styles.toggleLabel, fulfillmentMethod === 'pickup' && styles.toggleLabelActive]}>Pickup</Text>
          </Pressable>
          <Pressable
            style={[styles.toggleButton, fulfillmentMethod === 'delivery' && styles.toggleButtonActive]}
            onPress={() => setFulfillmentMethod('delivery')}
          >
            <Text style={[styles.toggleLabel, fulfillmentMethod === 'delivery' && styles.toggleLabelActive]}>Delivery</Text>
          </Pressable>
        </View>

        <View style={styles.infoSection}>
          <Text style={styles.kicker}>Pickup Location</Text>
          <View style={styles.infoRow}>
            <Text style={styles.infoTitle}>2995 N Reserve St Ste A{'\n'}Missoula, MT 59808</Text>
            <Text style={styles.changeLink}>Change</Text>
          </View>
        </View>

        <View style={styles.cardSection}>
          <View style={styles.cardCopy}>
            <Text style={styles.kicker}>Pickup Info</Text>
            <Text style={styles.cardBody}>Grab your order from our pickup shelves.</Text>
          </View>
          <View style={styles.illustration}>
            <Text style={styles.illustrationEmoji}>🍦</Text>
          </View>
        </View>

        <View style={styles.infoSection}>
          <Text style={styles.kicker}>Pickup Date</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.timeRow}>
            {pickupDates.map((date, index) => (
              <Pressable
                key={date.toISOString()}
                style={[styles.timeChip, sameDay(pickupDate, date) && styles.timeChipActive]}
                onPress={() => setPickupDate(date)}
              >
                <Text style={[styles.timeChipLabel, sameDay(pickupDate, date) && styles.timeChipLabelActive]}>
                  {index === 0 ? `${formatDateChip(date)} (Earliest)` : formatDateChip(date)}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>

        <View style={styles.infoSection}>
          <Text style={styles.kicker}>Pickup Time</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.timeRow}>
            {pickupTimeOptions.map((time, index) => (
              <Pressable
                key={time.toISOString()}
                style={[styles.timeChip, pickupTime.getTime() === time.getTime() && styles.timeChipActive]}
                onPress={() => setPickupTime(time)}
              >
                <Text
                  style={[
                    styles.timeChipLabel,
                    pickupTime.getTime() === time.getTime() && styles.timeChipLabelActive
                  ]}
                >
                  {formatTimeChip(time, index === 0 && sameDay(pickupDate, earliestPickup))}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          <Text style={styles.helperText}>
            Earliest ready time is based on the longest-prep item in your cart.
          </Text>
        </View>

        <View style={styles.totalsBlock}>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Napkins & Utensils</Text>
            <Pressable style={styles.checkboxRow} onPress={() => setIncludeNapkins((current) => !current)}>
              <View style={[styles.checkbox, includeNapkins && styles.checkboxActive]}>
                {includeNapkins ? <Text style={styles.checkMark}>✓</Text> : null}
              </View>
            </Pressable>
          </View>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Bag Total</Text>
            <Text style={styles.summaryValue}>{formatCurrency(subtotal)}</Text>
          </View>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Subtotal</Text>
            <Text style={styles.summaryValue}>{formatCurrency(subtotal)}</Text>
          </View>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryMuted}>Tax</Text>
            <Text style={styles.summaryMuted}>{formatCurrency(0)}</Text>
          </View>
        </View>

        <View style={styles.tipSection}>
          <Text style={styles.kicker}>Tip The Crew</Text>
          <Text style={styles.tipCopy}>Show some love to the team that prepares your order.</Text>
          <View style={styles.tipRow}>
            {[0, 2, 4, 6].map((tip) => (
              <Pressable
                key={tip}
                style={[styles.tipChip, tipAmount === tip && styles.tipChipActive]}
                onPress={() => setTipAmount(tip)}
              >
                <Text style={[styles.tipChipLabel, tipAmount === tip && styles.tipChipLabelActive]}>
                  {tip === 0 ? 'No Tip' : formatCurrency(tip)}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={styles.roundUpSection}>
          <Text style={styles.kicker}>Round Up & Donate</Text>
          <Text style={styles.roundUpTitle}>Big Brothers Big Sisters</Text>
          <Text style={styles.roundUpCopy}>Create and support one-to-one mentoring relationships that ignite the power and promise of youth.</Text>
          <Pressable style={styles.checkboxLine} onPress={() => setRoundUp((current) => !current)}>
            <View style={[styles.checkbox, roundUp && styles.checkboxActive]}>
              {roundUp ? <Text style={styles.checkMark}>✓</Text> : null}
            </View>
            <View style={styles.checkboxTextWrap}>
              <Text style={styles.checkboxTitle}>Yes, I want to round up</Text>
              <Text style={styles.checkboxCopy}>100% of funds donated to cause</Text>
            </View>
          </Pressable>
        </View>

        <View style={styles.paymentSection}>
          <Text style={styles.paymentTotalLabel}>Total</Text>
          <Text style={styles.paymentTotalValue}>{formatCurrency(total)}</Text>

          <View style={styles.payRow}>
            <Text style={styles.payLabel}>Pay</Text>
            <Text style={styles.payValue}>{formatCurrency(total)} with Stripe</Text>
          </View>

          <View style={styles.cardMock}>
            <Text style={styles.cardNumber}>Secure card entry opens in an in-app Stripe sheet.</Text>
            <View style={styles.cardBottomRow}>
              <Text style={styles.cardMeta}>No browser redirect</Text>
              <Text style={styles.cardMeta}>PCI handled by Stripe</Text>
            </View>
          </View>
        </View>

        <View style={styles.customerSection}>
          <Text style={styles.kicker}>Customer Info</Text>
          <TextInput
            style={styles.input}
            placeholder="First name"
            value={form.firstName}
            onChangeText={(value) => setForm((current) => ({ ...current, firstName: value }))}
          />
          <TextInput
            style={styles.input}
            placeholder="Last name"
            value={form.lastName}
            onChangeText={(value) => setForm((current) => ({ ...current, lastName: value }))}
          />
          <TextInput
            style={styles.input}
            placeholder="Email"
            value={form.email}
            onChangeText={(value) => setForm((current) => ({ ...current, email: value }))}
          />
          <TextInput
            style={styles.input}
            placeholder="Phone"
            value={form.phone}
            onChangeText={(value) => setForm((current) => ({ ...current, phone: value }))}
          />
          <TextInput
            style={[styles.input, styles.notesInput]}
            placeholder="Order notes"
            value={form.notes}
            onChangeText={(value) => setForm((current) => ({ ...current, notes: value }))}
            multiline
          />
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <Pressable style={[styles.payButton, (!items.length || submitting) && styles.payButtonDisabled]} onPress={onCheckout} disabled={!items.length || submitting}>
          <Text style={styles.payButtonLabel}>{submitting ? 'Submitting...' : 'Hold To Pay'}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

function formatCurrency(value) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD'
  }).format(value);
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: palette.page
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 120,
    gap: 22
  },
  totalHeader: {
    alignItems: 'center'
  },
  totalHeaderLabel: {
    color: palette.navy,
    fontSize: 22,
    fontWeight: '900',
    textTransform: 'uppercase'
  },
  toggleWrap: {
    flexDirection: 'row',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: palette.river,
    overflow: 'hidden',
    alignSelf: 'center'
  },
  toggleButton: {
    minWidth: 118,
    paddingVertical: 11,
    alignItems: 'center',
    backgroundColor: '#ffffff'
  },
  toggleButtonActive: {
    backgroundColor: palette.navy
  },
  toggleLabel: {
    color: palette.navy,
    fontSize: 13,
    fontWeight: '800',
    textTransform: 'uppercase'
  },
  toggleLabelActive: {
    color: '#ffffff'
  },
  infoSection: {
    gap: 10,
    paddingBottom: 18,
    borderBottomWidth: 1,
    borderBottomColor: palette.border
  },
  kicker: {
    color: palette.muted,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 1.4
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12
  },
  infoTitle: {
    flex: 1,
    color: palette.navy,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800'
  },
  changeLink: {
    color: palette.river,
    fontSize: 14,
    fontWeight: '800',
    textTransform: 'uppercase'
  },
  cardSection: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 18,
    paddingBottom: 18,
    borderBottomWidth: 1,
    borderBottomColor: palette.border
  },
  cardCopy: {
    flex: 1,
    gap: 10
  },
  cardBody: {
    color: palette.navy,
    fontSize: 16,
    lineHeight: 22
  },
  illustration: {
    width: 92,
    height: 92,
    borderRadius: 24,
    backgroundColor: palette.mist,
    alignItems: 'center',
    justifyContent: 'center'
  },
  illustrationEmoji: {
    fontSize: 42
  },
  timeRow: {
    gap: 12,
    paddingRight: 20
  },
  timeChip: {
    borderWidth: 1,
    borderColor: palette.river,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 12,
    backgroundColor: '#ffffff'
  },
  timeChipActive: {
    backgroundColor: palette.navy,
    borderColor: palette.navy
  },
  timeChipLabel: {
    color: palette.navy,
    fontSize: 13,
    fontWeight: '800'
  },
  timeChipLabelActive: {
    color: '#ffffff'
  },
  helperText: {
    color: palette.muted,
    fontSize: 13,
    lineHeight: 18
  },
  totalsBlock: {
    gap: 12,
    paddingBottom: 18,
    borderBottomWidth: 1,
    borderBottomColor: palette.border
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12
  },
  summaryLabel: {
    color: palette.navy,
    fontSize: 18,
    fontWeight: '800'
  },
  summaryValue: {
    color: palette.navy,
    fontSize: 18,
    fontWeight: '800'
  },
  summaryMuted: {
    color: palette.muted,
    fontSize: 16
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center'
  },
  checkboxActive: {
    backgroundColor: palette.river,
    borderColor: palette.river
  },
  checkMark: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '900'
  },
  tipSection: {
    gap: 12,
    paddingBottom: 18,
    borderBottomWidth: 1,
    borderBottomColor: palette.border
  },
  tipCopy: {
    color: palette.navy,
    fontSize: 16,
    lineHeight: 22
  },
  tipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10
  },
  tipChip: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#ffffff'
  },
  tipChipActive: {
    backgroundColor: palette.mist,
    borderColor: palette.river
  },
  tipChipLabel: {
    color: palette.navy,
    fontWeight: '800'
  },
  tipChipLabelActive: {
    color: palette.river
  },
  roundUpSection: {
    gap: 10,
    paddingBottom: 18,
    borderBottomWidth: 1,
    borderBottomColor: palette.border
  },
  roundUpTitle: {
    color: palette.navy,
    fontSize: 22,
    fontWeight: '900'
  },
  roundUpCopy: {
    color: palette.muted,
    lineHeight: 21
  },
  checkboxLine: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start'
  },
  checkboxTextWrap: {
    flex: 1,
    gap: 4
  },
  checkboxTitle: {
    color: palette.navy,
    fontWeight: '800'
  },
  checkboxCopy: {
    color: palette.muted,
    fontSize: 13
  },
  paymentSection: {
    gap: 12,
    paddingBottom: 18,
    borderBottomWidth: 1,
    borderBottomColor: palette.border
  },
  paymentTotalLabel: {
    color: palette.navy,
    fontSize: 18,
    fontWeight: '800'
  },
  paymentTotalValue: {
    color: palette.navy,
    fontSize: 36,
    fontWeight: '900'
  },
  payRow: {
    gap: 4
  },
  payLabel: {
    color: palette.muted,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 1.4
  },
  payValue: {
    color: palette.navy,
    fontSize: 22,
    fontWeight: '800'
  },
  cardMock: {
    backgroundColor: '#1f45d1',
    borderRadius: 22,
    padding: 20,
    gap: 28
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  cardBrand: {
    backgroundColor: '#ffffff',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6
  },
  cardBrandLabel: {
    color: '#1f45d1',
    fontWeight: '900'
  },
  cardRemove: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.8)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8
  },
  cardRemoveLabel: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase'
  },
  cardNumber: {
    color: '#ffffff',
    fontSize: 24,
    fontWeight: '800'
  },
  cardBottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between'
  },
  cardMeta: {
    color: '#ffffff',
    opacity: 0.95
  },
  customerSection: {
    gap: 12
  },
  input: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 14,
    color: palette.text,
    minHeight: 54
  },
  notesInput: {
    minHeight: 108,
    textAlignVertical: 'top'
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 24,
    backgroundColor: 'rgba(255,255,255,0.97)'
  },
  payButton: {
    backgroundColor: palette.navy,
    borderRadius: 999,
    paddingVertical: 20,
    alignItems: 'center'
  },
  payButtonDisabled: {
    opacity: 0.55
  },
  payButtonLabel: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '900',
    textTransform: 'uppercase',
    letterSpacing: 0.8
  }
});
