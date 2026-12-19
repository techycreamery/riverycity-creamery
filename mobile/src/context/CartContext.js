import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

// The cart, in the same shape as the website's, so checkout sends the same order.
// Each line has a cartId: adding the same thing again adds to its quantity.
const STORAGE_KEY = 'steelBarrelCart';
// Changing a placed order: its items go in the cart, so the builders work as when
// ordering, and the shopper's own cart is set aside until they're done.
const EDIT_KEY = 'steelBarrelOrderEdit';
const CartContext = createContext(null);

export function CartProvider({ children }) {
  const [items, setItems] = useState([]);
  const [editing, setEditing] = useState(null);
  const loaded = useRef(false);

  useEffect(() => {
    Promise.all([AsyncStorage.getItem(STORAGE_KEY), AsyncStorage.getItem(EDIT_KEY)])
      .then(([saved, edit]) => {
        const parsed = saved ? JSON.parse(saved) : [];
        if (Array.isArray(parsed)) setItems(parsed);
        if (edit) setEditing(JSON.parse(edit));
      })
      .catch(() => {})
      .finally(() => {
        loaded.current = true;
      });
  }, []);

  useEffect(() => {
    if (loaded.current) AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items)).catch(() => {});
  }, [items]);

  useEffect(() => {
    if (!loaded.current) return;
    if (editing) AsyncStorage.setItem(EDIT_KEY, JSON.stringify(editing)).catch(() => {});
    else AsyncStorage.removeItem(EDIT_KEY).catch(() => {});
  }, [editing]);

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
    // Starting on another order keeps the cart that was set aside first.
    const startEdit = (order) => {
      setEditing({ id: order.id, reference: order.reference, total: order.total, notes: order.notes || '', savedCart: editing ? editing.savedCart : items });
      setItems(cartItemsFromOrder(order));
    };
    // Saved or stopped: the shopper's own cart comes back.
    const endEdit = () => {
      setItems(editing?.savedCart || []);
      setEditing(null);
    };
    const count = items.reduce((sum, item) => sum + item.quantity, 0);
    const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    return { items, add, replace, setQuantity, remove, clear, count, subtotal, editing, startEdit, endEdit };
  }, [items, editing]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  return useContext(CartContext);
}

// A cart line for each line of a placed order (as the website does). A pint keeps
// the id the order page gives it, so adding more of it adds to the same line.
export function cartItemsFromOrder(order) {
  const used = new Set();
  return (order.items || []).map((item, index) => {
    const flags = item.customizations?.prepacked || {};
    let cartId =
      item.productId === 'take-home' && item.size
        ? `take-home:${item.size}:${item.flavor}${flags.glutenFree ? ':gluten-free' : ''}${flags.vegan ? ':vegan' : ''}`
        : `order-${order.reference}-${index}-${item.productId}`;
    if (used.has(cartId)) cartId = `${cartId}:${index}`;
    used.add(cartId);
    return {
      id: item.productId,
      name: item.name,
      flavor: item.flavor,
      size: item.size,
      cakeBuild: item.cakeBuild,
      customizations: item.customizations,
      quantity: item.quantity,
      price: item.price,
      cartId
    };
  });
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
