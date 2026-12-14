import { useEffect, useState } from 'react';

function readCart() {
  try {
    return JSON.parse(localStorage.getItem('riverCityCart') || '[]');
  } catch {
    return [];
  }
}

function summarize() {
  const cart = readCart();
  return {
    count: cart.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0),
    total: cart.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 0), 0)
  };
}

const currency = (value) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);

// A small bar showing the item count and running total. It replaces popping the
// cart open on every add, and briefly says "Added to cart" after each add.
function CartTotalBar({ flashKey, hidden, onOpen }) {
  const [summary, setSummary] = useState(summarize);
  const [flashing, setFlashing] = useState(false);

  useEffect(() => {
    const sync = () => setSummary(summarize());
    window.addEventListener('storage', sync);
    window.addEventListener('river-city-cart-updated', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('river-city-cart-updated', sync);
    };
  }, []);

  useEffect(() => {
    if (!flashKey) return undefined;
    setSummary(summarize());
    setFlashing(true);
    const timer = window.setTimeout(() => setFlashing(false), 1800);
    return () => window.clearTimeout(timer);
  }, [flashKey]);

  if (hidden || summary.count === 0) {
    return null;
  }

  return (
    <div className={`cart-total-bar${flashing ? ' cart-total-bar-flash' : ''}`} role="status" aria-live="polite">
      <span className="cart-total-bar-text">
        {flashing ? <strong className="cart-total-bar-added">Added to cart</strong> : null}
        <span>
          {summary.count} {summary.count === 1 ? 'item' : 'items'} · <strong>{currency(summary.total)}</strong>
        </span>
      </span>
      <button type="button" className="cart-total-bar-button" onClick={onOpen}>
        View Cart
      </button>
    </div>
  );
}

export default CartTotalBar;
