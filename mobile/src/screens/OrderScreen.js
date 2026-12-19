import React, { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMenu } from '../context/MenuContext';
import { coneLine, pintLine, sandwichLine, useCart } from '../context/CartContext';
import { flavorImage, isDrawing, productImages, wordmark } from '../lib/images';
import { colors, fonts, radius, shadow } from '../lib/theme';
import { Button, Message, Pill, Tag } from '../components/ui';
import SizeSheet from '../components/SizeSheet';
import CartBar from '../components/CartBar';

const ALL = 'All';

function cardImage(item) {
  return item.type === 'flavor' ? flavorImage(item.name) : productImages[item.id] || null;
}

export default function OrderScreen({ navigation }) {
  const { menu, status, error, refresh, byKey } = useMenu();
  const cart = useCart();
  const [filter, setFilter] = useState(ALL);
  const [search, setSearch] = useState('');
  const [sheet, setSheet] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const filters = menu?.quickFilters?.filters || [];
  const current = filters.some((entry) => entry.name === filter) ? filter : ALL;

  const items = useMemo(() => {
    if (!menu) return [];
    const keys = current === ALL ? menu.quickFilters.all : filters.find((entry) => entry.name === current)?.products || [];
    const list = keys.map((key) => byKey.get(key)).filter(Boolean);
    const text = search.trim().toLowerCase();
    if (!text) return list;
    return list.filter((item) =>
      `${item.title} ${item.badge || ''} ${item.description || ''} ${item.vegan ? 'vegan' : ''} ${item.glutenFree ? 'gluten free gluten-free' : ''}`.toLowerCase().includes(text)
    );
  }, [menu, current, filters, byKey, search]);

  const open = (item) => {
    if (item.type === 'flavor') {
      setSheet({
        key: item.key,
        item,
        image: cardImage(item),
        prompt: 'Choose a size',
        // A flavor with its own sizes (back office Products) sells in those.
        options: (item.sizes?.length ? item.sizes : menu.sizes).map((size) => ({ label: size.name, price: size.price, size }))
      });
    } else if (item.id === 'ice-cream-sandwiches') {
      setSheet({
        key: item.key,
        item,
        image: cardImage(item),
        prompt: `Choose a flavor · ${menu.sandwiches.size}`,
        options: menu.sandwiches.flavors.map((flavor) => ({ label: flavor, price: menu.sandwiches.price, flavor }))
      });
    } else if (item.id === 'homemade-waffle-cones') {
      setSheet({
        key: item.key,
        item,
        image: cardImage(item),
        prompt: 'Choose a pack of 6',
        options: menu.cones.packs.map((pack) => ({ label: pack.flavor, detail: pack.size, price: pack.price, pack }))
      });
    } else if (item.id === 'ice-cream-cake') {
      navigation.navigate('CakeBuilder');
    } else if (item.id === 'party-box') {
      navigation.navigate('PartyBoxBuilder');
    }
  };

  const pick = (option, extras) => {
    const { item } = sheet;
    if (item.type === 'flavor') cart.add(pintLine(item, option.size, extras));
    else if (item.id === 'ice-cream-sandwiches') cart.add(sandwichLine(item, option.flavor, menu.sandwiches));
    else if (item.id === 'homemade-waffle-cones') cart.add(coneLine(item, option.pack));
    setSheet(null);
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  if (!menu) {
    return (
      <SafeAreaView style={[styles.screen, styles.center]}>
        {status === 'error' ? (
          <View style={{ padding: 24, width: '100%' }}>
            <Message type="error">{error || 'The menu could not be loaded.'}</Message>
            <Button title="Try again" onPress={refresh} />
          </View>
        ) : (
          <ActivityIndicator color={colors.navy} size="large" />
        )}
      </SafeAreaView>
    );
  }

  const header = (
    <View>
      <View style={styles.brandRow}>
        <Image source={wordmark} style={styles.wordmark} resizeMode="contain" accessibilityLabel="Steel Barrel Creamery" />
      </View>
      <Text style={styles.heading}>Build your order</Text>
      <Text style={styles.lede}>Pints, cakes and party boxes for pickup or local delivery in Missoula.</Text>
      <View style={styles.panelTop}>
        <TextInput
          style={styles.search}
          placeholder="Search products or flavors"
          placeholderTextColor={colors.muted}
          value={search}
          onChangeText={setSearch}
          clearButtonMode="while-editing"
          returnKeyType="search"
          accessibilityLabel="Search products or flavors"
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.pills} contentContainerStyle={{ paddingRight: 8 }}>
          {[ALL, ...filters.map((entry) => entry.name)].map((name) => (
            <Pill key={name} label={name} active={current === name} onPress={() => setFilter(name)} />
          ))}
        </ScrollView>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <FlatList
        data={items}
        keyExtractor={(item) => item.key}
        numColumns={2}
        columnWrapperStyle={styles.row}
        ListHeaderComponent={header}
        ListFooterComponent={<View style={styles.panelBottom} />}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.navy} />}
        ListEmptyComponent={<Text style={styles.empty}>Nothing matches “{search}”.</Text>}
        renderItem={({ item }) => <ProductCard item={item} onAdd={() => open(item)} />}
        keyboardShouldPersistTaps="handled"
      />
      <CartBar />
      <SizeSheet sheet={sheet} onClose={() => setSheet(null)} onPick={pick} />
    </SafeAreaView>
  );
}

