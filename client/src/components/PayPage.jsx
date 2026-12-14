import React, { useEffect, useState } from 'react';
import Footer from './Footer';
import SiteHeader from './SiteHeader';

const currency = (value) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(value || 0));

export function itemText(item) {
  return `${item.quantity} x ${[item.flavor, item.size].filter(Boolean).join(' ') || item.name}`;
}

export function OrderLines({ order }) {
  return (
    <ul className="customer-link-items">
      {order.items.map((item, index) => (
        <li key={index}>
          <span>{itemText(item)}</span>
          <span>{currency(Number(item.price || 0) * Number(item.quantity || 0))}</span>
        </li>
      ))}
      {order.deliveryFee ? (
        <li>
          <span>Delivery</span>
          <span>{currency(order.deliveryFee)}</span>
        </li>
      ) : null}
      {(order.discounts || []).map((discount) => (
        <li key={discount.label}>
          <span>{discount.label}</span>
          <span>-{currency(discount.amount)}</span>
        </li>
      ))}
      <li className="customer-link-total">
        <span>Total</span>
        <span>{currency(order.total)}</span>
      </li>
    </ul>
  );
}

export async function readJson(response) {
  const payload = await response.json().catch(() => {
    throw new Error("We can't reach the creamery right now. Please try again in a moment.");
  });
  if (!response.ok) throw new Error(payload.error || 'Something went wrong.');
  return payload;
}

// /pay/:token — a payment link sent by the creamery for an existing order.
function PayPage({ token, openCart, cartCount = 0 }) {
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const sessionId = new URLSearchParams(window.location.search).get('session_id');
    fetch(`/api/pay/${encodeURIComponent(token)}${sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : ''}`)
      .then(readJson)
      .then((payload) => setOrder(payload.order))
      .catch((loadError) => setError(loadError.message));
  }, [token]);

  const pay = async () => {
    setLoading(true);
    setError('');
    try {
      const payload = await readJson(await fetch(`/api/pay/${encodeURIComponent(token)}/checkout`, { method: 'POST' }));
      window.location.assign(payload.url);
    } catch (payError) {
      setError(payError.message);
      setLoading(false);
    }
  };

  return (
    <>
      <section className="account-hero">
        <div className="section">
          <SiteHeader openCart={openCart} cartCount={cartCount} />
          <div className="account-page-grid">
            <div className="account-page-copy">
              <span className="eyebrow">Order payment</span>
              <h1>{order ? (order.paid ? 'Thank you! Your order is paid.' : `Pay for order #${order.reference}`) : 'Your order'}</h1>
              <p>
                {order
                  ? order.paid
                    ? "We'll have it ready for you. Reply to our message or call if anything changes."
                    : `Hi ${order.firstName || 'there'}, here's your Steel Barrel Creamery order. Payment is secure and handled by Stripe.`
                  : 'Loading your order...'}
              </p>
            </div>
            <div className="account-card">
              {order ? (
                <>
                  <h2>Order #{order.reference}</h2>
                  <OrderLines order={order} />
                  {order.cancelled ? (
                    <p className="account-error">This order was cancelled. Please contact the creamery.</p>
                  ) : order.paid ? (
                    <p className="account-success">Paid. Thank you!</p>
                  ) : (
                    <button type="button" className="button button-primary" onClick={pay} disabled={loading}>
                      {loading ? 'Opening secure checkout...' : `Pay ${currency(order.amountDue)}`}
                    </button>
                  )}
                </>
              ) : null}
              {error ? <p className="account-error">{error}</p> : null}
            </div>
          </div>
        </div>
      </section>
      <Footer />
    </>
  );
}

export default PayPage;
