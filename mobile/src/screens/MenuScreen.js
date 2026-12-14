import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import ScreenShell from '../components/ScreenShell';
import { useCart } from '../context/CartContext';
import { menuEntries } from '../lib/menuData';
import { palette } from '../lib/theme';

const menuHeroImage = require('../assets/scoops/sweet_cream_vanilla_scoop.png');

function getDestination(entry) {
  switch (entry.type) {
    case 'sandwiches':
      return { name: 'IceCreamSandwiches' };
    case 'drinks':
      return { name: 'Drinks' };
    case 'floats':
      return { name: 'Floats' };
    case 'prepackaged-menu':
      return { name: 'PrepackagedCatalog' };
    case 'scoops':
      return { name: 'TakeHomeScoops' };
    case 'cake':
      return { name: 'CakeBuilder' };
    default:
      return { name: 'ProductDetail', params: { productId: entry.id } };
  }
}

export default function MenuScreen({ navigation }) {
  const { itemCount } = useCart();

  return (
    <ScreenShell>
      <View style={styles.headerRow}>
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>Group</Text>
          <Text style={styles.title}>Menu</Text>
          <Text style={styles.subtitle}>All website products, rebuilt for mobile ordering.</Text>
        </View>
        <Pressable onPress={() => navigation.navigate('Cart')} style={styles.badge}>
          <Text style={styles.badgeText}>{itemCount} in cart</Text>
        </Pressable>
      </View>

      <Image source={menuHeroImage} style={styles.heroImage} resizeMode="contain" />

      <View style={styles.catalogSection}>
        <View style={styles.catalogGrid}>
          {menuEntries.map((entry) => (
            <Pressable
              key={entry.id}
              onPress={() => {
                const destination = getDestination(entry);
                navigation.navigate(destination.name, destination.params);
              }}
              style={styles.productRow}
            >
              <Image source={entry.image} style={styles.productImage} resizeMode="contain" />
              <View style={styles.productContent}>
                <Text style={styles.productName}>{entry.name}</Text>
                <Text style={styles.productDescription}>{entry.description}</Text>
                <Text style={styles.productPrice}>{entry.priceLabel}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      </View>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
    paddingTop: 22
  },
  headerCopy: {
    flex: 1,
    gap: 6
  },
  eyebrow: {
    color: palette.river,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase'
  },
  title: {
    color: palette.navy,
    fontSize: 42,
    lineHeight: 42,
    fontWeight: '900'
  },
  subtitle: {
    color: palette.muted,
    lineHeight: 20,
    maxWidth: 250
  },
  heroImage: {
    width: '100%',
    height: 210,
    borderRadius: 30
  },
  badge: {
    backgroundColor: palette.mist,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999
  },
  badgeText: {
    color: palette.navy,
    fontWeight: '700'
  },
  catalogSection: {
    gap: 16
  },
  catalogGrid: {
    gap: 14
  },
  productRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 8
  },
  productImage: {
    width: 112,
    height: 92,
    borderRadius: 22
  },
  productContent: {
    flex: 1,
    gap: 4
  },
  productName: {
    color: palette.navy,
    fontSize: 25,
    lineHeight: 27,
    fontWeight: '900'
  },
  productDescription: {
    color: palette.muted,
    lineHeight: 19
  },
  productPrice: {
    color: palette.river,
    fontWeight: '800'
  }
});
