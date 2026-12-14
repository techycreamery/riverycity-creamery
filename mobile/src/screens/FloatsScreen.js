import React, { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCart } from '../context/CartContext';
import { floatOptions, formatCurrency } from '../lib/menuData';
import { palette } from '../lib/theme';

const heroImage = require('../assets/scoops/chocolate_scoop.png');
const floatPrice = 6.5;

export default function FloatsScreen({ navigation }) {
  const { addItem } = useCart();
  const [selectedFloat, setSelectedFloat] = useState(floatOptions[0]);

  const addToCart = () => {
    addItem({
      cartId: `floats:${selectedFloat}`,
      id: 'floats',
      name: 'Floats',
      size: 'Single float',
      flavor: selectedFloat,
      quantity: 1,
      price: floatPrice,
      customizations: {
        floats: {
          option: selectedFloat
        }
      }
    });
    navigation.navigate('Main', { screen: 'Cart' });
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Image source={heroImage} style={styles.image} resizeMode="contain" />
        <Text style={styles.title}>Floats</Text>
        <Text style={styles.subtitle}>Choose a classic soda float made with vanilla ice cream.</Text>

        <Text style={styles.sectionTitle}>Float Options</Text>
        <View style={styles.optionList}>
          {floatOptions.map((option) => {
            const active = selectedFloat === option;
            return (
              <Pressable
                key={option}
                onPress={() => setSelectedFloat(option)}
                style={[styles.optionRow, active && styles.optionRowActive]}
              >
                <View>
                  <Text style={[styles.optionName, active && styles.optionNameActive]}>{option}</Text>
                  <Text style={[styles.optionMeta, active && styles.optionMetaActive]}>Single float</Text>
                </View>
                <View style={[styles.checkCircle, active && styles.checkCircleActive]}>
                  {active ? <Text style={styles.checkMark}>✓</Text> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <Pressable style={styles.addButton} onPress={addToCart}>
          <Text style={styles.addButtonLabel}>Add to Bag · {formatCurrency(floatPrice)}</Text>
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
  optionList: {
    gap: 10
  },
  optionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 16,
    backgroundColor: '#ffffff'
  },
  optionRowActive: {
    backgroundColor: palette.mist,
    borderColor: palette.river
  },
  optionName: {
    color: palette.navy,
    fontSize: 20,
    fontWeight: '900'
  },
  optionNameActive: {
    color: palette.river
  },
  optionMeta: {
    marginTop: 4,
    color: palette.muted
  },
  optionMetaActive: {
    color: palette.river
  },
  checkCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: palette.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff'
  },
  checkCircleActive: {
    backgroundColor: palette.river,
    borderColor: palette.river
  },
  checkMark: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '900'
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
