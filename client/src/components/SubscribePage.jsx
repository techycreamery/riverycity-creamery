import React, { useEffect, useState } from 'react';
import Footer from './Footer';
import SiteHeader from './SiteHeader';
import { readJson } from './PayPage';

const currency = (value) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(value || 0));

// /subscribe/:token — the signup link the creamery sends for a subscription plan.
function SubscribePage({ token, openCart, cartCount = 0 }) {
  const [sub, setSub] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const sessionId = new URLSearchParams(window.location.search).get('session_id');
    fetch(`/api/subscribe/${encodeURIComponent(token)}${sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : ''}`)
      .then(readJson)
      .then((payload) => setSub(payload.subscription))
      .catch((loadError) => setError(loadError.message));
  }, [token]);

  const start = async () => {
    setLoading(true);
    setError('');
    try {
      const payload = await readJson(await fetch(`/api/subscribe/${encodeURIComponent(token)}/checkout`, { method: 'POST' }));
      window.location.assign(payload.url);
    } catch (startError) {
      setError(startError.message);
      setLoading(false);
    }
  };

  const signedUp = sub && ['active', 'paused', 'past_due'].includes(sub.status);

  return (
    <>
      <section className="account-hero">
        <div className="section">
          <SiteHeader openCart={openCart} cartCount={cartCount} />
          <div className="account-page-grid">
            <div className="account-page-copy">
              <span className="eyebrow">Subscription</span>
              <h1>{sub ? (signedUp ? `You're subscribed to ${sub.planName}!` : `Start your ${sub.planName}`) : 'Your subscription'}</h1>
              <p>
                {sub
                  ? signedUp
                    ? "Thank you! Stripe has emailed your receipt. We'll be in touch about your first pickup or delivery."
                    : `Hi ${sub.firstName || 'there'}, here's the Steel Barrel Creamery subscription we set up for you. You'll enter your card on a secure Stripe page.`
                  : 'Loading...'}
              </p>
            </div>
            <div className="account-card">
              {sub ? (
                <>
                  <h2>{sub.planName}</h2>
                  {sub.description ? <p>{sub.description}</p> : null}
                  <ul className="customer-link-items">
                    {sub.includes ? (
                      <li>
                        <span>Includes</span>
                        <span>{sub.includes}</span>
                      </li>
                    ) : null}
                    <li>
                      <span>{sub.fulfillment === 'delivery' ? 'Delivered' : 'Picked up'}</span>
                      <span>{sub.every}</span>
                    </li>
                    <li className="customer-link-total">
                      <span>Price</span>
                      <span>
                        {currency(sub.price)} {sub.every}
                      </span>
                    </li>
                  </ul>
                  {sub.status === 'canceled' ? (
                    <p className="account-error">This subscription was canceled. Please contact the creamery.</p>
                  ) : signedUp ? (
                    <p className="account-success">All set. Thank you!</p>
                  ) : (
                    <>
                      <button type="button" className="button button-primary" onClick={start} disabled={loading}>
                        {loading ? 'Opening secure checkout...' : `Subscribe for ${currency(sub.price)}`}
                      </button>
                      <p className="admin-muted">Renews automatically {sub.every} until you cancel. You can cancel any time by contacting us.</p>
                    </>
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

export default SubscribePage;
