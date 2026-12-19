import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useMenu } from '../context/MenuContext';
import { useCart } from '../context/CartContext';
import { productImages } from '../lib/images';
import { colors, fonts } from '../lib/theme';
import { currency } from '../lib/format';
import { Choice, Field } from '../components/ui';
import BuilderLayout, { BuilderSection, ChoiceGrid } from '../components/BuilderLayout';

// Build an ice cream cake: shape, size, layers, extra middles, sauces, writing.
// Sends the same cakeBuild the website does; the server prices it.
export default function CakeBuilderScreen({ navigation, route }) {
  const { menu } = useMenu();
  const cart = useCart();
  const cake = menu.cake;
  const editing = route.params?.cartId ? cart.items.find((item) => item.cartId === route.params.cartId) : null;
  const saved = editing?.cakeBuild;

  const [shape, setShape] = useState(saved?.shape || cake.shapes[0]);
  const [size, setSize] = useState(editing?.size || cake.sizes[0].name);
  const [topLayer, setTopLayer] = useState(saved?.topLayer || cake.layers[0]);
  const [middle, setMiddle] = useState(saved?.middle || cake.middles[0]);
  const [extraMiddles, setExtraMiddles] = useState(saved?.additionalMiddleLayers || []);
  const [bottomLayer, setBottomLayer] = useState(saved?.bottomLayer || cake.layers[1] || cake.layers[0]);
  const [sauces, setSauces] = useState(saved?.sauces || []);
  const [message, setMessage] = useState(saved?.message || '');

  const chosenSize = cake.sizes.find((entry) => entry.name === size) || cake.sizes[0];
  const total = chosenSize.price + extraMiddles.length * cake.extraMiddleLayerPrice;
  // Only one middle layer can be a cake layer (as on the website).
  const cakeLayerMiddles = [middle, ...extraMiddles].filter((layer) => cake.layers.includes(layer)).length;

  const middleChoices = (current, onPick) => (
    <ChoiceGrid>
      {cake.middles.map((option) => (
        <Choice key={option} label={option} selected={current === option} onPress={() => onPick(option)} style={styles.half} />
      ))}
      {cake.layers.map((option) => (
        <Choice
          key={`cake-${option}`}
          label={`${option} Cake Layer`}
          selected={current === option}
          disabled={current !== option && cakeLayerMiddles >= 1 && !cake.layers.includes(current)}
          onPress={() => onPick(option)}
          style={styles.half}
        />
      ))}
    </ChoiceGrid>
  );

  const add = () => {
    const line = {
      id: 'ice-cream-cake',
      name: 'Ice Cream Cake',
      description: 'Custom ice cream cake',
      cartId: editing?.cartId || `ice-cream-cake:${Date.now()}`,
      price: total,
      size,
      cakeBuild: { shape, topLayer, middle, additionalMiddleLayers: extraMiddles, bottomLayer, sauces, message: message.trim() }
    };
    if (editing) cart.replace(editing.cartId, line);
    else cart.add(line);
    navigation.goBack();
  };

  return (
    <BuilderLayout
      title={editing ? 'Edit your cake' : 'Build your cake'}
      image={productImages['ice-cream-cake']}
      onClose={() => navigation.goBack()}
      total={total}
      addLabel={editing ? 'Save cake' : 'Add to cart'}
      onAdd={add}
    >
      <BuilderSection title="Shape">
        <ChoiceGrid>
          {cake.shapes.map((option) => (
            <Choice key={option} label={option} selected={shape === option} onPress={() => setShape(option)} style={styles.half} />
          ))}
        </ChoiceGrid>
      </BuilderSection>
      <BuilderSection title="Size">
        <ChoiceGrid>
          {cake.sizes.map((option) => (
            <Choice key={option.name} label={option.name} detail={`${option.servings} · ${currency(option.price)}`} selected={size === option.name} onPress={() => setSize(option.name)} style={styles.half} />
          ))}
        </ChoiceGrid>
      </BuilderSection>
      <BuilderSection title="Top ice cream">
        <ChoiceGrid>
          {cake.layers.map((option) => (
            <Choice key={option} label={option} selected={topLayer === option} onPress={() => setTopLayer(option)} style={styles.half} />
          ))}
        </ChoiceGrid>
      </BuilderSection>
      <BuilderSection title="Middle layer" hint="A crunchy middle, or one cake layer.">
        {middleChoices(middle, setMiddle)}
      </BuilderSection>
      <BuilderSection title="Extra middle layers" hint={`${currency(cake.extraMiddleLayerPrice)} each, up to ${cake.maxExtraMiddleLayers}.`}>
        {extraMiddles.map((layer, index) => (
          <View key={index} style={styles.extra}>
            <View style={styles.extraHead}>
              <Text style={styles.extraTitle}>Extra layer {index + 1}</Text>
              <Pressable accessibilityRole="button" onPress={() => setExtraMiddles((list) => list.filter((_, i) => i !== index))} hitSlop={8}>
                <Text style={styles.remove}>Remove</Text>
              </Pressable>
            </View>
            {middleChoices(layer, (option) => setExtraMiddles((list) => list.map((entry, i) => (i === index ? option : entry))))}
          </View>
        ))}
        {extraMiddles.length < cake.maxExtraMiddleLayers ? (
          <Choice label={`+ Add a middle layer (${currency(cake.extraMiddleLayerPrice)})`} onPress={() => setExtraMiddles((list) => [...list, cake.middles[0]])} />
        ) : null}
      </BuilderSection>
      <BuilderSection title="Bottom ice cream">
        <ChoiceGrid>
          {cake.layers.map((option) => (
            <Choice key={option} label={option} selected={bottomLayer === option} onPress={() => setBottomLayer(option)} style={styles.half} />
          ))}
        </ChoiceGrid>
      </BuilderSection>
      <BuilderSection title="Sauces" hint="Pick any you'd like on the cake.">
        <ChoiceGrid>
          {cake.sauces.map((option) => {
            const on = sauces.includes(option);
            return <Choice key={option} label={option} selected={on} onPress={() => setSauces((list) => (on ? list.filter((s) => s !== option) : [...list, option]))} style={styles.half} />;
          })}
        </ChoiceGrid>
      </BuilderSection>
      <BuilderSection title="Writing on top" hint="Optional, like “Happy Birthday, Sam!”">
        <Field value={message} onChangeText={setMessage} placeholder="Message on the cake" maxLength={60} accessibilityLabel="Message on the cake" />
      </BuilderSection>
    </BuilderLayout>
  );
}

const styles = StyleSheet.create({
  half: { width: '48.5%', marginBottom: 0 },
  extra: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 10, marginBottom: 10 },
  extraHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  extraTitle: { fontFamily: fonts.sansBold, fontSize: 14, color: colors.navy },
  remove: { fontFamily: fonts.sansBold, fontSize: 13, color: colors.errorText }
});
