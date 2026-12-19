import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useMenu } from '../context/MenuContext';
import { useCart } from '../context/CartContext';
import { productImages } from '../lib/images';
import { colors, fonts } from '../lib/theme';
import { currency, plural } from '../lib/format';
import { Choice, Field } from '../components/ui';
import BuilderLayout, { BuilderSection, ChoiceGrid } from '../components/BuilderLayout';

// Ice Cream Party in a Box: a size, one flavor per gallon, sauces and toppings
// (some included, extras cost more) and a note. Same cart line as the website.
export default function PartyBoxBuilderScreen({ navigation, route }) {
  const { menu } = useMenu();
  const cart = useCart();
  const box = menu.partyBox;
  const flavorNames = useMemo(() => menu.flavors.filter((flavor) => !flavor.outOfStock).map((flavor) => flavor.name), [menu.flavors]);
  const editing = route.params?.cartId ? cart.items.find((item) => item.cartId === route.params.cartId) : null;
  const saved = editing?.customizations?.partyBox;

  const [sizeName, setSizeName] = useState(saved?.size || box.sizes[0].name);
  const size = box.sizes.find((entry) => entry.name === sizeName) || box.sizes[0];
  const [flavors, setFlavors] = useState(saved?.flavors || []);
  const [openGallon, setOpenGallon] = useState(null);
  const [sauces, setSauces] = useState(saved?.sauces || []);
  const [toppings, setToppings] = useState(saved?.toppings || []);
  const [note, setNote] = useState(saved?.note || '');

  // One flavor per gallon, filled in from the first flavors when not picked yet.
  const gallonFlavors = Array.from({ length: size.gallons }, (_, index) => flavors[index] || flavorNames[index] || flavorNames[0]);
  const extraSauces = Math.max(0, sauces.length - size.includedSauces);
  const extraToppings = Math.max(0, toppings.length - size.includedToppings);
  const total = size.price + extraSauces * box.extraSaucePrice + extraToppings * box.extraToppingPrice;
  const saucesNeeded = Math.max(0, size.includedSauces - sauces.length);
  const toppingsNeeded = Math.max(0, size.includedToppings - toppings.length);
  const missing = [saucesNeeded ? plural(saucesNeeded, 'more sauce') : '', toppingsNeeded ? plural(toppingsNeeded, 'more topping') : ''].filter(Boolean).join(' and ');

  const toggle = (list, setList, value) => setList(list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value]);

  const add = () => {
    const line = {
      id: 'party-box',
      name: 'Ice Cream Party in a Box',
      cartId: editing?.cartId || `party-box:${Date.now()}`,
      price: total,
      size: `${size.name} Party Box`,
      flavor: gallonFlavors.join(', '),
      customizations: { partyBox: { size: size.name, gallons: size.gallons, flavors: gallonFlavors, sauces, toppings, note: note.trim() } }
    };
    if (editing) cart.replace(editing.cartId, line);
    else cart.add(line);
    navigation.goBack();
  };

  return (
    <BuilderLayout
      title={editing ? 'Edit your party box' : 'Party in a Box'}
      image={productImages['party-box']}
      onClose={() => navigation.goBack()}
      total={total}
      addLabel={editing ? 'Save box' : 'Add to cart'}
      onAdd={add}
      addDisabled={Boolean(missing)}
      note={missing ? `Pick ${missing}.` : ''}
    >
      <BuilderSection title="Size">
        <ChoiceGrid>
          {box.sizes.map((option) => (
            <Choice
              key={option.name}
              label={`${option.name} · ${currency(option.price)}`}
              detail={`${plural(option.gallons, 'gallon')} · ${option.includedSauces} sauce${option.includedSauces === 1 ? '' : 's'}, ${option.includedToppings} toppings`}
              selected={option.name === size.name}
              onPress={() => setSizeName(option.name)}
              style={styles.half}
            />
          ))}
        </ChoiceGrid>
      </BuilderSection>
      <BuilderSection title="Flavors" hint="One flavor for each gallon.">
        {gallonFlavors.map((flavor, index) => (
          <View key={index}>
            <Choice
              label={`Gallon ${index + 1}: ${flavor}`}
              detail={openGallon === index ? 'Pick a flavor below' : 'Tap to change'}
              selected={openGallon === index}
              onPress={() => setOpenGallon(openGallon === index ? null : index)}
            />
            {openGallon === index ? (
              <ChoiceGrid>
                {flavorNames.map((name) => (
                  <Choice
                    key={name}
                    label={name}
                    selected={name === flavor}
                    onPress={() => {
                      const next = [...gallonFlavors];
                      next[index] = name;
                      setFlavors(next);
                      setOpenGallon(null);
                    }}
                    style={styles.half}
                  />
                ))}
              </ChoiceGrid>
            ) : null}
          </View>
        ))}
      </BuilderSection>
      <BuilderSection title="Sauces" hint={`${size.includedSauces} included · extras ${currency(box.extraSaucePrice)} each`}>
        <Text style={styles.count}>{sauces.length} picked{saucesNeeded ? ` · pick ${saucesNeeded} more` : ''}</Text>
        <ChoiceGrid>
          {box.sauces.map((option) => (
            <Choice key={option} label={option} selected={sauces.includes(option)} onPress={() => toggle(sauces, setSauces, option)} style={styles.half} />
          ))}
        </ChoiceGrid>
      </BuilderSection>
      <BuilderSection title="Toppings" hint={`${size.includedToppings} included · extras ${currency(box.extraToppingPrice)} each`}>
        <Text style={styles.count}>{toppings.length} picked{toppingsNeeded ? ` · pick ${toppingsNeeded} more` : ''}</Text>
        <ChoiceGrid>
          {box.toppings.map((option) => (
            <Choice key={option} label={option} selected={toppings.includes(option)} onPress={() => toggle(toppings, setToppings, option)} style={styles.half} />
          ))}
        </ChoiceGrid>
      </BuilderSection>
      <BuilderSection title="Anything else?" hint="Optional note for the party.">
        <Field value={note} onChangeText={setNote} placeholder="Allergies, party theme, anything we should know" multiline maxLength={300} accessibilityLabel="Note for the party box" />
      </BuilderSection>
    </BuilderLayout>
  );
}

const styles = StyleSheet.create({
  half: { width: '48.5%', marginBottom: 0 },
  count: { fontFamily: fonts.sansBold, fontSize: 13, color: colors.steel, marginBottom: 4 }
});
