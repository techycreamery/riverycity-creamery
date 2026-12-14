import React from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCart } from '../context/CartContext';
import { formatCurrency } from '../lib/menuData';
import { palette } from '../lib/theme';

const addOnCards = [
  {
    id: 'addon:fudge',
    name: 'Fudge Sauce',
    price: 1.0,
    image: require('../assets/scoops/chocolate_scoop.png')
  },
  {
    id: 'addon:salted-caramel',
    name: 'Salted Caramel',
    price: 1.0,
    image: require('../assets/scoops/honeycomb_scoop.png')
  },
  {
    id: 'addon:sprinkles',
    name: 'Sprinkles',
    price: 0.75,
    image: require('../assets/scoops/bubblegum_scoop.png')
  },
  {
    id: 'addon:cookie-crumble',
    name: 'Cookie Crumble',
    price: 0.75,
    image: require('../assets/scoops/cookies_and_cream_scoop.png')
  }
];

function itemSummary(item) {
  if (item.cakeBuild?.shape) {
    return [item.size, item.flavor, `Shape: ${item.cakeBuild.shape}`].filter(Boolean).join(' · ');
  }

  if (item.customizations?.takeHomeScoops) {
    return [
      item.customizations.takeHomeScoops.scoopSize,
      item.customizations.takeHomeScoops.vessel,
      item.flavor
    ]
      .filter(Boolean)
      .join(' · ');
  }

  return [item.size, item.flavor].filter(Boolean).join(' · ');
}

