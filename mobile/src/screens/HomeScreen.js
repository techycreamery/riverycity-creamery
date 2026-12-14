import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import ScreenShell from '../components/ScreenShell';
import { palette } from '../lib/theme';

const textLogo = require('../assets/text-logo.png');
const heroImage = require('../assets/scoops/chocolate_scoop.png');
const bubblegumImage = require('../assets/scoops/bubblegum_scoop.png');
const honeycombImage = require('../assets/scoops/honeycomb_scoop.png');
const vanillaImage = require('../assets/scoops/sweet_cream_vanilla_scoop.png');

const promoCards = [
  {
    id: 'new-flavor',
    badge: 'New Flavor',
    title: 'Honeycomb Scoop',
    subtitle: 'Golden crunch, soft honey finish.',
    image: honeycombImage
  },
  {
    id: 'classic',
    badge: 'Crowd Favorite',
    title: 'Sweet Cream Vanilla',
    subtitle: 'Simple, rich, and freezer-ready.',
    image: vanillaImage
  },
  {
    id: 'playful',
    badge: 'Kids Favorite',
    title: 'Bubblegum',
    subtitle: 'Bright color, candy-shop energy.',
    image: bubblegumImage
  }
];

export default function HomeScreen({ navigation }) {
  return (
    <ScreenShell>
      <View style={styles.topBar}>
        <View>
          <Text style={styles.locationLabel}>Pickup</Text>
          <Text style={styles.locationValue}>Missoula, MT</Text>
        </View>
        <Image source={textLogo} style={styles.logo} resizeMode="contain" />
      </View>

      <View style={styles.heroBlock}>
        <Text style={styles.eyebrow}>Limited Batch</Text>
        <Text style={styles.title}>Order your ice cream here!</Text>
        <Text style={styles.subtitle}>House-made scoops, cakes, and freezer-ready favorites.</Text>
        <Image source={heroImage} style={styles.heroImage} resizeMode="contain" />
        <View style={styles.heroActions}>
          <Pressable style={styles.primaryAction} onPress={() => navigation.navigate('Order')}>
            <Text style={styles.primaryActionLabel}>Start Order</Text>
          </Pressable>
          <Pressable style={styles.secondaryAction} onPress={() => navigation.navigate('Cart')}>
            <Text style={styles.secondaryActionLabel}>View Cart</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Featured now</Text>
        <Text style={styles.sectionLink} onPress={() => navigation.navigate('Order')}>
          See Menu
        </Text>
      </View>

      <View style={styles.promoStack}>
        {promoCards.map((card) => (
          <Pressable key={card.id} style={styles.promoCard} onPress={() => navigation.navigate('Order')}>
            <Image source={card.image} style={styles.promoImage} resizeMode="contain" />
            <View style={styles.promoCopy}>
              <Text style={styles.promoBadge}>{card.badge}</Text>
              <Text style={styles.promoTitle}>{card.title}</Text>
              <Text style={styles.promoSubtitle}>{card.subtitle}</Text>
            </View>
          </Pressable>
        ))}
      </View>

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Quick picks</Text>
      </View>

      <View style={styles.quickGrid}>
        <Pressable style={styles.quickCard} onPress={() => navigation.navigate('Order')}>
          <Text style={styles.quickTitle}>Take Home Scoops</Text>
          <Text style={styles.quickCopy}>Cup or cone, sauces and toppings.</Text>
        </Pressable>
        <Pressable style={styles.quickCard} onPress={() => navigation.navigate('Order')}>
          <Text style={styles.quickTitle}>Ice Cream Cakes</Text>
          <Text style={styles.quickCopy}>Shapes, layers, sauces, and writing.</Text>
        </Pressable>
      </View>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  topBar: {
    paddingTop: 18,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 16
  },
  locationLabel: {
    color: palette.river,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 1.4
  },
  locationValue: {
    marginTop: 4,
    color: palette.navy,
    fontSize: 15,
    fontWeight: '700'
  },
  logo: {
    width: 132,
    height: 32
  },
  heroBlock: {
    gap: 12
  },
  eyebrow: {
    color: palette.river,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 3,
    textTransform: 'uppercase'
  },
  title: {
    color: palette.navy,
    fontSize: 42,
    lineHeight: 44,
    fontWeight: '900'
  },
  subtitle: {
    color: palette.muted,
    fontSize: 16,
    lineHeight: 23,
    maxWidth: 280
  },
  heroImage: {
    width: '100%',
    height: 255,
    borderRadius: 30
  },
  heroActions: {
    flexDirection: 'row',
    gap: 12
  },
  primaryAction: {
    flex: 1,
    backgroundColor: palette.river,
    borderRadius: 999,
    paddingVertical: 15,
    alignItems: 'center'
  },
  primaryActionLabel: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.8
  },
  secondaryAction: {
    flex: 1,
    borderWidth: 1,
    borderColor: palette.river,
    borderRadius: 999,
    paddingVertical: 15,
    alignItems: 'center',
    backgroundColor: palette.card
  },
  secondaryActionLabel: {
    color: palette.river,
    fontSize: 15,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.8
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  sectionTitle: {
    color: palette.navy,
    fontSize: 26,
    fontWeight: '900'
  },
  sectionLink: {
    color: palette.river,
    fontSize: 13,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 1
  },
  promoStack: {
    gap: 14
  },
  promoCard: {
    backgroundColor: palette.card,
    borderRadius: 28,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: palette.border
  },
  promoImage: {
    width: '100%',
    height: 180
  },
  promoCopy: {
    padding: 18,
    gap: 6
  },
  promoBadge: {
    color: palette.river,
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 1.6
  },
  promoTitle: {
    color: palette.navy,
    fontSize: 24,
    lineHeight: 26,
    fontWeight: '900'
  },
  promoSubtitle: {
    color: palette.muted,
    lineHeight: 21
  },
  quickGrid: {
    gap: 12
  },
  quickCard: {
    backgroundColor: palette.mist,
    borderRadius: 24,
    padding: 18,
    gap: 6
  },
  quickTitle: {
    color: palette.navy,
    fontSize: 20,
    fontWeight: '800'
  },
  quickCopy: {
    color: palette.muted,
    lineHeight: 21
  }
});
