import React from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCart } from '../context/CartContext';
import { flavorImage, productImages } from '../lib/images';
import { itemDetails, itemTitle } from '../lib/describe';
import { colors, fonts, radius, shadow } from '../lib/theme';
import { currency, plural } from '../lib/format';
import { Button, Stepper } from '../components/ui';

function lineImage(item) {
  if (item.id === 'take-home') return flavorImage(item.flavor);
  return productImages[item.id] || null;
}

export default function CartScreen({ navigation }) {
  const cart = useCart();
  const insets = useSafeAreaInsets();

  if (!cart.items.length) {
    return (
      <SafeAreaView style={[styles.screen, styles.empty]}>
        <Text style={styles.title}>Your cart is empty</Text>
        <Text style={styles.lede}>Pick a few pints, a cake or a party box to get started.</Text>
        <Button title="Start an order" onPress={() => navigation.navigate('OrderTab')} style={{ alignSelf: 'stretch', marginTop: 20 }} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.title}>Your cart</Text>
        <Text style={styles.lede}>{plural(cart.count, 'item')}</Text>
        {cart.items.map((item) => {
          const image = lineImage(item);
          const editable = item.id === 'ice-cream-cake' || item.id === 'party-box';
          return (
            <View key={item.cartId} style={styles.line}>
              <View style={styles.thumb}>{image ? <Image source={image} style={styles.thumbImage} resizeMode="contain" /> : null}</View>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{itemTitle(item)}</Text>
                {itemDetails(item).map((line, index) => (
                  <Text key={index} style={styles.detail}>
                    {line}
                  </Text>
                ))}
                <View style={styles.lineFoot}>
                  <Stepper value={item.quantity} onChange={(next) => cart.setQuantity(item.cartId, next)} min={0} max={50} label={itemTitle(item)} />
                  <Text style={styles.price}>{currency(item.price * item.quantity)}</Text>
                </View>
                <View style={styles.actions}>
                  {editable ? (
                    <Pressable accessibilityRole="button" hitSlop={6} onPress={() => navigation.navigate(item.id === 'ice-cream-cake' ? 'CakeBuilder' : 'PartyBoxBuilder', { cartId: item.cartId })}>
                      <Text style={styles.action}>Edit</Text>
                    </Pressable>
                  ) : null}
                  <Pressable accessibilityRole="button" hitSlop={6} onPress={() => cart.remove(item.cartId)}>
                    <Text style={[styles.action, { color: colors.errorText }]}>Remove</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          );
        })}
      </ScrollView>
      <View style={[styles.foot, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={styles.subtotalRow}>
          <Text style={styles.subtotalLabel}>Subtotal</Text>
          <Text style={styles.subtotal}>{currency(cart.subtotal)}</Text>
        </View>
        <Text style={styles.footNote}>Delivery and any discount are added at checkout.</Text>
        <Button title="Checkout" onPress={() => navigation.navigate('Checkout')} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  empty: { alignItems: 'center', justifyContent: 'center', padding: 28 },
  body: { padding: 16, paddingBottom: 24 },
  title: { fontFamily: fonts.serif, fontSize: 32, color: colors.navy, textAlign: 'left' },
  lede: { fontFamily: fonts.sans, fontSize: 15, color: colors.muted, marginTop: 4, marginBottom: 14 },
  line: { flexDirection: 'row', gap: 12, backgroundColor: colors.white, borderRadius: radius.card, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: 'rgba(12, 41, 64, 0.08)' },
  thumb: { width: 72, height: 72, borderRadius: radius.tile, backgroundColor: colors.tile, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  thumbImage: { width: 64, height: 64 },
  name: { fontFamily: fonts.sansBold, fontSize: 16, color: colors.navy },
  detail: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted, marginTop: 2, lineHeight: 18 },
  lineFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
  price: { fontFamily: fonts.sansBold, fontSize: 16, color: colors.navy },
  actions: { flexDirection: 'row', gap: 18, marginTop: 8 },
  action: { fontFamily: fonts.sansBold, fontSize: 13, color: colors.steel },
  foot: { backgroundColor: colors.white, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line, ...shadow },
  subtotalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  subtotalLabel: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.5, textTransform: 'uppercase', color: colors.steel },
  subtotal: { fontFamily: fonts.serif, fontSize: 24, color: colors.navy },
  footNote: { fontFamily: fonts.sans, fontSize: 12, color: colors.muted, marginTop: 2, marginBottom: 10 }
});
