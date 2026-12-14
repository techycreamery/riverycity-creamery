import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCart } from '../context/CartContext';
import {
  cakeSizes,
  cakeShapeOptions,
  cakeLayerOptions,
  cakeMiddleOptions,
  sauces,
  extraLayerCost,
  maxAdditionalMiddleLayers,
  formatCurrency
} from '../lib/menuData';
import { palette } from '../lib/theme';

export default function CakeBuilderScreen({ navigation }) {
  const { addItem } = useCart();
  const [cakeShape, setCakeShape] = useState(cakeShapeOptions[0]);
  const [cakeSize, setCakeSize] = useState(cakeSizes[0]);
  const [cakeTopLayer, setCakeTopLayer] = useState(cakeLayerOptions[0]);
  const [cakeMiddle, setCakeMiddle] = useState(cakeMiddleOptions[0]);
  const [cakeBottomLayer, setCakeBottomLayer] = useState(cakeLayerOptions[1]);
  const [cakeSauces, setCakeSauces] = useState([]);
  const [cakeMessage, setCakeMessage] = useState('');
  const [additionalMiddleLayers, setAdditionalMiddleLayers] = useState([]);

  const selectedCakeLayerCount = useMemo(
    () => additionalMiddleLayers.filter((layer) => cakeLayerOptions.includes(layer)).length,
    [additionalMiddleLayers]
  );
  const total = useMemo(
    () => cakeSize.price + additionalMiddleLayers.length * extraLayerCost,
    [additionalMiddleLayers.length, cakeSize.price]
  );

  const toggleSauce = (value) => {
    setCakeSauces((current) => (current.includes(value) ? current.filter((item) => item !== value) : [...current, value]));
  };

  const addToCart = () => {
    addItem({
      cartId: `ice-cream-cake:${cakeShape}:${cakeSize.name}:${cakeTopLayer}:${cakeMiddle}:${additionalMiddleLayers.join('|')}:${cakeBottomLayer}:${cakeSauces.join('|')}:${cakeMessage}`,
      id: 'ice-cream-cake',
      name: 'Ice Cream Cake',
      size: cakeSize.name,
      flavor: `${cakeTopLayer} / ${cakeBottomLayer}`,
      quantity: 1,
      price: total,
      cakeBuild: {
        shape: cakeShape,
        topLayer: cakeTopLayer,
        middle: cakeMiddle,
        additionalMiddleLayers,
        bottomLayer: cakeBottomLayer,
        sauces: cakeSauces,
        message: cakeMessage
      }
    });
    navigation.navigate('Main', { screen: 'Cart' });
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.hero} />
        <Text style={styles.title}>Ice Cream Cake</Text>
        <Text style={styles.subtitle}>Choose your shape, layers, sauces, and writing for pickup.</Text>

        <Text style={styles.sectionTitle}>Shape</Text>
        <View style={styles.optionWrap}>
          {cakeShapeOptions.map((option) => (
            <Pressable key={option} onPress={() => setCakeShape(option)} style={[styles.option, cakeShape === option && styles.optionActive]}>
              <Text style={[styles.optionLabel, cakeShape === option && styles.optionLabelActive]}>{option}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionTitle}>Size</Text>
        <View style={styles.optionWrap}>
          {cakeSizes.map((size) => (
            <Pressable key={size.name} onPress={() => setCakeSize(size)} style={[styles.option, cakeSize.name === size.name && styles.optionActive]}>
              <Text style={[styles.optionLabel, cakeSize.name === size.name && styles.optionLabelActive]}>{size.name}</Text>
              <Text style={[styles.optionSub, cakeSize.name === size.name && styles.optionLabelActive]}>{size.servings}</Text>
              <Text style={[styles.optionSub, cakeSize.name === size.name && styles.optionLabelActive]}>{formatCurrency(size.price)}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionTitle}>Top Layer</Text>
        <View style={styles.optionWrap}>
          {cakeLayerOptions.map((option) => (
            <Pressable key={`top-${option}`} onPress={() => setCakeTopLayer(option)} style={[styles.chip, cakeTopLayer === option && styles.optionActive]}>
              <Text style={[styles.chipLabel, cakeTopLayer === option && styles.optionLabelActive]}>{option}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionTitle}>Middle</Text>
        <View style={styles.optionWrap}>
          {cakeMiddleOptions.map((option) => (
            <Pressable key={`middle-${option}`} onPress={() => setCakeMiddle(option)} style={[styles.chip, cakeMiddle === option && styles.optionActive]}>
              <Text style={[styles.chipLabel, cakeMiddle === option && styles.optionLabelActive]}>{option}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionTitle}>Additional Middle Layers</Text>
        <Text style={styles.helper}>+$7 each, 5 middle layers total max including the first. Only one added layer can be a cake layer.</Text>
        <Pressable
          style={[styles.addSmallButton, additionalMiddleLayers.length >= maxAdditionalMiddleLayers && styles.disabled]}
          onPress={() => setAdditionalMiddleLayers((current) => [...current, cakeMiddleOptions[0]])}
          disabled={additionalMiddleLayers.length >= maxAdditionalMiddleLayers}
        >
          <Text style={styles.addSmallLabel}>Add Layer</Text>
        </Pressable>
        {additionalMiddleLayers.map((layer, index) => (
          <View key={`${layer}-${index}`} style={styles.fieldGroup}>
            <View style={styles.optionWrap}>
              {[...cakeMiddleOptions, ...cakeLayerOptions.map((option) => `${option} Cake Layer`)].map((option) => {
                const normalized = option.endsWith(' Cake Layer') ? option.replace(' Cake Layer', '') : option;
                const isCakeLayer = cakeLayerOptions.includes(normalized);
                const disabled = isCakeLayer && normalized !== layer && selectedCakeLayerCount >= 1;
                return (
                  <Pressable
                    key={`${index}-${option}`}
                    onPress={() =>
                      !disabled &&
                      setAdditionalMiddleLayers((current) =>
                        current.map((entry, entryIndex) => (entryIndex === index ? normalized : entry))
                      )
                    }
                    style={[styles.chip, layer === normalized && styles.optionActive, disabled && styles.disabledChip]}
                  >
                    <Text style={[styles.chipLabel, layer === normalized && styles.optionLabelActive]}>{option}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.remove} onPress={() => setAdditionalMiddleLayers((current) => current.filter((_, layerIndex) => layerIndex !== index))}>
              Remove
            </Text>
          </View>
        ))}

        <Text style={styles.sectionTitle}>Sauces</Text>
        <View style={styles.optionWrap}>
          {sauces.map((option) => (
            <Pressable key={option} onPress={() => toggleSauce(option)} style={[styles.chip, cakeSauces.includes(option) && styles.optionActive]}>
              <Text style={[styles.chipLabel, cakeSauces.includes(option) && styles.optionLabelActive]}>{option}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionTitle}>Bottom Layer</Text>
        <View style={styles.optionWrap}>
          {cakeLayerOptions.map((option) => (
            <Pressable key={`bottom-${option}`} onPress={() => setCakeBottomLayer(option)} style={[styles.chip, cakeBottomLayer === option && styles.optionActive]}>
              <Text style={[styles.chipLabel, cakeBottomLayer === option && styles.optionLabelActive]}>{option}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionTitle}>Writing On Top</Text>
        <TextInput
          value={cakeMessage}
          onChangeText={setCakeMessage}
          placeholder="Happy Birthday Emma"
          placeholderTextColor={palette.muted}
          style={styles.input}
        />
      </ScrollView>

      <View style={styles.footer}>
        <Pressable style={styles.addButton} onPress={addToCart}>
          <Text style={styles.addButtonLabel}>Add to Bag · {formatCurrency(total)}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: palette.page },
  content: { padding: 20, paddingBottom: 120, gap: 16 },
  hero: { height: 220, borderRadius: 28, backgroundColor: palette.mist },
  title: { color: palette.navy, fontSize: 34, lineHeight: 36, fontWeight: '900' },
  subtitle: { color: palette.muted, lineHeight: 21 },
  sectionTitle: { color: palette.river, fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 1.4 },
  helper: { color: palette.muted, lineHeight: 20 },
  optionWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  option: { borderWidth: 1, borderColor: palette.border, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: palette.page, minWidth: 100 },
  chip: { borderWidth: 1, borderColor: palette.border, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: palette.page },
  optionActive: { backgroundColor: palette.river, borderColor: palette.river },
  optionLabel: { color: palette.navy, fontWeight: '700' },
  optionSub: { color: palette.muted, fontSize: 12, marginTop: 4 },
  optionLabelActive: { color: '#ffffff' },
  chipLabel: { color: palette.navy, fontWeight: '600' },
  fieldGroup: { gap: 10 },
  addSmallButton: { backgroundColor: palette.mist, borderRadius: 999, paddingVertical: 12, alignItems: 'center' },
  addSmallLabel: { color: palette.river, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8 },
  disabled: { opacity: 0.5 },
  disabledChip: { opacity: 0.45 },
  remove: { color: '#9c3845', fontSize: 13, fontWeight: '700' },
  input: { borderWidth: 1, borderColor: palette.border, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 14, color: palette.text, minHeight: 54 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 24, backgroundColor: 'rgba(255,255,255,0.96)' },
  addButton: { backgroundColor: palette.navy, borderRadius: 999, paddingVertical: 18, alignItems: 'center' },
  addButtonLabel: { color: '#fff', fontSize: 15, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8 }
});
