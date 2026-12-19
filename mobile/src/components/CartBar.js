import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useCart } from '../context/CartContext';
import { colors, fonts, radius, shadow } from '../lib/theme';
import { currency, plural } from '../lib/format';

// "2 items · $15.90  VIEW CART": floats over the menu once the cart has something.
export default function CartBar() {
  const navigation = useNavigation();
  const { count, subtotal } = useCart();
  if (!count) return null;
  return (
    <View style={styles.wrap} pointerEvents="box-none">
      <Pressable accessibilityRole="button" accessibilityLabel={`View cart, ${plural(count, 'item')}, ${currency(subtotal)}`} onPress={() => navigation.navigate('CartTab')} style={({ pressed }) => [styles.bar, pressed && { opacity: 0.9 }]}>
        <Text style={styles.summary}>
          {plural(count, 'item')} · <Text style={styles.total}>{currency(subtotal)}</Text>
        </Text>
        <View style={styles.view}>
          <Text style={styles.viewText}>View cart</Text>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, bottom: 12, alignItems: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.navy, borderRadius: radius.pill, paddingLeft: 20, paddingRight: 6, height: 54, ...shadow, shadowOpacity: 0.25 },
  summary: { fontFamily: fonts.sans, fontSize: 15, color: colors.cream },
  total: { fontFamily: fonts.sansBold },
  view: { backgroundColor: colors.cream, borderRadius: radius.pill, paddingHorizontal: 16, paddingVertical: 10 },
  viewText: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.4, textTransform: 'uppercase', color: colors.navy }
});
