import React, { useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { getDevice, pairDevice, submitKioskOrder } from './src/lib/api';

const DEVICE_KEY = 'steelBarrelKioskDeviceKey';

// First run: staff type the pairing code from the back office (Settings > Devices).
function PairScreen({ onPair, busy, error }) {
  const [code, setCode] = useState('');
  const ready = code.replace(/[^A-Z0-9]/g, '').length >= 8;
  return (
    <View style={styles.startScreen}>
      <Text style={styles.startEyebrow}>Staff setup</Text>
      <Text style={styles.startTitle}>Pair this kiosk</Text>
      <Text style={styles.startCopy}>In the back office go to Settings, then Devices, then Pair a device, and choose Order kiosk. Type the code here once; orders from this kiosk then go to that store.</Text>
      <TextInput
        style={[styles.input, styles.pairInput]}
        placeholder="ABCD-1234"
        value={code}
        autoCapitalize="characters"
        autoCorrect={false}
        onChangeText={(text) => setCode(text.toUpperCase())}
      />
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      <Pressable onPress={() => ready && onPair(code)} style={[styles.startButton, (!ready || busy) && styles.pairDisabled]} disabled={!ready || busy}>
        <Text style={styles.startButtonLabel}>{busy ? 'Pairing...' : 'Pair Kiosk'}</Text>
      </Pressable>
    </View>
  );
}
import {
  cakeLayers,
  cakeMiddles,
  cakeShapes,
  cakeSizes,
  drinkOptions,
  flavors,
  floatOptions,
  formatCurrency,
  menuCategories,
  prepackagedSizes,
  sauces,
  sandwichOptions,
  scoopSizes,
  toppings,
  vessels
} from './src/lib/menuData';

const palette = {
  page: '#eef5fb',
  card: '#ffffff',
  border: '#d5e1ee',
  navy: '#15314b',
  river: '#2367b7',
  riverDark: '#184b84',
  text: '#243447',
  muted: '#667789',
  accent: '#ecf4ff',
  success: '#0a8f61',
  shadow: 'rgba(21, 49, 75, 0.08)'
};

function makeDefaultBuilder(product) {
  switch (product.type) {
    case 'prepackaged':
      return {
        flavor: flavors[0],
        size: prepackagedSizes[0].name,
        quantity: 1
      };
    case 'scoops':
      return {
        scoopSize: scoopSizes[0].name,
        flavors: [flavors[0]],
        vessel: vessels[0],
        sauces: [],
        toppings: [],
        quantity: 1
      };
    case 'sandwiches':
      return {
        flavor: sandwichOptions[0],
        quantity: 1
      };
    case 'drinks':
      return {
        option: drinkOptions[0],
        quantity: 1
      };
    case 'floats':
      return {
        option: floatOptions[0],
        quantity: 1
      };
    case 'cake':
      return {
        shape: cakeShapes[0],
        size: cakeSizes[0].name,
        topLayer: cakeLayers[0],
        middle: cakeMiddles[0],
        bottomLayer: cakeLayers[1],
        sauces: [],
        message: '',
        quantity: 1
      };
    default:
      return {
        note: '',
        quantity: 1
      };
  }
}

function toggleValue(values, value) {
  return values.includes(value) ? values.filter((entry) => entry !== value) : [...values, value];
}

function makeCartItem(product, builder) {
  if (product.type === 'prepackaged') {
    const sizeConfig = prepackagedSizes.find((entry) => entry.name === builder.size) || prepackagedSizes[0];
    return {
      cartId: `${product.id}:${builder.flavor}:${builder.size}`,
      productId: product.id,
      name: 'Prepackaged',
      flavor: builder.flavor,
      size: builder.size,
      quantity: builder.quantity,
      price: sizeConfig.price
    };
  }

  if (product.type === 'scoops') {
    const scoopConfig = scoopSizes.find((entry) => entry.name === builder.scoopSize) || scoopSizes[0];
    return {
      cartId: `${product.id}:${builder.scoopSize}:${builder.vessel}:${builder.flavors.join('|')}:${builder.sauces.join('|')}:${builder.toppings.join('|')}`,
      productId: product.id,
      name: product.name,
      flavor: builder.flavors.join(', '),
      size: `${builder.scoopSize} · ${builder.vessel}`,
      quantity: builder.quantity,
      price: scoopConfig.price + builder.sauces.length * 1 + builder.toppings.length * 0.75,
      customizations: {
        takeHomeScoops: {
          scoopSize: builder.scoopSize,
          flavors: builder.flavors,
          vessel: builder.vessel,
          sauces: builder.sauces,
          toppings: builder.toppings
        }
      }
    };
  }

  if (product.type === 'sandwiches') {
    return {
      cartId: `${product.id}:${builder.flavor}`,
      productId: product.id,
      name: product.name,
      flavor: builder.flavor,
      size: 'Package of 6',
      quantity: builder.quantity,
      price: product.basePrice,
      customizations: {
        iceCreamSandwiches: {
          flavor: builder.flavor,
          count: 6
        }
      }
    };
  }

  if (product.type === 'drinks') {
    return {
      cartId: `${product.id}:${builder.option}`,
      productId: product.id,
      name: product.name,
      flavor: builder.option,
      size: 'Bottle',
      quantity: builder.quantity,
      price: product.basePrice,
      customizations: {
        drinks: {
          option: builder.option
        }
      }
    };
  }

  if (product.type === 'floats') {
    return {
      cartId: `${product.id}:${builder.option}`,
      productId: product.id,
      name: product.name,
      flavor: builder.option,
      size: 'Single float',
      quantity: builder.quantity,
      price: product.basePrice,
      customizations: {
        floats: {
          option: builder.option
        }
      }
    };
  }

  if (product.type === 'cake') {
    const sizeConfig = cakeSizes.find((entry) => entry.name === builder.size) || cakeSizes[0];
    return {
      cartId: `${product.id}:${builder.shape}:${builder.size}:${builder.topLayer}:${builder.middle}:${builder.bottomLayer}:${builder.sauces.join('|')}:${builder.message}`,
      productId: product.id,
      name: 'Ice Cream Cake',
      flavor: `${builder.topLayer} / ${builder.bottomLayer}`,
      size: `${builder.shape} · ${builder.size}`,
      quantity: builder.quantity,
      price: sizeConfig.price,
      cakeBuild: {
        shape: builder.shape,
        topLayer: builder.topLayer,
        middle: builder.middle,
        bottomLayer: builder.bottomLayer,
        sauces: builder.sauces,
        message: builder.message
      }
    };
  }

  return {
    cartId: `${product.id}:${builder.note || 'default'}`,
    productId: product.id,
    name: product.name,
    flavor: '',
    size: 'Single order',
    quantity: builder.quantity,
    price: product.basePrice,
    customizations: builder.note ? { note: builder.note } : undefined
  };
}

function cartItemSummary(item) {
  const parts = [item.size, item.flavor].filter(Boolean);
  if (item.customizations?.takeHomeScoops?.sauces?.length) {
    parts.push(`Sauces: ${item.customizations.takeHomeScoops.sauces.join(', ')}`);
  }
  if (item.customizations?.takeHomeScoops?.toppings?.length) {
    parts.push(`Toppings: ${item.customizations.takeHomeScoops.toppings.join(', ')}`);
  }
  if (item.cakeBuild?.message) {
    parts.push(`Writing: ${item.cakeBuild.message}`);
  }
  return parts.join('  |  ');
}

function OptionGroup({ title, children }) {
  return (
    <View style={styles.optionGroup}>
      <Text style={styles.optionGroupTitle}>{title}</Text>
      {children}
    </View>
  );
}

function ChoiceGrid({ options, activeValue, onSelect, detailForOption }) {
  return (
    <View style={styles.choiceGrid}>
      {options.map((option) => {
        const active = activeValue === option;
        return (
          <Pressable key={option} onPress={() => onSelect(option)} style={[styles.choiceChip, active && styles.choiceChipActive]}>
            <Text style={[styles.choiceChipLabel, active && styles.choiceChipLabelActive]}>{option}</Text>
            {detailForOption ? <Text style={[styles.choiceChipMeta, active && styles.choiceChipMetaActive]}>{detailForOption(option)}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

function ToggleGrid({ options, selectedValues, onToggle, detailForOption }) {
  return (
    <View style={styles.choiceGrid}>
      {options.map((option) => {
        const active = selectedValues.includes(option);
        return (
          <Pressable key={option} onPress={() => onToggle(option)} style={[styles.choiceChip, active && styles.choiceChipActive]}>
            <Text style={[styles.choiceChipLabel, active && styles.choiceChipLabelActive]}>{option}</Text>
            {detailForOption ? <Text style={[styles.choiceChipMeta, active && styles.choiceChipMetaActive]}>{detailForOption(option)}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

function ProductBuilderModal({ product, builder, setBuilder, onClose, onAdd }) {
  if (!product) {
    return null;
  }

  const selectedScoopSize = product.type === 'scoops'
    ? scoopSizes.find((entry) => entry.name === builder.scoopSize) || scoopSizes[0]
    : null;

  return (
    <Modal transparent animationType="fade" visible={Boolean(product)} onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <View style={styles.modalHeader}>
            <View style={styles.modalTitleBlock}>
              <Text style={styles.modalEyebrow}>Customize</Text>
              <Text style={styles.modalTitle}>{product.name}</Text>
              <Text style={styles.modalSubtitle}>{product.description}</Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeButton}>
              <Text style={styles.closeButtonLabel}>Close</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.modalBody}>
            {product.type === 'prepackaged' ? (
              <>
                <OptionGroup title="Flavor">
                  <ChoiceGrid options={flavors} activeValue={builder.flavor} onSelect={(value) => setBuilder((current) => ({ ...current, flavor: value }))} />
                </OptionGroup>
                <OptionGroup title="Size">
                  <ChoiceGrid
                    options={prepackagedSizes.map((entry) => entry.name)}
                    activeValue={builder.size}
                    onSelect={(value) => setBuilder((current) => ({ ...current, size: value }))}
                    detailForOption={(option) => formatCurrency(prepackagedSizes.find((entry) => entry.name === option)?.price)}
                  />
                </OptionGroup>
              </>
            ) : null}

            {product.type === 'scoops' ? (
              <>
                <OptionGroup title="Scoops">
                  <ChoiceGrid
                    options={scoopSizes.map((entry) => entry.name)}
                    activeValue={builder.scoopSize}
                    onSelect={(value) => {
                      const nextSize = scoopSizes.find((entry) => entry.name === value) || scoopSizes[0];
                      setBuilder((current) => ({
                        ...current,
                        scoopSize: value,
                        flavors: current.flavors.slice(0, nextSize.count)
                      }));
                    }}
                    detailForOption={(option) => formatCurrency(scoopSizes.find((entry) => entry.name === option)?.price)}
                  />
                </OptionGroup>
                <OptionGroup title={`Flavors (${builder.flavors.length}/${selectedScoopSize.count})`}>
                  <ToggleGrid
                    options={flavors}
                    selectedValues={builder.flavors}
                    onToggle={(value) => {
                      setBuilder((current) => {
                        const active = current.flavors.includes(value);
                        if (active) {
                          return { ...current, flavors: current.flavors.filter((entry) => entry !== value) };
                        }
                        if (current.flavors.length >= selectedScoopSize.count) {
                          return current;
                        }
                        return { ...current, flavors: [...current.flavors, value] };
                      });
                    }}
                  />
                </OptionGroup>
                <OptionGroup title="Serve In">
                  <ChoiceGrid options={vessels} activeValue={builder.vessel} onSelect={(value) => setBuilder((current) => ({ ...current, vessel: value }))} />
                </OptionGroup>
                <OptionGroup title="Sauces (+$1 each)">
                  <ToggleGrid options={sauces} selectedValues={builder.sauces} onToggle={(value) => setBuilder((current) => ({ ...current, sauces: toggleValue(current.sauces, value) }))} />
                </OptionGroup>
                <OptionGroup title="Toppings (+$0.75 each)">
                  <ToggleGrid options={toppings} selectedValues={builder.toppings} onToggle={(value) => setBuilder((current) => ({ ...current, toppings: toggleValue(current.toppings, value) }))} />
                </OptionGroup>
              </>
            ) : null}

            {product.type === 'sandwiches' ? (
              <OptionGroup title="Flavor Set">
                <ChoiceGrid options={sandwichOptions} activeValue={builder.flavor} onSelect={(value) => setBuilder((current) => ({ ...current, flavor: value }))} detailForOption={() => 'Pack of 6'} />
              </OptionGroup>
            ) : null}

            {product.type === 'drinks' ? (
              <OptionGroup title="Drink">
                <ChoiceGrid options={drinkOptions} activeValue={builder.option} onSelect={(value) => setBuilder((current) => ({ ...current, option: value }))} detailForOption={() => 'Bottle'} />
              </OptionGroup>
            ) : null}

            {product.type === 'floats' ? (
              <OptionGroup title="Float">
                <ChoiceGrid options={floatOptions} activeValue={builder.option} onSelect={(value) => setBuilder((current) => ({ ...current, option: value }))} detailForOption={() => 'Single float'} />
              </OptionGroup>
            ) : null}

            {product.type === 'cake' ? (
              <>
                <OptionGroup title="Shape">
                  <ChoiceGrid options={cakeShapes} activeValue={builder.shape} onSelect={(value) => setBuilder((current) => ({ ...current, shape: value }))} />
                </OptionGroup>
                <OptionGroup title="Cake Size">
                  <ChoiceGrid
                    options={cakeSizes.map((entry) => entry.name)}
                    activeValue={builder.size}
                    onSelect={(value) => setBuilder((current) => ({ ...current, size: value }))}
                    detailForOption={(option) => {
                      const match = cakeSizes.find((entry) => entry.name === option);
                      return `${match?.servings} · ${formatCurrency(match?.price)}`;
                    }}
                  />
                </OptionGroup>
                <OptionGroup title="Top Layer">
                  <ChoiceGrid options={cakeLayers} activeValue={builder.topLayer} onSelect={(value) => setBuilder((current) => ({ ...current, topLayer: value }))} />
                </OptionGroup>
                <OptionGroup title="Middle">
                  <ChoiceGrid options={cakeMiddles} activeValue={builder.middle} onSelect={(value) => setBuilder((current) => ({ ...current, middle: value }))} />
                </OptionGroup>
                <OptionGroup title="Bottom Layer">
                  <ChoiceGrid options={cakeLayers} activeValue={builder.bottomLayer} onSelect={(value) => setBuilder((current) => ({ ...current, bottomLayer: value }))} />
                </OptionGroup>
                <OptionGroup title="Sauces">
                  <ToggleGrid options={sauces} selectedValues={builder.sauces} onToggle={(value) => setBuilder((current) => ({ ...current, sauces: toggleValue(current.sauces, value) }))} />
                </OptionGroup>
                <OptionGroup title="Writing on Top">
                  <TextInput
                    value={builder.message}
                    onChangeText={(value) => setBuilder((current) => ({ ...current, message: value }))}
                    style={styles.input}
                    placeholder="Happy Birthday, Congrats, etc."
                    placeholderTextColor={palette.muted}
                  />
                </OptionGroup>
              </>
            ) : null}

            {product.type === 'simple' ? (
              <OptionGroup title="Notes">
                <TextInput
                  value={builder.note}
                  onChangeText={(value) => setBuilder((current) => ({ ...current, note: value }))}
                  style={[styles.input, styles.textArea]}
                  multiline
                  placeholder="Optional preparation note"
                  placeholderTextColor={palette.muted}
                />
              </OptionGroup>
            ) : null}

            <OptionGroup title="Quantity">
              <View style={styles.quantityRow}>
                <Pressable onPress={() => setBuilder((current) => ({ ...current, quantity: Math.max(1, current.quantity - 1) }))} style={styles.quantityButton}>
                  <Text style={styles.quantityButtonLabel}>−</Text>
                </Pressable>
                <Text style={styles.quantityValue}>{builder.quantity}</Text>
                <Pressable onPress={() => setBuilder((current) => ({ ...current, quantity: current.quantity + 1 }))} style={styles.quantityButton}>
                  <Text style={styles.quantityButtonLabel}>+</Text>
                </Pressable>
              </View>
            </OptionGroup>
          </ScrollView>

          <View style={styles.modalFooter}>
            <Pressable style={styles.primaryButton} onPress={onAdd}>
              <Text style={styles.primaryButtonLabel}>Add to Order</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function StartScreen({ onStart }) {
  return (
    <View style={styles.startScreen}>
      <Text style={styles.startEyebrow}>River City Creamery</Text>
      <Text style={styles.startTitle}>Order here</Text>
      <Text style={styles.startCopy}>Tap to build a quick in-store order on a tablet or kiosk screen.</Text>
      <Pressable onPress={onStart} style={styles.startButton}>
        <Text style={styles.startButtonLabel}>Start Order</Text>
      </Pressable>
    </View>
  );
}

export default function App() {
  const [screen, setScreen] = useState('start');
  const [deviceKey, setDeviceKey] = useState(null); // null: still reading; '': not paired
  const [device, setDevice] = useState(null);
  const [pairError, setPairError] = useState('');
  const [pairing, setPairing] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(DEVICE_KEY)
      .then((key) => setDeviceKey(key || ''))
      .catch(() => setDeviceKey(''));
  }, []);

  useEffect(() => {
    if (!deviceKey) return;
    getDevice(deviceKey)
      .then((response) => setDevice(response.device))
      .catch(async (error) => {
        if (error.unpaired) {
          await AsyncStorage.removeItem(DEVICE_KEY);
          setDeviceKey('');
          setPairError(error.message);
        }
      });
  }, [deviceKey]);

  const handlePair = async (code) => {
    setPairing(true);
    setPairError('');
    try {
      const paired = await pairDevice(code);
      if (paired.device?.kind !== 'kiosk') throw new Error('That code is for a kitchen tablet. Make one for an order kiosk.');
      await AsyncStorage.setItem(DEVICE_KEY, paired.deviceKey);
      setDevice(paired.device);
      setDeviceKey(paired.deviceKey);
    } catch (error) {
      setPairError(error.message);
    } finally {
      setPairing(false);
    }
  };
  const [selectedCategoryId, setSelectedCategoryId] = useState(menuCategories[0].id);
  const [activeProduct, setActiveProduct] = useState(null);
  const [builder, setBuilder] = useState(null);
  const [cart, setCart] = useState([]);
  const [checkout, setCheckout] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    notes: ''
  });
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedOrder, setSubmittedOrder] = useState(null);

  const subtotal = useMemo(() => cart.reduce((sum, item) => sum + item.price * item.quantity, 0), [cart]);
  const selectedCategory = useMemo(() => menuCategories.find((entry) => entry.id === selectedCategoryId) || menuCategories[0], [selectedCategoryId]);

  const openBuilder = (product) => {
    setActiveProduct(product);
    setBuilder(makeDefaultBuilder(product));
  };

  const addToCart = () => {
    const nextItem = makeCartItem(activeProduct, builder);
    setCart((current) => {
      const existing = current.find((entry) => entry.cartId === nextItem.cartId);
      if (existing) {
        return current.map((entry) => entry.cartId === nextItem.cartId ? { ...entry, quantity: entry.quantity + nextItem.quantity } : entry);
      }
      return [...current, nextItem];
    });
    setActiveProduct(null);
    setBuilder(null);
  };

  const updateQuantity = (cartId, quantity) => {
    setCart((current) => quantity <= 0 ? current.filter((item) => item.cartId !== cartId) : current.map((item) => item.cartId === cartId ? { ...item, quantity } : item));
  };

  const submitOrder = async () => {
    setSubmitting(true);
    setSubmitError('');

    try {
      const payload = {
        customer: {
          firstName: checkout.firstName,
          lastName: checkout.lastName,
          fullName: `${checkout.firstName} ${checkout.lastName}`.trim(),
          email: checkout.email,
          phone: checkout.phone
        },
        fulfillmentMethod: 'pickup',
        pickupTime: 'In-store kiosk',
        notes: checkout.notes,
        items: cart.map((item) => ({
          productId: item.productId,
          name: item.name,
          flavor: item.flavor,
          size: item.size,
          cakeBuild: item.cakeBuild,
          customizations: item.customizations,
          quantity: item.quantity,
          price: item.price
        })),
        total: subtotal
      };

      const response = await submitKioskOrder(payload, deviceKey);
      setSubmittedOrder(response);
      setCart([]);
      setCheckout({ firstName: '', lastName: '', email: '', phone: '', notes: '' });
      setScreen('success');
    } catch (error) {
      if (error.unpaired) {
        await AsyncStorage.removeItem(DEVICE_KEY);
        setDeviceKey('');
        setPairError(error.message);
      }
      setSubmitError(error.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (deviceKey === null) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']} />
      </SafeAreaProvider>
    );
  }

  if (!deviceKey) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
          <StatusBar style="dark" />
          <PairScreen onPair={handlePair} busy={pairing} error={pairError} />
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  if (screen === 'start') {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
          <StatusBar style="dark" />
          <StartScreen onStart={() => setScreen('order')} />
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  if (screen === 'success') {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
          <StatusBar style="dark" />
          <View style={styles.startScreen}>
            <Text style={styles.startEyebrow}>Order Submitted</Text>
            <Text style={styles.startTitle}>Thank you</Text>
            <Text style={styles.startCopy}>
              {submittedOrder?._id ? `Order ${submittedOrder._id} has been sent to the kitchen.` : 'Your order has been sent to the kitchen.'}
            </Text>
            <Pressable onPress={() => setScreen('start')} style={styles.startButton}>
              <Text style={styles.startButtonLabel}>Start New Order</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <StatusBar style="dark" />
        <View style={styles.appShell}>
          <View style={styles.leftRail}>
            <Text style={styles.brandEyebrow}>{device?.storeName || 'Steel Barrel Creamery'}</Text>
            <Text style={styles.appTitle}>In-store kiosk</Text>
            <ScrollView contentContainerStyle={styles.menuRail}>
              {menuCategories.map((entry) => {
                const active = entry.id === selectedCategoryId;
                return (
                  <Pressable key={entry.id} onPress={() => setSelectedCategoryId(entry.id)} style={[styles.categoryCard, active && styles.categoryCardActive]}>
                    <Text style={[styles.categoryName, active && styles.categoryNameActive]}>{entry.name}</Text>
                    <Text style={[styles.categoryDescription, active && styles.categoryDescriptionActive]}>{entry.description}</Text>
                    <Text style={[styles.categoryPrice, active && styles.categoryPriceActive]}>From {formatCurrency(entry.basePrice)}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          <View style={styles.centerPane}>
            <View style={styles.sectionHeader}>
              <View>
                <Text style={styles.sectionEyebrow}>Menu</Text>
                <Text style={styles.sectionTitle}>{selectedCategory.name}</Text>
                <Text style={styles.sectionCopy}>{selectedCategory.description}</Text>
              </View>
            </View>
            <ScrollView contentContainerStyle={styles.productGrid}>
              {(selectedCategory.type === 'prepackaged' ? flavors : [selectedCategory.name]).map((entry) => {
                const label = selectedCategory.type === 'prepackaged' ? entry : selectedCategory.name;
                const description = selectedCategory.type === 'prepackaged'
                  ? 'Choose a size and add it to your order.'
                  : selectedCategory.description;
                return (
                  <Pressable
                    key={label}
                    onPress={() => {
                      if (selectedCategory.type === 'prepackaged') {
                        setActiveProduct(selectedCategory);
                        setBuilder({
                          ...makeDefaultBuilder(selectedCategory),
                          flavor: label
                        });
                        return;
                      }
                      openBuilder(selectedCategory);
                    }}
                    style={styles.productCard}
                  >
                    <Text style={styles.productName}>{label}</Text>
                    <Text style={styles.productDescription}>{description}</Text>
                    <Text style={styles.productPrice}>
                      {selectedCategory.type === 'prepackaged' ? 'Tap to choose size' : `From ${formatCurrency(selectedCategory.basePrice)}`}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          <View style={styles.cartPane}>
            <View style={styles.cartHeader}>
              <Text style={styles.cartTitle}>Current order</Text>
              <Text style={styles.cartCount}>{cart.reduce((sum, item) => sum + item.quantity, 0)} items</Text>
            </View>
            <ScrollView contentContainerStyle={styles.cartList}>
              {cart.length ? cart.map((item) => (
                <View key={item.cartId} style={styles.cartCard}>
                  <View style={styles.cartCardHeader}>
                    <Text style={styles.cartItemName}>{item.name}</Text>
                    <Text style={styles.cartItemPrice}>{formatCurrency(item.price * item.quantity)}</Text>
                  </View>
                  <Text style={styles.cartItemSummary}>{cartItemSummary(item)}</Text>
                  <View style={styles.cartActions}>
                    <View style={styles.quantityRow}>
                      <Pressable onPress={() => updateQuantity(item.cartId, item.quantity - 1)} style={styles.quantityButton}>
                        <Text style={styles.quantityButtonLabel}>−</Text>
                      </Pressable>
                      <Text style={styles.quantityValue}>{item.quantity}</Text>
                      <Pressable onPress={() => updateQuantity(item.cartId, item.quantity + 1)} style={styles.quantityButton}>
                        <Text style={styles.quantityButtonLabel}>+</Text>
                      </Pressable>
                    </View>
                    <Pressable onPress={() => updateQuantity(item.cartId, 0)}>
                      <Text style={styles.removeText}>Remove</Text>
                    </Pressable>
                  </View>
                </View>
              )) : (
                <View style={styles.emptyCartCard}>
                  <Text style={styles.emptyCartTitle}>No items yet</Text>
                  <Text style={styles.emptyCartCopy}>Tap a product to start building an order.</Text>
                </View>
              )}
            </ScrollView>

            <View style={styles.cartFooter}>
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Subtotal</Text>
                <Text style={styles.totalValue}>{formatCurrency(subtotal)}</Text>
              </View>
              <Pressable onPress={() => setScreen('checkout')} style={[styles.primaryButton, !cart.length && styles.disabledButton]} disabled={!cart.length}>
                <Text style={styles.primaryButtonLabel}>Checkout</Text>
              </Pressable>
            </View>
          </View>
        </View>

        <ProductBuilderModal
          product={activeProduct}
          builder={builder}
          setBuilder={setBuilder}
          onClose={() => {
            setActiveProduct(null);
            setBuilder(null);
          }}
          onAdd={addToCart}
        />

        <Modal transparent animationType="slide" visible={screen === 'checkout'} onRequestClose={() => setScreen('order')}>
          <View style={styles.modalBackdrop}>
            <View style={[styles.modalCard, styles.checkoutCard]}>
              <View style={styles.modalHeader}>
                <View style={styles.modalTitleBlock}>
                  <Text style={styles.modalEyebrow}>Checkout</Text>
                  <Text style={styles.modalTitle}>Customer information</Text>
                  <Text style={styles.modalSubtitle}>This submits to the same live order backend as the website and mobile app.</Text>
                </View>
                <Pressable onPress={() => setScreen('order')} style={styles.closeButton}>
                  <Text style={styles.closeButtonLabel}>Back</Text>
                </Pressable>
              </View>
              <ScrollView contentContainerStyle={styles.modalBody}>
                <View style={styles.checkoutGrid}>
                  <TextInput style={styles.input} placeholder="First name" placeholderTextColor={palette.muted} value={checkout.firstName} onChangeText={(value) => setCheckout((current) => ({ ...current, firstName: value }))} />
                  <TextInput style={styles.input} placeholder="Last name" placeholderTextColor={palette.muted} value={checkout.lastName} onChangeText={(value) => setCheckout((current) => ({ ...current, lastName: value }))} />
                </View>
                <TextInput style={styles.input} placeholder="Email" placeholderTextColor={palette.muted} value={checkout.email} onChangeText={(value) => setCheckout((current) => ({ ...current, email: value }))} keyboardType="email-address" autoCapitalize="none" />
                <TextInput style={styles.input} placeholder="Phone" placeholderTextColor={palette.muted} value={checkout.phone} onChangeText={(value) => setCheckout((current) => ({ ...current, phone: value }))} keyboardType="phone-pad" />
                <TextInput style={[styles.input, styles.textArea]} placeholder="Order note" placeholderTextColor={palette.muted} value={checkout.notes} onChangeText={(value) => setCheckout((current) => ({ ...current, notes: value }))} multiline />

                <View style={styles.checkoutSummary}>
                  {cart.map((item) => (
                    <View key={item.cartId} style={styles.checkoutSummaryRow}>
                      <Text style={styles.checkoutSummaryName}>{item.quantity}x {item.name}</Text>
                      <Text style={styles.checkoutSummaryValue}>{formatCurrency(item.price * item.quantity)}</Text>
                    </View>
                  ))}
                  <View style={styles.totalRow}>
                    <Text style={styles.totalLabel}>Total</Text>
                    <Text style={styles.totalValue}>{formatCurrency(subtotal)}</Text>
                  </View>
                </View>

                {submitError ? <Text style={styles.errorText}>{submitError}</Text> : null}
              </ScrollView>
              <View style={styles.modalFooter}>
                <Pressable style={[styles.primaryButton, submitting && styles.disabledButton]} onPress={submitOrder} disabled={submitting}>
                  <Text style={styles.primaryButtonLabel}>{submitting ? 'Submitting...' : 'Place Order'}</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  pairInput: {
    width: 320,
    maxWidth: '100%',
    fontSize: 26,
    letterSpacing: 4,
    textAlign: 'center',
    marginVertical: 18
  },
  pairDisabled: {
    opacity: 0.5
  },
  safeArea: {
    flex: 1,
    backgroundColor: palette.page
  },
  startScreen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 18
  },
  startEyebrow: {
    color: palette.river,
    textTransform: 'uppercase',
    letterSpacing: 2,
    fontWeight: '800'
  },
  startTitle: {
    color: palette.navy,
    fontSize: 56,
    lineHeight: 58,
    fontWeight: '900'
  },
  startCopy: {
    color: palette.muted,
    fontSize: 20,
    lineHeight: 30,
    maxWidth: 680,
    textAlign: 'center'
  },
  startButton: {
    backgroundColor: palette.river,
    borderRadius: 24,
    paddingHorizontal: 34,
    paddingVertical: 20
  },
  startButtonLabel: {
    color: '#ffffff',
    fontSize: 22,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 1
  },
  appShell: {
    flex: 1,
    flexDirection: 'row',
    gap: 20,
    padding: 20
  },
  leftRail: {
    width: 280,
    backgroundColor: palette.card,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: palette.border,
    padding: 20,
    gap: 16
  },
  brandEyebrow: {
    color: palette.river,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 1.6
  },
  appTitle: {
    color: palette.navy,
    fontSize: 34,
    lineHeight: 36,
    fontWeight: '900'
  },
  menuRail: {
    gap: 12
  },
  categoryCard: {
    borderRadius: 20,
    padding: 16,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: palette.border,
    gap: 6
  },
  categoryCardActive: {
    backgroundColor: palette.river,
    borderColor: palette.riverDark
  },
  categoryName: {
    color: palette.navy,
    fontSize: 20,
    fontWeight: '800'
  },
  categoryNameActive: {
    color: '#ffffff'
  },
  categoryDescription: {
    color: palette.muted,
    lineHeight: 20
  },
  categoryDescriptionActive: {
    color: '#e5f1ff'
  },
  categoryPrice: {
    color: palette.river,
    fontWeight: '800'
  },
  categoryPriceActive: {
    color: '#ffffff'
  },
  centerPane: {
    flex: 1,
    backgroundColor: palette.card,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: palette.border,
    padding: 20
  },
  sectionHeader: {
    marginBottom: 16
  },
  sectionEyebrow: {
    color: palette.river,
    textTransform: 'uppercase',
    letterSpacing: 1.6,
    fontWeight: '800',
    fontSize: 12
  },
  sectionTitle: {
    color: palette.navy,
    fontSize: 36,
    lineHeight: 38,
    fontWeight: '900',
    marginTop: 4
  },
  sectionCopy: {
    color: palette.muted,
    fontSize: 16,
    marginTop: 4
  },
  productGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14
  },
  productCard: {
    width: '48%',
    minHeight: 160,
    borderRadius: 24,
    backgroundColor: palette.accent,
    borderWidth: 1,
    borderColor: palette.border,
    padding: 18,
    justifyContent: 'space-between'
  },
  productName: {
    color: palette.navy,
    fontSize: 26,
    lineHeight: 28,
    fontWeight: '900'
  },
  productDescription: {
    color: palette.text,
    lineHeight: 22
  },
  productPrice: {
    color: palette.river,
    fontWeight: '800',
    fontSize: 16
  },
  cartPane: {
    width: 360,
    backgroundColor: palette.card,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: palette.border,
    padding: 20
  },
  cartHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: 16
  },
  cartTitle: {
    color: palette.navy,
    fontSize: 28,
    fontWeight: '900'
  },
  cartCount: {
    color: palette.muted
  },
  cartList: {
    gap: 12,
    paddingBottom: 16
  },
  cartCard: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 20,
    padding: 14,
    gap: 10
  },
  cartCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12
  },
  cartItemName: {
    color: palette.navy,
    fontWeight: '800',
    fontSize: 18,
    flex: 1
  },
  cartItemPrice: {
    color: palette.navy,
    fontWeight: '900'
  },
  cartItemSummary: {
    color: palette.muted,
    lineHeight: 20
  },
  cartActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  quantityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  quantityButton: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: palette.accent,
    borderWidth: 1,
    borderColor: palette.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  quantityButtonLabel: {
    color: palette.riverDark,
    fontSize: 24,
    fontWeight: '900'
  },
  quantityValue: {
    color: palette.navy,
    fontSize: 20,
    fontWeight: '900',
    minWidth: 24,
    textAlign: 'center'
  },
  removeText: {
    color: '#a93c47',
    fontSize: 14
  },
  emptyCartCard: {
    borderRadius: 20,
    backgroundColor: palette.accent,
    padding: 20,
    gap: 8
  },
  emptyCartTitle: {
    color: palette.navy,
    fontSize: 20,
    fontWeight: '900'
  },
  emptyCartCopy: {
    color: palette.muted,
    lineHeight: 21
  },
  cartFooter: {
    marginTop: 'auto',
    gap: 14
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  totalLabel: {
    color: palette.navy,
    fontSize: 20,
    fontWeight: '800'
  },
  totalValue: {
    color: palette.navy,
    fontSize: 24,
    fontWeight: '900'
  },
  primaryButton: {
    backgroundColor: palette.river,
    borderRadius: 20,
    paddingHorizontal: 24,
    paddingVertical: 18,
    alignItems: 'center',
    justifyContent: 'center'
  },
  primaryButtonLabel: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.9
  },
  disabledButton: {
    opacity: 0.55
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(21, 49, 75, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28
  },
  modalCard: {
    width: '92%',
    maxWidth: 1100,
    maxHeight: '92%',
    backgroundColor: palette.card,
    borderRadius: 32,
    padding: 24
  },
  checkoutCard: {
    maxWidth: 920
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 20,
    marginBottom: 18
  },
  modalTitleBlock: {
    flex: 1,
    gap: 6
  },
  modalEyebrow: {
    color: palette.river,
    textTransform: 'uppercase',
    letterSpacing: 1.6,
    fontWeight: '800'
  },
  modalTitle: {
    color: palette.navy,
    fontSize: 34,
    lineHeight: 36,
    fontWeight: '900'
  },
  modalSubtitle: {
    color: palette.muted,
    lineHeight: 22
  },
  closeButton: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 18,
    paddingVertical: 14,
    alignSelf: 'flex-start'
  },
  closeButtonLabel: {
    color: palette.navy,
    fontWeight: '700'
  },
  modalBody: {
    gap: 18,
    paddingBottom: 12
  },
  optionGroup: {
    gap: 10
  },
  optionGroupTitle: {
    color: palette.navy,
    fontSize: 18,
    fontWeight: '800'
  },
  choiceGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10
  },
  choiceChip: {
    minWidth: 170,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: '#ffffff'
  },
  choiceChipActive: {
    backgroundColor: palette.river,
    borderColor: palette.riverDark
  },
  choiceChipLabel: {
    color: palette.navy,
    fontWeight: '800'
  },
  choiceChipLabelActive: {
    color: '#ffffff'
  },
  choiceChipMeta: {
    color: palette.muted,
    marginTop: 4,
    fontSize: 12
  },
  choiceChipMetaActive: {
    color: '#dbeaff'
  },
  input: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: '#ffffff',
    paddingHorizontal: 16,
    paddingVertical: 16,
    color: palette.text,
    fontSize: 17
  },
  textArea: {
    minHeight: 110,
    textAlignVertical: 'top'
  },
  modalFooter: {
    marginTop: 18
  },
  checkoutGrid: {
    flexDirection: 'row',
    gap: 12
  },
  checkoutSummary: {
    borderRadius: 22,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.accent,
    padding: 16,
    gap: 10
  },
  checkoutSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12
  },
  checkoutSummaryName: {
    color: palette.text,
    flex: 1
  },
  checkoutSummaryValue: {
    color: palette.navy,
    fontWeight: '800'
  },
  errorText: {
    color: '#b42318',
    fontWeight: '700'
  }
});
