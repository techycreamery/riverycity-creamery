import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

// The cart, in the same shape as the website's, so checkout sends the same order.
// Each line has a cartId: adding the same thing again adds to its quantity.
const STORAGE_KEY = 'steelBarrelCart';
const CartContext = createContext(null);

export function CartProvider({ children }) {
  const [items, setItems] = useState([]);
  const loaded = useRef(false);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => {
        const parsed = saved ? JSON.parse(saved) : [];
        if (Array.isArray(parsed)) setItems(parsed);
      })
      .catch(() => {})
      .finally(() => {
        loaded.current = true;
      });
  }, []);

  useEffect(() => {
    if (loaded.current) AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items)).catch(() => {});
  }, [items]);

  const value = useMemo(() => {
    const add = (line) =>
      setItems((current) => {
        const existing = current.find((item) => item.cartId === line.cartId);
        if (existing) {
          return current.map((item) => (item.cartId === line.cartId ? { ...item, quantity: item.quantity + (line.quantity || 1) } : item));
        }
        return [...current, { quantity: 1, ...line }];
      });
    // Replace a line (an edited cake or party box), keeping its place in the cart.
    const replace = (cartId, line) => setItems((current) => current.map((item) => (item.cartId === cartId ? { ...line, quantity: item.quantity } : item)));
    const setQuantity = (cartId, quantity) =>
      setItems((current) =>
        quantity <= 0 ? current.filter((item) => item.cartId !== cartId) : current.map((item) => (item.cartId === cartId ? { ...item, quantity } : item))
      );
    const remove = (cartId) => setItems((current) => current.filter((item) => item.cartId !== cartId));
    const clear = () => setItems([]);
    const count = items.reduce((sum, item) => sum + item.quantity, 0);
    const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    return { items, add, replace, setQuantity, remove, clear, count, subtotal };
  }, [items]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  return useContext(CartContext);
}

// What checkout sends for each line (as the website does).
export function orderItems(items) {
  return items.map(({ id, name, quantity, price, flavor, size, cakeBuild, customizations }) => ({
    productId: id,
    name,
    quantity,
    price,
    flavor,
    size,
    cakeBuild,
    customizations
  }));
}

// Cart lines built the same way as the website's order page and builders.
export function pintLine(flavor, size, { vegan = false, glutenFree = false } = {}) {
  const prepacked = { ...(glutenFree ? { glutenFree: true } : {}), ...(vegan ? { vegan: true } : {}) };
  return {
    id: 'take-home',
    name: 'Prepacked',
    cartId: `take-home:${size.name}:${flavor.name}${glutenFree ? ':gluten-free' : ''}${vegan ? ':vegan' : ''}`,
    price: size.price,
    flavor: flavor.name,
    size: size.name,
    customizations: glutenFree || vegan ? { prepacked } : undefined
  };
}

export function sandwichLine(product, flavor, sandwiches) {
  return {
    id: product.id,
    name: product.name,
    cartId: `${product.id}:${flavor}`,
    price: sandwiches.price,
    flavor,
    size: sandwiches.size,
    customizations: { iceCreamSandwiches: { flavor, count: sandwiches.count } }
  };
}

export function coneLine(product, pack) {
  return { id: product.id, name: product.name, cartId: `${product.id}:${pack.flavor}`, price: pack.price, flavor: pack.flavor, size: pack.size };
}
