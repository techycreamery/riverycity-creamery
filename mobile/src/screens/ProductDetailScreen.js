import React, { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCart } from '../context/CartContext';
import { formatCurrency, getProductById } from '../lib/menuData';
import { palette } from '../lib/theme';

export default function ProductDetailScreen({ navigation, route }) {
  const { addItem } = useCart();
  const product = getProductById(route.params?.productId);
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState('');

  if (!product) {
    return null;
  }

  const addToCart = () => {
    addItem({
      cartId: `${product.id}:${quantity}:${note}`,
      id: product.id,
      name: product.name,
      size: quantity > 1 ? `${quantity} items` : 'Single order',
      flavor: '',
      quantity,
      price: product.price,
      customizations: {
        note,
        configurableProduct: product.type === 'custom-note'
      }
    });
    navigation.navigate('Main', { screen: 'Cart' });
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Image source={product.image} style={styles.image} resizeMode="contain" />
        <Text style={styles.title}>{product.name}</Text>
        <Text style={styles.subtitle}>{product.description}</Text>

        <Text style={styles.sectionTitle}>Quantity</Text>
        <View style={styles.quantityRow}>
          <Pressable onPress={() => setQuantity((current) => Math.max(1, current - 1))} style={styles.qtyButton}>
            <Text style={styles.qtyButtonLabel}>−</Text>
          </Pressable>
          <Text style={styles.qtyValue}>{quantity}</Text>
          <Pressable onPress={() => setQuantity((current) => current + 1)} style={styles.qtyButton}>
            <Text style={styles.qtyButtonLabel}>+</Text>
          </Pressable>
        </View>

        <Text style={styles.sectionTitle}>Notes</Text>
        <TextInput
          style={styles.input}
          placeholder={product.type === 'custom-note' ? 'Flavor, toppings, and party notes' : 'Pickup note'}
          placeholderTextColor={palette.muted}
          value={note}
          onChangeText={setNote}
          multiline
        />
      </ScrollView>

      <View style={styles.footer}>
        <Pressable style={styles.addButton} onPress={addToCart}>
          <Text style={styles.addButtonLabel}>Add to Bag · {formatCurrency(product.price * quantity)}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: palette.page },
  content: { padding: 20, paddingBottom: 120, gap: 18 },
  image: { width: '100%', height: 280, borderRadius: 28 },
  title: { color: palette.navy, fontSize: 34, lineHeight: 36, fontWeight: '900' },
  subtitle: { color: palette.muted, lineHeight: 21 },
  sectionTitle: {
    color: palette.river,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 1.4
  },
  quantityRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  qtyButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: palette.river,
    alignItems: 'center',
    justifyContent: 'center'
  },
  qtyButtonLabel: { color: '#fff', fontSize: 24, fontWeight: '900' },
  qtyValue: { color: palette.navy, fontSize: 20, fontWeight: '900', minWidth: 24, textAlign: 'center' },
  input: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 14,
    color: palette.text,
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
    backgroundColor: 'rgba(255,255,255,0.96)'
  },
  addButton: {
    backgroundColor: palette.navy,
    borderRadius: 999,
    paddingVertical: 18,
    alignItems: 'center'
  },
  addButtonLabel: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.8
  }
});
