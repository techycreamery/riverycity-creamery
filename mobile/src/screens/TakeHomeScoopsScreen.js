import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCart } from '../context/CartContext';
import { scoopSizes, vessels, flavors, sauces, toppings, formatCurrency } from '../lib/menuData';
import { palette } from '../lib/theme';

const heroImage = require('../assets/cc_order.jpg');

export default function TakeHomeScoopsScreen({ navigation }) {
  const { addItem } = useCart();
  const [selectedSize, setSelectedSize] = useState(scoopSizes[0]);
  const [vessel, setVessel] = useState(vessels[0]);
  const [selectedFlavors, setSelectedFlavors] = useState(flavors.slice(0, scoopSizes[0].count));
  const [selectedSauces, setSelectedSauces] = useState([]);
  const [selectedToppings, setSelectedToppings] = useState([]);
  const [note, setNote] = useState('');

  const total = useMemo(
    () => selectedSize.price + selectedSauces.length * 1 + selectedToppings.length * 0.75,
    [selectedSauces.length, selectedSize.price, selectedToppings.length]
  );

  const updateSize = (size) => {
    setSelectedSize(size);
    setSelectedFlavors((current) =>
      Array.from({ length: size.count }, (_, index) => current[index] || flavors[index] || flavors[0])
    );
  };

  const toggleValue = (list, setList, value) => {
    setList((current) => (current.includes(value) ? current.filter((item) => item !== value) : [...current, value]));
  };

  const addToCart = () => {
    addItem({
      cartId: `take-home-scoops:${selectedSize.name}:${vessel}:${selectedFlavors.join('|')}:${selectedSauces.join('|')}:${selectedToppings.join('|')}:${note}`,
      id: 'take-home-scoops',
      name: 'Take Home Scoops',
      size: selectedSize.name,
      flavor: selectedFlavors.join(', '),
      quantity: 1,
      price: total,
      customizations: {
        takeHomeScoops: {
          scoopSize: selectedSize.name,
          scoopCount: selectedSize.count,
          vessel,
          flavors: selectedFlavors,
          sauces: selectedSauces,
          toppings: selectedToppings,
          note
        }
      }
    });
    navigation.navigate('Main', { screen: 'Cart' });
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.hero} />
        <Text style={styles.title}>Take Home Scoops</Text>
        <Text style={styles.subtitle}>Build 1, 2, or 3 scoops with cup or cone, sauces, and toppings.</Text>

        <Text style={styles.sectionTitle}>Size</Text>
        <View style={styles.optionWrap}>
          {scoopSizes.map((size) => (
            <Pressable key={size.name} onPress={() => updateSize(size)} style={[styles.option, selectedSize.name === size.name && styles.optionActive]}>
              <Text style={[styles.optionLabel, selectedSize.name === size.name && styles.optionLabelActive]}>{size.name}</Text>
              <Text style={[styles.optionSub, selectedSize.name === size.name && styles.optionLabelActive]}>{formatCurrency(size.price)}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionTitle}>Cup or Cone</Text>
        <View style={styles.optionWrap}>
          {vessels.map((option) => (
            <Pressable key={option} onPress={() => setVessel(option)} style={[styles.option, vessel === option && styles.optionActive]}>
              <Text style={[styles.optionLabel, vessel === option && styles.optionLabelActive]}>{option}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionTitle}>Flavors</Text>
        {selectedFlavors.map((flavor, index) => (
          <View key={`${index}-${flavor}`} style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Scoop {index + 1}</Text>
            <View style={styles.optionWrap}>
              {flavors.map((option) => (
                <Pressable
                  key={`${index}-${option}`}
                  onPress={() => setSelectedFlavors((current) => current.map((entry, entryIndex) => (entryIndex === index ? option : entry)))}
                  style={[styles.chip, flavor === option && styles.optionActive]}
                >
                  <Text style={[styles.chipLabel, flavor === option && styles.optionLabelActive]}>{option}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ))}

        <Text style={styles.sectionTitle}>Sauces</Text>
        <View style={styles.optionWrap}>
          {sauces.map((option) => (
            <Pressable key={option} onPress={() => toggleValue(selectedSauces, setSelectedSauces, option)} style={[styles.chip, selectedSauces.includes(option) && styles.optionActive]}>
              <Text style={[styles.chipLabel, selectedSauces.includes(option) && styles.optionLabelActive]}>{option} (+$1.00)</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionTitle}>Toppings</Text>
        <View style={styles.optionWrap}>
          {toppings.map((option) => (
            <Pressable key={option} onPress={() => toggleValue(selectedToppings, setSelectedToppings, option)} style={[styles.chip, selectedToppings.includes(option) && styles.optionActive]}>
              <Text style={[styles.chipLabel, selectedToppings.includes(option) && styles.optionLabelActive]}>{option} (+$0.75)</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionTitle}>Notes</Text>
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder="Pickup note or allergy request"
          placeholderTextColor={palette.muted}
          style={styles.input}
          multiline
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
  optionWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  option: { borderWidth: 1, borderColor: palette.border, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: palette.page, minWidth: 96 },
  chip: { borderWidth: 1, borderColor: palette.border, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: palette.page },
  optionActive: { backgroundColor: palette.river, borderColor: palette.river },
  optionLabel: { color: palette.navy, fontWeight: '700' },
  optionSub: { color: palette.muted, fontSize: 12, marginTop: 4 },
  optionLabelActive: { color: '#ffffff' },
  fieldGroup: { gap: 10 },
  fieldLabel: { color: palette.text, fontWeight: '700' },
  chipLabel: { color: palette.navy, fontWeight: '600' },
  input: { borderWidth: 1, borderColor: palette.border, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 14, color: palette.text, minHeight: 108, textAlignVertical: 'top' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 24, backgroundColor: 'rgba(255,255,255,0.96)' },
  addButton: { backgroundColor: palette.navy, borderRadius: 999, paddingVertical: 18, alignItems: 'center' },
  addButtonLabel: { color: '#fff', fontSize: 15, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8 }
});