function ProductCard({ item, onAdd }) {
  const image = cardImage(item);
  const soldOut = Boolean(item.outOfStock);
  const builder = item.id === 'ice-cream-cake' || item.id === 'party-box';
  // Photos and drawings fill the tile; scoop cutouts sit in it.
  const fills = item.type === 'product' || isDrawing(item.name);
  return (
    <View style={styles.card}>
      <Pressable
        onPress={soldOut ? undefined : onAdd}
        accessibilityRole="button"
        accessibilityLabel={soldOut ? `${item.title}, out of stock` : `${builder ? 'Build' : 'Add'} ${item.title}`}
        style={({ pressed }) => [styles.tile, pressed && !soldOut && { opacity: 0.9 }]}
      >
        {image ? <Image source={image} style={[styles.tileImage, fills && styles.tileImageProduct, soldOut && { opacity: 0.45 }]} resizeMode={fills ? 'cover' : 'contain'} /> : null}
        <View style={[styles.addPill, soldOut && styles.soldOutPill]}>
          <Text style={[styles.addText, soldOut && { color: colors.navy }]}>{soldOut ? 'Out of stock' : builder ? 'Build' : '+ Add'}</Text>
        </View>
      </Pressable>
      <Text style={styles.cardTitle} numberOfLines={2}>
        {item.title}
      </Text>
      {item.badge ? <Text style={styles.cardBadge}>{item.badge}</Text> : null}
      <View style={styles.tags}>
        {item.vegan ? <Tag>Vegan available</Tag> : null}
        {item.glutenFree ? <Tag>Gluten-free available</Tag> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  center: { alignItems: 'center', justifyContent: 'center' },
  list: { paddingHorizontal: 16, paddingBottom: 96 },
  brandRow: { alignItems: 'center', paddingTop: 6, paddingBottom: 14 },
  wordmark: { width: 220, height: 38 },
  heading: { fontFamily: fonts.serif, fontSize: 34, lineHeight: 38, color: colors.navy },
  lede: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 21, color: colors.ink, marginTop: 6, marginBottom: 16 },
  panelTop: { backgroundColor: colors.white, borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 14, paddingBottom: 6, marginHorizontal: -4, ...shadow },
  search: { height: 46, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 16, fontFamily: fonts.sans, fontSize: 15, color: colors.ink, backgroundColor: colors.white },
  pills: { marginTop: 12, marginBottom: 8 },
  row: { gap: 12, backgroundColor: colors.white, marginHorizontal: -4, paddingHorizontal: 12 },
  card: { flex: 1, paddingTop: 10, paddingBottom: 14, maxWidth: '50%' },
  tile: { aspectRatio: 0.92, borderRadius: radius.tile, backgroundColor: colors.tile, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  tileImage: { width: '84%', height: '74%', marginBottom: 26 },
  tileImageProduct: { width: '100%', height: '100%', marginBottom: 0 },
  addPill: { position: 'absolute', bottom: 10, alignSelf: 'center', backgroundColor: colors.navy, borderRadius: radius.pill, paddingVertical: 8, paddingHorizontal: 16 },
  soldOutPill: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  addText: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.3, color: colors.cream },
  cardTitle: { fontFamily: fonts.sansBold, fontSize: 15, color: colors.navy, marginTop: 8 },
  cardBadge: { fontFamily: fonts.sansBold, fontSize: 12, color: colors.steel, marginTop: 2 },
  tags: { flexDirection: 'row', flexWrap: 'wrap' },
  panelBottom: { height: 18, backgroundColor: colors.white, borderBottomLeftRadius: 26, borderBottomRightRadius: 26, marginHorizontal: -4, ...shadow, shadowOffset: { width: 0, height: 8 } },
  empty: { fontFamily: fonts.sans, fontSize: 15, color: colors.muted, textAlign: 'center', padding: 24, backgroundColor: colors.white, marginHorizontal: -4 }
});
