import React, { useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { getDevice, getStaffOrders, pairDevice, staffLogin, updateStaffOrderStatus } from './src/lib/api';

const palette = {
  page: '#f4f8fc',
  card: '#ffffff',
  navy: '#16324f',
  river: '#2b6cb0',
  riverDark: '#1f4e82',
  mint: '#ecf6ff',
  border: '#d7e2ee',
  text: '#243447',
  muted: '#68788b',
  success: '#0b8f63',
  warning: '#b66a10'
};

const SESSION_KEY = 'riverCityStaffTabletSession';
const DEVICE_KEY = 'steelBarrelTabletDeviceKey';

function formatCurrency(value) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD'
  }).format(value || 0);
}

function formatOrderTime(order) {
  if (order.fulfillmentMethod === 'delivery') {
    return order.deliveryWindow || 'Delivery';
  }

  return order.pickupTime || 'Pickup';
}

function itemLine(item) {
  const bits = [item.quantity > 1 ? `${item.quantity}x` : null, item.name, item.flavor, item.size].filter(Boolean);
  return bits.join(' · ');
}

// First run: type the pairing code from the back office (Settings > Devices).
function PairView({ onPair, onShared, loading, error }) {
  const [code, setCode] = useState('');

  return (
    <View style={styles.loginShell}>
      <View style={styles.loginCard}>
        <Text style={styles.eyebrow}>Staff Tablet</Text>
        <Text style={styles.loginTitle}>Pair this tablet</Text>
        <Text style={styles.loginCopy}>A manager makes a code in the back office under Settings, then Devices, then Pair a device. Type it here once; the tablet then belongs to that store.</Text>
        <TextInput
          style={[styles.input, styles.codeInput]}
          placeholder="ABCD-1234"
          placeholderTextColor={palette.muted}
          value={code}
          autoCapitalize="characters"
          autoCorrect={false}
          onChangeText={(text) => setCode(text.toUpperCase())}
        />
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
        <Pressable style={[styles.primaryButton, (loading || code.replace(/[^A-Z0-9]/g, '').length < 8) && styles.buttonDisabled]} onPress={() => onPair(code)} disabled={loading || code.replace(/[^A-Z0-9]/g, '').length < 8}>
          <Text style={styles.primaryButtonLabel}>{loading ? 'Pairing...' : 'Pair Tablet'}</Text>
        </Pressable>
        <Pressable onPress={onShared}>
          <Text style={styles.linkText}>Use the shared staff PIN instead</Text>
        </Pressable>
      </View>
    </View>
  );
}

