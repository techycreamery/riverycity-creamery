import React, { useEffect, useState } from 'react';
import { Image, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getStores, SITE_URL } from '../lib/api';
import { wordmark } from '../lib/images';
import { colors, fonts, radius } from '../lib/theme';

// Store hours and contact, plus links to the website's pages.
export default function InfoScreen() {
  const [stores, setStores] = useState([]);
  useEffect(() => {
    getStores()
      .then((payload) => setStores(payload.stores || []))
      .catch(() => {});
  }, []);

  const open = (url) => Linking.openURL(url).catch(() => {});

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.body}>
        <Image source={wordmark} style={styles.wordmark} resizeMode="contain" accessibilityLabel="Steel Barrel Creamery" />
        {stores.map((store) => (
          <View key={store.id} style={styles.card}>
            <Text style={styles.name}>{store.name}</Text>
            <Text style={styles.today}>{store.today}</Text>
            {(store.hours || []).map((line, index) => (
              <Text key={index} style={styles.line}>
                {line.days}: {line.hours}
              </Text>
            ))}
            <View style={styles.links}>
              {store.phone ? <Link label={`Call ${store.phone}`} onPress={() => open(`tel:${store.phone.replace(/[^\d+]/g, '')}`)} /> : null}
              {store.email ? <Link label="Email us" onPress={() => open(`mailto:${store.email}`)} /> : null}
              {store.mapsUrl ? <Link label="Directions" onPress={() => open(store.mapsUrl)} /> : null}
            </View>
          </View>
        ))}
        <View style={styles.card}>
          <Link label="steelbarrelcreamery.com" onPress={() => open(SITE_URL)} />
          <Link label="Terms of Service" onPress={() => open(`${SITE_URL}/terms`)} />
          <Link label="Privacy Policy" onPress={() => open(`${SITE_URL}/privacy`)} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Link({ label, onPress }) {
  return (
    <Pressable accessibilityRole="link" onPress={onPress} hitSlop={6} style={{ paddingVertical: 6 }}>
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  body: { padding: 16 },
  wordmark: { width: 260, height: 45, alignSelf: 'center', marginVertical: 18 },
  card: { backgroundColor: colors.white, borderRadius: radius.card, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: 'rgba(12, 41, 64, 0.08)' },
  name: { fontFamily: fonts.serif, fontSize: 22, color: colors.navy },
  today: { fontFamily: fonts.sansBold, fontSize: 14, color: colors.steel, marginTop: 4, marginBottom: 6 },
  line: { fontFamily: fonts.sans, fontSize: 14, color: colors.ink },
  links: { marginTop: 8 },
  link: { fontFamily: fonts.sansBold, fontSize: 15, color: colors.steel, textDecorationLine: 'underline' }
});
