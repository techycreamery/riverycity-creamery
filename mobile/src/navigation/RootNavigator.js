import React from 'react';
import { Text, View } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import OrderScreen from '../screens/OrderScreen';
import CartScreen from '../screens/CartScreen';
import OrderLookupScreen from '../screens/OrderLookupScreen';
import AccountScreen from '../screens/AccountScreen';
import OrderDetailScreen from '../screens/OrderDetailScreen';
import OrderEditScreen from '../screens/OrderEditScreen';
import SignInScreen from '../screens/SignInScreen';
import InfoScreen from '../screens/InfoScreen';
import CheckoutScreen from '../screens/CheckoutScreen';
import ConfirmationScreen from '../screens/ConfirmationScreen';
import CakeBuilderScreen from '../screens/CakeBuilderScreen';
import PartyBoxBuilderScreen from '../screens/PartyBoxBuilderScreen';
import { useCart } from '../context/CartContext';
import NotificationTaps from '../components/NotificationTaps';
import { colors, fonts } from '../lib/theme';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

const icons = {
  OrderTab: ['ice-cream', 'ice-cream-outline'],
  CartTab: ['basket', 'basket-outline'],
  AccountTab: ['person-circle', 'person-circle-outline'],
  InfoTab: ['storefront', 'storefront-outline']
};

function Tabs() {
  const { count } = useCart();
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.navy,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontFamily: fonts.sansBold, fontSize: 11 },
        tabBarStyle: { backgroundColor: colors.white, borderTopColor: colors.line },
        tabBarIcon: ({ color, size, focused }) => <Ionicons name={icons[route.name][focused ? 0 : 1]} size={size} color={color} />
      })}
    >
      <Tab.Screen name="OrderTab" component={OrderScreen} options={{ title: 'Order' }} />
      <Tab.Screen
        name="CartTab"
        component={CartScreen}
        options={{ title: 'Cart', tabBarBadge: count || undefined, tabBarBadgeStyle: { backgroundColor: colors.raspberry, fontFamily: fonts.sansBold, fontSize: 11 } }}
      />
      <Tab.Screen name="AccountTab" component={AccountScreen} options={{ title: 'Account' }} />
      <Tab.Screen name="InfoTab" component={InfoScreen} options={{ title: 'Visit' }} />
    </Tab.Navigator>
  );
}

export default function RootNavigator() {
  return (
    <>
      <NotificationTaps />
      <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }}>
        <Stack.Screen name="Tabs" component={Tabs} />
        <Stack.Screen name="CakeBuilder" component={CakeBuilderScreen} options={{ presentation: 'modal' }} />
        <Stack.Screen name="PartyBoxBuilder" component={PartyBoxBuilderScreen} options={{ presentation: 'modal' }} />
        <Stack.Screen name="Checkout" component={CheckoutScreen} options={{ presentation: 'modal' }} />
        <Stack.Screen name="OrderLookup" component={OrderLookupScreen} options={{ presentation: 'modal' }} />
        <Stack.Screen name="OrderDetail" component={OrderDetailScreen} options={{ presentation: 'modal' }} />
        <Stack.Screen name="OrderEdit" component={OrderEditScreen} options={{ presentation: 'modal' }} />
        <Stack.Screen name="SignIn" component={SignInScreen} options={{ presentation: 'modal' }} />
        <Stack.Screen name="Confirmation" component={ConfirmationScreen} options={{ gestureEnabled: false }} />
      </Stack.Navigator>
    </>
  );
}