// A paired tablet: tap your name, then enter your own PIN.
function PickPersonView({ device, staff, onLogin, onRefresh, loading, error }) {
  const [person, setPerson] = useState(null);
  const [pin, setPin] = useState('');

  if (person) {
    return (
      <View style={styles.loginShell}>
        <View style={styles.loginCard}>
          <Text style={styles.eyebrow}>{device?.storeName || 'Staff Tablet'}</Text>
          <Text style={styles.loginTitle}>Hi, {person.name.split(' ')[0]}</Text>
          <Text style={styles.loginCopy}>Enter your PIN.</Text>
          <TextInput
            style={[styles.input, styles.codeInput]}
            placeholder="PIN"
            placeholderTextColor={palette.muted}
            value={pin}
            secureTextEntry
            autoFocus
            keyboardType="number-pad"
            maxLength={8}
            onChangeText={(text) => setPin(text.replace(/\D/g, ''))}
            onSubmitEditing={() => pin.length >= 4 && onLogin(person, pin)}
          />
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
          <Pressable style={[styles.primaryButton, (loading || pin.length < 4) && styles.buttonDisabled]} onPress={() => onLogin(person, pin)} disabled={loading || pin.length < 4}>
            <Text style={styles.primaryButtonLabel}>{loading ? 'Signing In...' : 'Open Queue'}</Text>
          </Pressable>
          <Pressable onPress={() => { setPerson(null); setPin(''); }}>
            <Text style={styles.linkText}>Not {person.name.split(' ')[0]}? Go back</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.loginShell}>
      <View style={[styles.loginCard, styles.pickCard]}>
        <Text style={styles.eyebrow}>{device?.storeName || 'Staff Tablet'}</Text>
        <Text style={styles.loginTitle}>Who&apos;s working?</Text>
        <View style={styles.peopleGrid}>
          {staff.map((entry) => (
            <Pressable key={entry.id} style={[styles.personButton, !entry.hasPin && styles.personNoPin]} onPress={() => entry.hasPin && setPerson(entry)}>
              <View style={styles.personInitial}>
                <Text style={styles.personInitialText}>{entry.name.slice(0, 1).toUpperCase()}</Text>
              </View>
              <Text style={styles.personName}>{entry.name}</Text>
              {!entry.hasPin ? <Text style={styles.personHint}>Set a PIN in the back office</Text> : null}
            </Pressable>
          ))}
        </View>
        {!staff.length && !loading ? <Text style={styles.emptyCopy}>No one at this store can see orders yet. Add people under Users in the back office.</Text> : null}
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
        <Pressable onPress={onRefresh}>
          <Text style={styles.linkText}>{loading ? 'Loading...' : 'Refresh the list'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function LoginView({ onLogin, onBack, loading, error }) {
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');

  return (
    <View style={styles.loginShell}>
      <View style={styles.loginCard}>
        <Text style={styles.eyebrow}>Staff Tablet</Text>
        <Text style={styles.loginTitle}>Kitchen queue</Text>
        <Text style={styles.loginCopy}>Sign in with the staff PIN to see incoming orders and move through them one by one.</Text>
        <TextInput
          style={styles.input}
          placeholder="Worker name"
          placeholderTextColor={palette.muted}
          value={name}
          onChangeText={setName}
        />
        <TextInput
          style={styles.input}
          placeholder="Staff PIN"
          placeholderTextColor={palette.muted}
          value={pin}
          secureTextEntry
          keyboardType="number-pad"
          onChangeText={setPin}
        />
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
        <Pressable style={[styles.primaryButton, loading && styles.buttonDisabled]} onPress={() => onLogin({ name, pin })} disabled={loading}>
          <Text style={styles.primaryButtonLabel}>{loading ? 'Signing In...' : 'Open Queue'}</Text>
        </Pressable>
        <Pressable onPress={onBack}>
          <Text style={styles.linkText}>Pair this tablet instead</Text>
        </Pressable>
      </View>
    </View>
  );
}

function QueueView({ session, orders, loading, error, refreshing, onRefresh, onAdvanceOrder, onLogout }) {
  const currentOrder = orders[0] || null;
  const nextOrders = orders.slice(1, 5);
  const pendingCount = orders.filter((order) => order.status === 'Pending').length;

  return (
    <View style={styles.queueShell}>
      <View style={styles.topBar}>
        <View>
          <Text style={styles.eyebrow}>{session.store?.name || 'Steel Barrel Creamery'}</Text>
          <Text style={styles.screenTitle}>Production queue</Text>
          <Text style={styles.screenCopy}>{session.staff?.name || 'Staff'} is signed in.</Text>
        </View>
        <View style={styles.topBarActions}>
          <Pressable style={styles.ghostButton} onPress={onRefresh}>
            <Text style={styles.ghostButtonLabel}>{refreshing ? 'Refreshing...' : 'Refresh'}</Text>
          </Pressable>
          <Pressable style={styles.ghostButton} onPress={onLogout}>
            <Text style={styles.ghostButtonLabel}>Logout</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.metricsRow}>
        <View style={styles.metricCard}>
          <Text style={styles.metricValue}>{orders.length}</Text>
          <Text style={styles.metricLabel}>Open Orders</Text>
        </View>
        <View style={styles.metricCard}>
          <Text style={styles.metricValue}>{pendingCount}</Text>
          <Text style={styles.metricLabel}>Pending</Text>
        </View>
        <View style={styles.metricCard}>
          <Text style={styles.metricValue}>{orders.filter((order) => order.status === 'In Progress').length}</Text>
          <Text style={styles.metricLabel}>In Progress</Text>
        </View>
      </View>

      {loading ? (
        <View style={styles.loadingCard}>
          <ActivityIndicator color={palette.river} />
          <Text style={styles.loadingText}>Loading orders...</Text>
        </View>
      ) : null}
      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      {!loading && currentOrder ? (
        <View style={styles.queueGrid}>
          <View style={styles.currentOrderCard}>
            <View style={styles.currentOrderHeader}>
              <View>
                <Text style={styles.currentOrderLabel}>Current order</Text>
                <Text style={styles.currentOrderCustomer}>{currentOrder.customer?.fullName || 'Walk-in customer'}</Text>
              </View>
              <View style={styles.statusBadge}>
                <Text style={styles.statusBadgeLabel}>{currentOrder.status}</Text>
              </View>
            </View>

            <View style={styles.orderMetaRow}>
              <Text style={styles.orderMetaText}>{currentOrder.fulfillmentMethod.toUpperCase()}</Text>
              <Text style={styles.orderMetaText}>{formatOrderTime(currentOrder)}</Text>
              <Text style={styles.orderMetaText}>{formatCurrency(currentOrder.total)}</Text>
            </View>

            {currentOrder.notes ? (
              <View style={styles.noteCard}>
                <Text style={styles.noteLabel}>Order note</Text>
                <Text style={styles.noteText}>{currentOrder.notes}</Text>
              </View>
            ) : null}

            <ScrollView style={styles.itemsList} contentContainerStyle={styles.itemsListContent}>
              {currentOrder.items.map((item, index) => (
                <View key={`${currentOrder._id}:${index}`} style={styles.itemCard}>
                  <Text style={styles.itemName}>{itemLine(item)}</Text>
                  {item.customizations?.prepacked?.glutenFree || item.customizations?.takeHomeScoops?.glutenFreeCookiesAndCream ? (
                    <Text style={styles.dietaryFlag}>GLUTEN-FREE</Text>
                  ) : null}
                  {item.customizations?.prepacked?.vegan ? <Text style={styles.dietaryFlag}>VEGAN</Text> : null}
                  {item.cakeBuild?.message ? <Text style={styles.itemMeta}>Writing: {item.cakeBuild.message}</Text> : null}
                  {item.cakeBuild?.sauces?.length ? <Text style={styles.itemMeta}>Sauces: {item.cakeBuild.sauces.join(', ')}</Text> : null}
                  {item.customizations?.takeHomeScoops?.toppings?.length ? (
                    <Text style={styles.itemMeta}>Toppings: {item.customizations.takeHomeScoops.toppings.join(', ')}</Text>
                  ) : null}
                  {item.customizations?.takeHomeScoops?.sauces?.length ? (
                    <Text style={styles.itemMeta}>Scoops Sauces: {item.customizations.takeHomeScoops.sauces.join(', ')}</Text>
                  ) : null}
                </View>
              ))}
            </ScrollView>

            <View style={styles.currentOrderActions}>
              {currentOrder.status !== 'In Progress' ? (
                <Pressable style={styles.secondaryButton} onPress={() => onAdvanceOrder(currentOrder, 'In Progress')}>
                  <Text style={styles.secondaryButtonLabel}>Start Order</Text>
                </Pressable>
              ) : null}
              {currentOrder.status !== 'Ready' ? (
                <Pressable style={styles.secondaryButton} onPress={() => onAdvanceOrder(currentOrder, 'Ready')}>
                  <Text style={styles.secondaryButtonLabel}>Mark Ready</Text>
                </Pressable>
              ) : null}
              <Pressable style={styles.primaryButton} onPress={() => onAdvanceOrder(currentOrder, 'Completed')}>
                <Text style={styles.primaryButtonLabel}>Mark Done and Next Order</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.sidebarCard}>
            <Text style={styles.sidebarTitle}>Up next</Text>
            {nextOrders.length ? (
              nextOrders.map((order) => (
                <View key={order._id} style={styles.nextOrderCard}>
                  <Text style={styles.nextOrderCustomer}>{order.customer?.fullName || 'Walk-in customer'}</Text>
                  <Text style={styles.nextOrderMeta}>{order.itemCount} items · {formatOrderTime(order)}</Text>
                  <Text style={styles.nextOrderMeta}>{order.status}</Text>
                </View>
              ))
            ) : (
              <Text style={styles.emptyCopy}>No additional orders are queued right now.</Text>
            )}
          </View>
        </View>
      ) : null}

      {!loading && !currentOrder ? (
        <View style={styles.loadingCard}>
          <Text style={styles.screenTitle}>Queue is clear</Text>
          <Text style={styles.emptyCopy}>New orders will appear here automatically after refresh.</Text>
        </View>
      ) : null}
    </View>
  );
}

export default function App() {
  const [hydrated, setHydrated] = useState(false);
  const [session, setSession] = useState(null);
  const [deviceKey, setDeviceKey] = useState('');
  const [device, setDevice] = useState(null);
  const [staff, setStaff] = useState([]);
  const [useShared, setUseShared] = useState(false);
  const [orders, setOrders] = useState([]);
  const [authLoading, setAuthLoading] = useState(false);
  const [queueLoading, setQueueLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    Promise.all([AsyncStorage.getItem(SESSION_KEY), AsyncStorage.getItem(DEVICE_KEY)])
      .then(([stored, key]) => {
        if (!active) {
          return;
        }

        setSession(stored ? JSON.parse(stored) : null);
        setDeviceKey(key || '');
        setHydrated(true);
      })
      .catch(() => {
        if (!active) {
          return;
        }

        setHydrated(true);
      });

    return () => {
      active = false;
    };
  }, []);

  const loadOrders = async (token, mode = 'load') => {
    const setBusy = mode === 'refresh' ? setRefreshing : setQueueLoading;

    setBusy(true);
    setError('');

    try {
      const response = await getStaffOrders(token);
      setOrders(response.orders || []);
    } catch (loadError) {
      // Signed out on the server (PIN changed, moved store, tablet removed): back to sign-in.
      if (loadError.status === 401) await handleLogout();
      setError(loadError.message);
    } finally {
      setBusy(false);
    }
  };

  const loadDevice = async (key = deviceKey) => {
    if (!key) return;
    setAuthLoading(true);
    try {
      const response = await getDevice(key);
      setDevice(response.device);
      setStaff(response.staff || []);
      setError('');
    } catch (deviceError) {
      if (deviceError.unpaired) {
        await AsyncStorage.removeItem(DEVICE_KEY);
        setDeviceKey('');
      }
      setError(deviceError.message);
    } finally {
      setAuthLoading(false);
    }
  };

  useEffect(() => {
    if (hydrated && deviceKey && !session?.token) loadDevice(deviceKey);
  }, [hydrated, deviceKey, session?.token]);

  const handlePair = async (code) => {
    setAuthLoading(true);
    setError('');
    try {
      const paired = await pairDevice(code);
      await AsyncStorage.setItem(DEVICE_KEY, paired.deviceKey);
      setDevice(paired.device);
      setDeviceKey(paired.deviceKey);
    } catch (pairError) {
      setError(pairError.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePinLogin = async (person, pin) => {
    setAuthLoading(true);
    setError('');
    try {
      const nextSession = await staffLogin({ userId: person.id, pin }, deviceKey);
      setSession(nextSession);
      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
      await loadOrders(nextSession.token);
    } catch (loginError) {
      if (loginError.unpaired) {
        await AsyncStorage.removeItem(DEVICE_KEY);
        setDeviceKey('');
      }
      setError(loginError.message);
    } finally {
      setAuthLoading(false);
    }
  };

  useEffect(() => {
    if (!session?.token) {
      return undefined;
    }

    loadOrders(session.token);
    const timer = setInterval(() => {
      loadOrders(session.token, 'refresh');
    }, 15000);

    return () => clearInterval(timer);
  }, [session?.token]);

  const openOrders = useMemo(() => {
    return orders.filter((order) => order.status !== 'Completed');
  }, [orders]);

  const handleLogin = async ({ name, pin }) => {
    setAuthLoading(true);
    setError('');

    try {
      const nextSession = await staffLogin({ name, pin });
      setSession(nextSession);
      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
      await loadOrders(nextSession.token);
    } catch (loginError) {
      setError(loginError.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    await AsyncStorage.removeItem(SESSION_KEY);
    setSession(null);
    setOrders([]);
    setError('');
  };

  const handleAdvanceOrder = async (order, status) => {
    if (!session?.token) {
      return;
    }

    setRefreshing(true);
    setError('');

    try {
      await updateStaffOrderStatus(session.token, order._id, status);
      const response = await getStaffOrders(session.token);
      setOrders(response.orders || []);
    } catch (updateError) {
      setError(updateError.message);
    } finally {
      setRefreshing(false);
    }
  };

  if (!hydrated) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.safeArea}>
          <View style={styles.loadingScreen}>
            <ActivityIndicator color={palette.river} />
          </View>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <StatusBar style="dark" />
        {!session?.token && deviceKey ? (
          <PickPersonView device={device} staff={staff} onLogin={handlePinLogin} onRefresh={() => loadDevice()} loading={authLoading} error={error} />
        ) : !session?.token && useShared ? (
          <LoginView onLogin={handleLogin} onBack={() => { setUseShared(false); setError(''); }} loading={authLoading} error={error} />
        ) : !session?.token ? (
          <PairView onPair={handlePair} onShared={() => { setUseShared(true); setError(''); }} loading={authLoading} error={error} />
        ) : (
          <QueueView
            session={session}
            orders={openOrders}
            loading={queueLoading}
            refreshing={refreshing}
            error={error}
            onRefresh={() => loadOrders(session.token, 'refresh')}
            onAdvanceOrder={handleAdvanceOrder}
            onLogout={handleLogout}
          />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  codeInput: {
    fontSize: 24,
    letterSpacing: 4,
    textAlign: 'center'
  },
  linkText: {
    marginTop: 14,
    textAlign: 'center',
    color: palette.river,
    fontSize: 15,
    textDecorationLine: 'underline'
  },
  pickCard: {
    maxWidth: 760
  },
  peopleGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
    marginTop: 18
  },
  personButton: {
    width: 150,
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 10,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.mint
  },
  personNoPin: {
    opacity: 0.55
  },
  personInitial: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.navy,
    marginBottom: 8
  },
  personInitialText: {
    color: '#fff',
    fontSize: 24,
    fontWeight: '700'
  },
  personName: {
    color: palette.text,
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center'
  },
  personHint: {
    color: palette.muted,
    fontSize: 12,
    textAlign: 'center',
    marginTop: 4
  },
  safeArea: {
    flex: 1,
    backgroundColor: palette.page
  },
  loadingScreen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  loginShell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24
  },
  loginCard: {
    width: '100%',
    maxWidth: 560,
    backgroundColor: palette.card,
    borderRadius: 28,
    padding: 28,
    gap: 16,
    borderWidth: 1,
    borderColor: palette.border
  },
  eyebrow: {
    color: palette.river,
    textTransform: 'uppercase',
    letterSpacing: 1.6,
    fontSize: 12,
    fontWeight: '800'
  },
  loginTitle: {
    color: palette.navy,
    fontSize: 40,
    lineHeight: 42,
    fontWeight: '900'
  },
  loginCopy: {
    color: palette.muted,
    fontSize: 16,
    lineHeight: 24
  },
  input: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 16,
    color: palette.text,
    fontSize: 18
  },
  primaryButton: {
    backgroundColor: palette.river,
    borderRadius: 18,
    paddingHorizontal: 22,
    paddingVertical: 18,
    alignItems: 'center',
    justifyContent: 'center'
  },
  primaryButtonLabel: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.8
  },
  secondaryButton: {
    backgroundColor: palette.mint,
    borderRadius: 18,
    paddingHorizontal: 20,
    paddingVertical: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: palette.border
  },
  secondaryButtonLabel: {
    color: palette.navy,
    fontSize: 15,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.7
  },
  ghostButton: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: palette.border
  },
  ghostButtonLabel: {
    color: palette.navy,
    fontWeight: '700'
  },
  buttonDisabled: {
    opacity: 0.6
  },
  errorText: {
    color: '#b42318',
    fontWeight: '600'
  },
  queueShell: {
    flex: 1,
    padding: 24,
    gap: 18
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 16
  },
  topBarActions: {
    flexDirection: 'row',
    gap: 12
  },
  screenTitle: {
    color: palette.navy,
    fontSize: 36,
    lineHeight: 38,
    fontWeight: '900'
  },
  screenCopy: {
    color: palette.muted,
    fontSize: 16,
    marginTop: 4
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 14
  },
  metricCard: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: palette.border,
    padding: 18,
    gap: 6
  },
  metricValue: {
    color: palette.navy,
    fontSize: 28,
    fontWeight: '900'
  },
  metricLabel: {
    color: palette.muted,
    fontWeight: '700'
  },
  loadingCard: {
    backgroundColor: '#ffffff',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: palette.border,
    padding: 24,
    alignItems: 'center',
    gap: 10
  },
  loadingText: {
    color: palette.muted
  },
  queueGrid: {
    flex: 1,
    flexDirection: 'row',
    gap: 18
  },
  currentOrderCard: {
    flex: 2,
    minHeight: 0,
    backgroundColor: '#ffffff',
    borderRadius: 28,
    borderWidth: 1,
    borderColor: palette.border,
    padding: 24,
    gap: 18
  },
  currentOrderHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 16
  },
  currentOrderLabel: {
    color: palette.muted,
    textTransform: 'uppercase',
    letterSpacing: 1.4,
    fontWeight: '800',
    fontSize: 12
  },
  currentOrderCustomer: {
    color: palette.navy,
    fontSize: 32,
    lineHeight: 34,
    fontWeight: '900',
    marginTop: 4
  },
  statusBadge: {
    backgroundColor: palette.mint,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 10
  },
  statusBadgeLabel: {
    color: palette.riverDark,
    fontWeight: '800'
  },
  orderMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10
  },
  orderMetaText: {
    color: palette.warning,
    fontWeight: '800',
    backgroundColor: '#fff8ec',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8
  },
  noteCard: {
    backgroundColor: palette.page,
    borderRadius: 18,
    padding: 16,
    gap: 6
  },
  noteLabel: {
    color: palette.muted,
    textTransform: 'uppercase',
    letterSpacing: 1.2,
    fontSize: 12,
    fontWeight: '800'
  },
  noteText: {
    color: palette.text,
    lineHeight: 22,
    fontSize: 16
  },
  itemsList: {
    flex: 1,
    minHeight: 0
  },
  itemsListContent: {
    gap: 12
  },
  itemCard: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 18,
    padding: 16,
    gap: 6
  },
  itemName: {
    color: palette.navy,
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '800'
  },
  dietaryFlag: {
    marginTop: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: 'hidden',
    backgroundColor: '#FA6F6B',
    color: '#ffffff',
    fontWeight: '800',
    fontSize: 14,
    letterSpacing: 1
  },
  itemMeta: {
    color: palette.muted,
    lineHeight: 20
  },
  currentOrderActions: {
    flexDirection: 'row',
    gap: 12
  },
  sidebarCard: {
    width: 300,
    backgroundColor: '#ffffff',
    borderRadius: 28,
    borderWidth: 1,
    borderColor: palette.border,
    padding: 20,
    gap: 14
  },
  sidebarTitle: {
    color: palette.navy,
    fontSize: 24,
    fontWeight: '900'
  },
  nextOrderCard: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 18,
    padding: 14,
    gap: 4
  },
  nextOrderCustomer: {
    color: palette.navy,
    fontWeight: '800',
    fontSize: 18
  },
  nextOrderMeta: {
    color: palette.muted
  },
  emptyCopy: {
    color: palette.muted,
    lineHeight: 22
  }
});
