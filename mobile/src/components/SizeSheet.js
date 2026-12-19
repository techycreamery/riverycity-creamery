import React, { useEffect, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts, radius } from '../lib/theme';
import { currency } from '../lib/format';
import { Checkbox, CloseButton } from './ui';

// The bottom sheet "+ Add" opens: sizes for a flavor, flavors for sandwiches,
// packs for waffle cones. Each row adds straight to the cart.
export default function SizeSheet({ sheet, onClose, onPick }) {
  const insets = useSafeAreaInsets();
  const [vegan, setVegan] = useState(false);
  const [glutenFree, setGlutenFree] = useState(false);

  useEffect(() => {
    setVegan(false);
    setGlutenFree(false);
  }, [sheet?.key]);

  if (!sheet) return null;
  const { item, image, options } = sheet;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.grabber} />
        <View style={styles.head}>
          {image ? (
            <View style={styles.thumb}>
              <Image source={image} style={styles.thumbImage} resizeMode="contain" />
            </View>
          ) : null}
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{item.title}</Text>
            {item.badge ? <Text style={styles.badge}>{item.badge}</Text> : null}
          </View>
          <CloseButton onPress={onClose} />
        </View>
        {item.vegan || item.glutenFree ? (
          <View style={styles.toggles}>
            {item.vegan ? <Checkbox checked={vegan} onChange={setVegan} title="Make it vegan" /> : null}
            {item.glutenFree ? <Checkbox checked={glutenFree} onChange={setGlutenFree} title="Make it gluten-free" /> : null}
          </View>
        ) : null}
        <Text style={styles.prompt}>{sheet.prompt}</Text>
        <ScrollView style={{ maxHeight: 360 }}>
          {options.map((option) => (
            <Pressable
              key={option.label}
              accessibilityRole="button"
              accessibilityLabel={`Add ${option.label}, ${currency(option.price)}`}
              onPress={() => onPick(option, { vegan, glutenFree })}
              style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.frost }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.optionName}>{option.label}</Text>
                {option.detail ? <Text style={styles.optionDetail}>{option.detail}</Text> : null}
              </View>
              <Text style={styles.optionPrice}>{currency(option.price)}</Text>
              <View style={styles.optionAdd}>
                <Text style={styles.optionAddText}>+ Add</Text>
              </View>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(7, 26, 38, 0.45)' },
  sheet: { backgroundColor: colors.cream, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 18, paddingTop: 8 },
  grabber: { alignSelf: 'center', width: 42, height: 5, borderRadius: 3, backgroundColor: 'rgba(7, 58, 80, 0.2)', marginBottom: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 6 },
  thumb: { width: 64, height: 64, borderRadius: radius.tile, backgroundColor: colors.tile, alignItems: 'center', justifyContent: 'center' },
  thumbImage: { width: 56, height: 56 },
  title: { fontFamily: fonts.serif, fontSize: 22, color: colors.navy },
  badge: { fontFamily: fonts.sansBold, fontSize: 13, color: colors.steel, marginTop: 2 },
  toggles: { borderTopWidth: 1, borderTopColor: colors.line, marginTop: 8 },
  prompt: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.6, textTransform: 'uppercase', color: colors.steel, marginTop: 10, marginBottom: 8 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.white, borderRadius: radius.tile, borderWidth: 1, borderColor: colors.line, paddingVertical: 12, paddingHorizontal: 14, marginBottom: 8 },
  optionName: { fontFamily: fonts.sansBold, fontSize: 16, color: colors.navy },
  optionDetail: { fontFamily: fonts.sans, fontSize: 12, color: colors.muted, marginTop: 2 },
  optionPrice: { fontFamily: fonts.sansBold, fontSize: 15, color: colors.navy },
  optionAdd: { backgroundColor: colors.navy, borderRadius: radius.pill, paddingVertical: 7, paddingHorizontal: 12 },
  optionAddText: { fontFamily: fonts.mono, fontSize: 12, color: colors.cream, letterSpacing: 1 }
});
