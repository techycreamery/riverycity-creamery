import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import ScreenShell from '../components/ScreenShell';
import { flavors, getFlavorImage } from '../lib/menuData';
import { palette } from '../lib/theme';

export default function PrepackagedCatalogScreen({ navigation }) {
  return (
    <ScreenShell includeTopInset={false}>
      <View style={styles.header}>
        <Text style={styles.title}>Prepackaged</Text>
        <Text style={styles.subtitle}>Choose a flavor to start your pint, quart, or half gallon order.</Text>
      </View>

      <View style={styles.grid}>
        {flavors.map((flavor) => (
          <Pressable
            key={flavor}
            style={styles.row}
            onPress={() => navigation.navigate('PrepackagedFlavor', { flavor })}
          >
            <Image source={getFlavorImage(flavor)} style={styles.image} resizeMode="contain" />
            <View style={styles.copy}>
              <Text style={styles.name}>{flavor}</Text>
              <Text style={styles.description}>Pint, quart, or half gallon</Text>
            </View>
          </Pressable>
        ))}
      </View>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: 8,
    paddingTop: 12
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
  grid: {
    gap: 14
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16
  },
  image: {
    width: 100,
    height: 82,
    borderRadius: 20
  },
  copy: {
    flex: 1,
    gap: 4
  },
  name: {
    color: palette.navy,
    fontSize: 22,
    lineHeight: 24,
    fontWeight: '900'
  },
  description: {
    color: palette.muted
  }
});