export default function CartScreen({ navigation }) {
  const { items, subtotal, itemCount, addItem, updateQuantity, removeItem } = useCart();

  const addQuickItem = (addon) => {
    addItem({
      cartId: addon.id,
      id: addon.id,
      name: addon.name,
      size: 'Add-on',
      flavor: '',
      quantity: 1,
      price: addon.price
    });
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Text style={styles.eyebrow}>Bag</Text>
          <Text style={styles.title}>{itemCount} item{itemCount === 1 ? '' : 's'}</Text>
        </View>

        {items.length ? (
          <View style={styles.cartList}>
            {items.map((item) => (
              <View key={item.cartId} style={styles.cartItem}>
                <View style={styles.cartItemTop}>
                  <View style={styles.cartItemMain}>
                    <Text style={styles.cartName}>{item.name}</Text>
                    {itemSummary(item) ? <Text style={styles.cartMeta}>{itemSummary(item)}</Text> : null}
                    {item.cakeBuild?.sauces?.length ? (
                      <Text style={styles.cartMeta}>Sauces: {item.cakeBuild.sauces.join(', ')}</Text>
                    ) : null}
                    {item.cakeBuild?.message ? <Text style={styles.cartMeta}>Writing: {item.cakeBuild.message}</Text> : null}
                  </View>
                  <Text style={styles.cartPrice}>{formatCurrency(item.price * item.quantity)}</Text>
                </View>

                <View style={styles.cartItemActions}>
                  <View style={styles.qtyControl}>
                    <Pressable onPress={() => updateQuantity(item.cartId, item.quantity - 1)} style={styles.qtyButton}>
                      <Text style={styles.qtyButtonLabel}>−</Text>
                    </Pressable>
                    <Text style={styles.qtyValue}>{item.quantity}</Text>
                    <Pressable onPress={() => updateQuantity(item.cartId, item.quantity + 1)} style={styles.qtyButton}>
                      <Text style={styles.qtyButtonLabel}>+</Text>
                    </Pressable>
                  </View>
                  <View style={styles.linkRow}>
                    <Text style={styles.actionLink} onPress={() => removeItem(item.cartId)}>
                      Remove
                    </Text>
                    <Text style={styles.actionLink} onPress={() => addItem({ ...item, cartId: `${item.cartId}:duplicate:${Date.now()}` })}>
                      Duplicate
                    </Text>
                  </View>
                </View>
              </View>
            ))}
          </View>
        ) : (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Your cart is empty.</Text>
            <Text style={styles.emptyCopy}>Add some scoops, cakes, or freezer-ready pints from the menu.</Text>
          </View>
        )}

        <View style={styles.completeCard}>
          <View style={styles.completeHeader}>
            <Text style={styles.completeTitle}>Complete your order</Text>
          </View>

          <View style={styles.addonRow}>
            {addOnCards.map((addon) => (
              <Pressable key={addon.id} style={styles.addonCard} onPress={() => addQuickItem(addon)}>
                <Image source={addon.image} style={styles.addonImage} resizeMode="contain" />
                <Text style={styles.addonName}>{addon.name}</Text>
                <Text style={styles.addonPrice}>{formatCurrency(addon.price)}</Text>
              </Pressable>
            ))}
          </View>

          <Pressable style={styles.menuButton} onPress={() => navigation.navigate('Order')}>
            <Text style={styles.menuButtonLabel}>+ Add Another Menu Item</Text>
          </Pressable>
        </View>

        <View style={styles.totalsCard}>
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Bag Total</Text>
            <Text style={styles.totalValue}>{formatCurrency(subtotal)}</Text>
          </View>
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Subtotal</Text>
            <Text style={styles.totalValue}>{formatCurrency(subtotal)}</Text>
          </View>
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <View style={styles.footerTotalRow}>
          <Text style={styles.footerTotalLabel}>Total</Text>
          <Text style={styles.footerTotalValue}>{formatCurrency(subtotal)}</Text>
        </View>
        <Pressable style={[styles.checkoutButton, !items.length && styles.checkoutButtonDisabled]} onPress={() => navigation.navigate('Checkout')} disabled={!items.length}>
          <Text style={styles.checkoutButtonLabel}>Continue to Payment</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: palette.page
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 150,
    gap: 20
  },
  header: {
    gap: 4
  },
  eyebrow: {
    color: palette.river,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 1.4
  },
  title: {
    color: palette.navy,
    fontSize: 32,
    fontWeight: '900'
  },
  cartList: {
    gap: 22
  },
  cartItem: {
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
    paddingBottom: 18,
    gap: 12
  },
  cartItemTop: {
    flexDirection: 'row',
    gap: 12
  },
  cartItemMain: {
    flex: 1,
    gap: 4
  },
  cartName: {
    color: palette.navy,
    fontSize: 28,
    lineHeight: 30,
    fontWeight: '900'
  },
  cartMeta: {
    color: palette.muted,
    lineHeight: 20
  },
  cartPrice: {
    color: palette.navy,
    fontSize: 26,
    fontWeight: '900'
  },
  cartItemActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 14
  },
  qtyControl: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  qtyButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: palette.mist,
    alignItems: 'center',
    justifyContent: 'center'
  },
  qtyButtonLabel: {
    color: palette.river,
    fontSize: 20,
    fontWeight: '900'
  },
  qtyValue: {
    color: palette.navy,
    fontWeight: '900',
    minWidth: 16,
    textAlign: 'center'
  },
  linkRow: {
    flexDirection: 'row',
    gap: 18
  },
  actionLink: {
    color: palette.river,
    fontSize: 13,
    fontWeight: '800',
    textTransform: 'uppercase'
  },
  emptyCard: {
    backgroundColor: palette.card,
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: palette.border,
    gap: 8
  },
  emptyTitle: {
    color: palette.navy,
    fontSize: 24,
    fontWeight: '900'
  },
  emptyCopy: {
    color: palette.muted,
    lineHeight: 21
  },
  completeCard: {
    gap: 16
  },
  completeHeader: {
    gap: 12
  },
  completeTitle: {
    color: palette.navy,
    fontSize: 28,
    lineHeight: 30,
    fontWeight: '900'
  },
  addonRow: {
    flexDirection: 'row',
    gap: 12
  },
  addonCard: {
    flex: 1,
    alignItems: 'center',
    gap: 8
  },
  addonImage: {
    width: 74,
    height: 74,
    borderRadius: 37
  },
  addonName: {
    color: palette.navy,
    fontSize: 14,
    lineHeight: 16,
    fontWeight: '800',
    textAlign: 'center'
  },
  addonPrice: {
    color: palette.muted,
    fontSize: 13
  },
  menuButton: {
    borderWidth: 1,
    borderColor: palette.river,
    borderRadius: 999,
    paddingVertical: 14,
    alignItems: 'center'
  },
  menuButtonLabel: {
    color: palette.river,
    fontSize: 14,
    fontWeight: '800',
    textTransform: 'uppercase'
  },
  totalsCard: {
    gap: 10
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  totalLabel: {
    color: palette.navy,
    fontSize: 18,
    fontWeight: '800'
  },
  totalValue: {
    color: palette.navy,
    fontSize: 18,
    fontWeight: '800'
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 24,
    backgroundColor: 'rgba(255,255,255,0.97)',
    gap: 10
  },
  footerTotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  footerTotalLabel: {
    color: palette.navy,
    fontSize: 18,
    fontWeight: '900'
  },
  footerTotalValue: {
    color: palette.navy,
    fontSize: 18,
    fontWeight: '900'
  },
  checkoutButton: {
    backgroundColor: palette.navy,
    borderRadius: 999,
    paddingVertical: 18,
    alignItems: 'center'
  },
  checkoutButtonDisabled: {
    opacity: 0.55
  },
  checkoutButtonLabel: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.8
  }
});
