import React, { createContext, useContext, useMemo, useState } from 'react';

const CartContext = createContext(null);

export function CartProvider({ children }) {
  const [items, setItems] = useState([]);

  const value = useMemo(() => {
    const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);

    return {
      items,
      subtotal,
      itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
      addItem: (item) => {
        setItems((current) => {
          const existing = current.find((entry) => entry.cartId === item.cartId);
          if (existing) {
            return current.map((entry) =>
              entry.cartId === item.cartId
                ? { ...entry, quantity: entry.quantity + item.quantity }
                : entry
            );
          }
          return [...current, item];
        });
      },
      updateQuantity: (cartId, quantity) => {
        setItems((current) =>
          quantity <= 0
            ? current.filter((item) => item.cartId !== cartId)
            : current.map((item) => (item.cartId === cartId ? { ...item, quantity } : item))
        );
      },
      removeItem: (cartId) => setItems((current) => current.filter((item) => item.cartId !== cartId)),
      clearCart: () => setItems([])
    };
  }, [items]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within CartProvider');
  }
  return context;
}
