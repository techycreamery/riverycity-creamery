import React, { useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCart } from '../context/CartContext';
import { formatCurrency, getFlavorImage, prepackagedSizes } from '../lib/menuData';
import { palette } from '../lib/theme';

export default function PrepackagedFlavorScreen({ navigation, route }) {
  const { addItem } = useCart();
  const flavor = route.params?.flavor || 'Flavor';
  const [selectedSize, setSelectedSize] = useState(prepackagedSizes[0]);
  const flavorImage = useMemo(() => getFlavorImage(flavor), [flavor]);

  const addToCart = () => {
    addItem({
      cartId: `take-home:${flavor}:${selectedSize.name}`,
      id: 'take-home',
      name: flavor,
      size: selectedSize.name,
      flavor,
      quantity: 1,
      price: selectedSize.price,
      customizations: {
        prepackaged: {
          size: selectedSize.name,
          flavor
        }
      }
    });
    navigation.navigate('Main', { screen: 'Cart' });
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Text style={styles.title}>{flavor}</Text>
          <Text style={styles.subtitle}>Pick a freezer-ready size for this flavor.</Text>
        </View>

        <Image source={flavorImage} style={styles.image} resizeMode="contain" />

        <View style={styles.optionHeader}>
          <Text style={styles.optionTitle}>Options</Text>
        </View>

        {prepackagedSizes.map((size) => {
          const active = selectedSize.name === size.name;
          return (
            <Pressable
              key={size.name}
              onPress={() => setSelectedSize(size)}
              style={[styles.sizeRow, active && styles.sizeRowActive]}
            >
              <View>
                <Text style={[styles.sizeName, active && styles.sizeNameActive]}>{size.name}</Text>
                <Text style={[styles.sizePrice, active && styles.sizePriceActive]}>{formatCurrency(size.price)}</Text>
              </View>
              <View style={[styles.checkCircle, active && styles.checkCircleActive]}>
                {active ? <Text style={styles.checkMark}>✓</Text> : null}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={styles.footer}>
        <Pressable style={styles.addButton} onPress={addToCart}>
          <Text style={styles.addButtonLabel}>Add {selectedSize.name} to Bag</Text>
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
    paddingTop: 12,
    paddingBottom: 120,
    gap: 18
  },
  header: {
    gap: 6
  },
  title: {
    color: palette.navy,
    fontSize: 34,
    lineHeight: 36,
    fontWeight: '900'
  },
  subtitle: {
    color: palette.muted,
    lineHeight: 21
  },
  image: {
    width: '100%',
    height: 280,
    borderRadius: 28
  },
  optionHeader: {
    paddingTop: 4
  },
  optionTitle: {
    color: palette.river,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 1.4
  },
  sizeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
    paddingVertical: 18
  },
  sizeRowActive: {
    backgroundColor: palette.mist,
    marginHorizontal: -12,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderBottomWidth: 0
  },
  sizeName: {
    color: palette.navy,
    fontSize: 22,
    fontWeight: '900'
  },
  sizeNameActive: {
    color: palette.river
  },
  sizePrice: {
    color: palette.muted,
    marginTop: 4
  },
  sizePriceActive: {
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
