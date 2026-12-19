import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { rateOrderProduct } from '../lib/api';
import { colors, fonts, radius } from '../lib/theme';
import { Message } from './ui';

// A completed order: 1 to 5 stars for each flavor or product in it. Tapping the
// same star again clears it. Ratings help sort the menu.
export default function RateOrder({ order }) {
  const auth = useAuth();
  const [stars, setStars] = useState(() => Object.fromEntries((order.ratings || []).map((product) => [product.key, product.stars])));
  const [error, setError] = useState('');
  useEffect(() => {
    setStars(Object.fromEntries((order.ratings || []).map((product) => [product.key, product.stars])));
  }, [order]);

  if (!order.canRate || !order.ratings?.length) return null;

  const rate = async (product, value) => {
    const before = stars[product.key] || 0;
    const next = before === value ? 0 : value;
    setStars((current) => ({ ...current, [product.key]: next }));
    setError('');
    try {
      await rateOrderProduct(auth.token, order.id, product.key, next);
      auth.refresh();
    } catch (rateError) {
      setStars((current) => ({ ...current, [product.key]: before }));
      setError(rateError.message);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>How was it?</Text>
      <Text style={styles.help}>Tap the stars for each one.</Text>
      {order.ratings.map((product) => (
        <View key={product.key} style={styles.row}>
          <Text style={styles.label} numberOfLines={2}>
            {product.label}
          </Text>
          <View style={styles.stars} accessibilityRole="radiogroup" accessibilityLabel={`Rate ${product.label}`}>
            {[1, 2, 3, 4, 5].map((value) => (
              <Pressable
                key={value}
                onPress={() => rate(product, value)}
                hitSlop={4}
                accessibilityRole="radio"
                accessibilityState={{ checked: stars[product.key] === value }}
                accessibilityLabel={`${value} star${value === 1 ? '' : 's'}`}
              >
                <Text style={[styles.star, value <= (stars[product.key] || 0) && styles.starOn]}>★</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
      {error ? <Message type="error">{error}</Message> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.blush, borderRadius: radius.card, padding: 16, marginBottom: 12 },
  title: { fontFamily: fonts.serifSemi, fontSize: 20, color: colors.navy },
  help: { color: colors.muted, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6, gap: 10 },
  label: { flex: 1, color: colors.ink, fontSize: 16, fontWeight: '600' },
  stars: { flexDirection: 'row', gap: 4 },
  star: { fontSize: 28, color: 'rgba(12, 41, 64, 0.18)' },
  starOn: { color: colors.butter }
});
