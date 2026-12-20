import React, { useEffect, useState } from 'react';
import Footer from './Footer';
import SiteHeader from './SiteHeader';

// /rate#t=… — opened from a "How was your order?" email or text. The link is for
// one order, so no sign-in is needed. Each flavor or product gets 1 to 5 stars.

async function rateRequest(token, { method = 'GET', body } = {}) {
  const response = await fetch(`/api/rate/${encodeURIComponent(token)}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "We can't reach the creamery right now. Please try again in a moment.");
  return payload;
}

function RateOrderPage({ openCart, cartCount = 0 }) {
  // The token is in the #fragment so it isn't sent to servers or kept in logs.
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('t') || '');
  const [page, setPage] = useState(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!token) {
      setError('This rating link is missing a piece. Try opening it from your email or text again.');
      return;
    }
    rateRequest(token).then(setPage).catch((loadError) => setError(loadError.message));
  }, [token]);

  const rate = async (product, stars) => {
    const value = product.stars === stars ? 0 : stars;
    const show = (next) => setPage((current) => ({ ...current, products: current.products.map((item) => (item.key === product.key ? { ...item, stars: next } : item)) }));
    show(value);
    setError('');
    try {
      setPage(await rateRequest(token, { method: 'POST', body: { productKey: product.key, stars: value } }));
      setSaved(true);
    } catch (rateError) {
      show(product.stars);
      setError(rateError.message);
    }
  };

  const offer = page?.offers?.[0];
  const rated = page ? page.products.filter((product) => product.stars).length : 0;
  const unit = offer ? (offer.each === 1 ? offer.unit.replace(/s$/, '') : offer.unit) : '';

  return (
    <>
      <section className="account-hero">
        <div className="section">
          <SiteHeader openCart={openCart} cartCount={cartCount} secondaryLink={{ href: '/login', label: 'Rewards' }} />
          <div className="account-page-grid">
            <div className="account-page-copy">
              <span className="eyebrow">Rate your order</span>
              <h1>{page?.firstName ? `How was it, ${page.firstName}?` : 'How was your order?'}</h1>
              <p>
                {page ? `Order #${page.orderRef}. ` : ''}Tap the stars for each flavor. Your ratings help us decide what to make next.
                {offer ? ` You'll earn ${offer.each} ${unit} in ${offer.plan} for each one you rate${offer.max ? ` (up to ${offer.max})` : ''}.` : ''}
              </p>
            </div>
            <div className="account-card rate-order-card">
              <h2>Your order</h2>
              {!page && !error ? <p className="account-helper">Loading…</p> : null}
              {page && !page.canRate ? <p className="account-helper">This order can be rated once it's picked up or delivered.</p> : null}
              {page?.canRate ? (
                <div className="account-ratings">
                  {page.products.map((product) => (
                    <div className="account-rating" key={product.key}>
                      <span>{product.label}</span>
                      <span className="account-stars" role="group" aria-label={`Rate ${product.label}`}>
                        {[1, 2, 3, 4, 5].map((stars) => (
                          <button
                            type="button"
                            key={stars}
                            className={stars <= product.stars ? 'is-on' : ''}
                            onClick={() => rate(product, stars)}
                            aria-pressed={stars === product.stars}
                            aria-label={`${stars} star${stars === 1 ? '' : 's'}`}
                          >
                            ★
                          </button>
                        ))}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
              {saved && rated ? (
                <p className="account-success" role="status">
                  Thanks! {rated === page.products.length ? 'Every flavor is rated.' : `${rated} of ${page.products.length} rated.`}
                  {offer ? ' Your rewards are on your account.' : ''}
                </p>
              ) : null}
              {error ? <p className="account-error" role="alert">{error}</p> : null}
              <p className="account-helper">
                <a href="/order">Order again</a> · <a href="/login">See your rewards</a>
              </p>
            </div>
          </div>
        </div>
      </section>
      <Footer />
    </>
  );
}

export default RateOrderPage;
