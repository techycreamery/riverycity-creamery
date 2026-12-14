import React from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import HomeScreen from '../screens/HomeScreen';
import MenuScreen from '../screens/MenuScreen';
import CartScreen from '../screens/CartScreen';
import CheckoutScreen from '../screens/CheckoutScreen';
import AccountScreen from '../screens/AccountScreen';
import SignInScreen from '../screens/SignInScreen';
import OrderLookupScreen from '../screens/OrderLookupScreen';
import PrepackagedCatalogScreen from '../screens/PrepackagedCatalogScreen';
import PrepackagedFlavorScreen from '../screens/PrepackagedFlavorScreen';
import ProductDetailScreen from '../screens/ProductDetailScreen';
import TakeHomeScoopsScreen from '../screens/TakeHomeScoopsScreen';
import CakeBuilderScreen from '../screens/CakeBuilderScreen';
import IceCreamSandwichesScreen from '../screens/IceCreamSandwichesScreen';
import DrinksScreen from '../screens/DrinksScreen';
import FloatsScreen from '../screens/FloatsScreen';
import { useAuth } from '../context/AuthContext';
import { getProductById } from '../lib/menuData';
import { palette } from '../lib/theme';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

function getTabIcon(name, focused) {
  switch (name) {
    case 'Home':
      return focused ? 'home' : 'home-outline';
    case 'Order':
      return focused ? 'ice-cream' : 'ice-cream-outline';
    case 'Cart':
      return focused ? 'basket' : 'basket-outline';
    case 'Account':
      return focused ? 'person-circle' : 'person-circle-outline';
    default:
      return 'ellipse';
  }
}

function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: palette.river,
        tabBarInactiveTintColor: palette.muted,
        tabBarShowLabel: false,
        tabBarIcon: ({ color, size, focused }) => (
          <Ionicons name={getTabIcon(route.name, focused)} size={size + 4} color={color} />
        ),
        tabBarStyle: {
          height: 72,
          paddingBottom: 10,
          paddingTop: 8,
          backgroundColor: '#ffffff',
          borderTopColor: palette.border
        }
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ tabBarLabel: 'Home' }} />
      <Tab.Screen name="Order" component={MenuScreen} options={{ tabBarLabel: 'Menu' }} />
      <Tab.Screen name="Cart" component={CartScreen} />
      <Tab.Screen name="Account" component={AccountScreen} />
    </Tab.Navigator>
  );
}

export default function RootNavigator() {
  const { hydrated } = useAuth();

  if (!hydrated) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.page }}>
        <ActivityIndicator color={palette.navy} />
        <Text style={{ marginTop: 12, color: palette.muted }}>Loading app…</Text>
      </View>
    );
  }

  return (
    <Stack.Navigator>
      <Stack.Screen name="Main" component={MainTabs} options={{ headerShown: false }} />
      <Stack.Screen name="SignIn" component={SignInScreen} options={{ title: 'Sign In' }} />
      <Stack.Screen
        name="Checkout"
        component={CheckoutScreen}
        options={{
          title: 'Checkout',
          headerBackTitleVisible: false,
          headerTintColor: palette.navy
        }}
      />
      <Stack.Screen
        name="PrepackagedCatalog"
        component={PrepackagedCatalogScreen}
        options={{
          title: 'Prepackaged',
          headerBackTitleVisible: false,
          headerTintColor: palette.navy
        }}
      />
      <Stack.Screen
        name="PrepackagedFlavor"
        component={PrepackagedFlavorScreen}
        options={({ route }) => ({
          title: route.params?.flavor || 'Flavor',
          headerBackTitleVisible: false,
          headerTintColor: palette.navy
        })}
      />
      <Stack.Screen
        name="ProductDetail"
        component={ProductDetailScreen}
        options={({ route }) => ({
          title: getProductById(route.params?.productId)?.name || 'Product',
          headerBackTitleVisible: false,
          headerTintColor: palette.navy
        })}
      />
      <Stack.Screen
        name="TakeHomeScoops"
        component={TakeHomeScoopsScreen}
        options={{
          title: 'Take Home Scoops',
          headerBackTitleVisible: false,
          headerTintColor: palette.navy
        }}
      />
      <Stack.Screen
        name="CakeBuilder"
        component={CakeBuilderScreen}
        options={{
          title: 'Ice Cream Cake',
          headerBackTitleVisible: false,
          headerTintColor: palette.navy
        }}
      />
      <Stack.Screen
        name="IceCreamSandwiches"
        component={IceCreamSandwichesScreen}
        options={{
          title: 'Ice Cream Sandwiches',
          headerBackTitleVisible: false,
          headerTintColor: palette.navy
        }}
      />
      <Stack.Screen
        name="Drinks"
        component={DrinksScreen}
        options={{
          title: 'Drinks',
          headerBackTitleVisible: false,
          headerTintColor: palette.navy
        }}
      />
      <Stack.Screen
        name="Floats"
        component={FloatsScreen}
        options={{
          title: 'Floats',
          headerBackTitleVisible: false,
          headerTintColor: palette.navy
        }}
      />
      <Stack.Screen name="OrderLookup" component={OrderLookupScreen} options={{ title: 'Find an Order' }} />
    </Stack.Navigator>
  );
}
