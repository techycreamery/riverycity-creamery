import React, { useEffect, useRef, useState } from 'react';
import ReferralCode from './ReferralCode';
import Footer from './Footer';
import SiteHeader from './SiteHeader';
import CommunicationPreferences from './CommunicationPreferences';
import { accountRequest, clearCustomerSession, readCustomerSession, saveCustomerSession } from './customerSession';
import { readOrderEdit, startOrderEdit } from './orderEdit';
import { squarePhoto } from '../lib/squarePhoto';

function currency(value) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value || 0);
}

const describeLine = (item) => {
  const what = [item.flavor, item.size].filter(Boolean).join(' ');
  return `${item.quantity} x ${item.productId === 'take-home' ? what : what ? `${item.name} (${what})` : item.name}`;
};

function initialsOf(person) {
  const letters = `${(person.firstName || '').trim()[0] || ''}${(person.lastName || '').trim()[0] || ''}`;
  return letters.toUpperCase() || (person.email || '?')[0].toUpperCase();
}

const shortDate = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const formatPickup = (value) => {
  const date = new Date(`${value}:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};

function AccountPage({ openCart, cartCount = 0 }) {
  const [session] = useState(readCustomerSession);
  const [customer, setCustomer] = useState(session?.customer || null);
  const [orders, setOrders] = useState([]);
  const [ratingError, setRatingError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [credit, setCredit] = useState(null);
  const [codes, setCodes] = useState([]);
  const [rewards, setRewards] = useState([]);
  const [referral, setReferral] = useState(null);
  const [rewardState, setRewardState] = useState({ busy: '', note: '', error: '' });
  const [photoState, setPhotoState] = useState({ busy: false, error: '' });
  const photoInput = useRef(null);

  useEffect(() => {
    if (!session?.token) {
      window.location.assign(`/login${window.location.hash === '#rewards' ? '#rewards' : ''}`);
      return;
    }
    accountRequest('/me', { token: session.token })
      .then((payload) => {
        setCustomer(payload.customer);
        setOrders(payload.orders || []);
        setCredit(payload.storeCredit || null);
        setCodes(payload.discountCodes || []);
        setRewards(payload.rewards || []);
        setReferral(payload.referral || null);
      })
      .catch((error) => {
        if (error.status === 401) {
          clearCustomerSession();
          window.location.assign(`/login${window.location.hash === '#rewards' ? '#rewards' : ''}`);
          return;
        }
        setLoadError(error.message);
      });
  }, [session]);

  // Emails about rewards open /account#rewards; go there once the account has loaded.
  useEffect(() => {
    if (!customer || window.location.hash !== '#rewards') return undefined;
    const go = () => document.getElementById('rewards')?.scrollIntoView({ behavior: 'instant' });
    go();
    // Again once photos and the rest of the page have settled, unless they've started scrolling.
    const timer = setTimeout(go, 700);
    const stop = () => clearTimeout(timer);
    window.addEventListener('wheel', stop, { once: true, passive: true });
    window.addEventListener('touchstart', stop, { once: true, passive: true });
    return () => {
      stop();
      window.removeEventListener('wheel', stop);
      window.removeEventListener('touchstart', stop);
    };
  }, [Boolean(customer)]);

  if (!session?.token || !customer) {
    return null;
  }

  const editing = readOrderEdit();
  // The order's items go in the cart, where any of them can be changed with the
  // same builders as when ordering; the cart then offers "Review changes".
  const editOrder = (order) => {
    if (editing?.id !== order.id) startOrderEdit(order);
    if (openCart) openCart();
  };

  // Keep the saved login's copy of the customer in step (name, photo).
  const showCustomer = (next) => {
    setCustomer(next);
    const saved = readCustomerSession();
    if (saved?.token) saveCustomerSession({ ...saved, customer: next });
  };

  const uploadPhoto = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPhotoState({ busy: true, error: '' });
    try {
      const photo = await squarePhoto(file);
      const response = await fetch('/api/account/photo', {
        method: 'POST',
        headers: { 'Content-Type': 'image/jpeg', Authorization: `Bearer ${session.token}` },
        body: photo
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "We couldn't save that photo. Please try again.");
      showCustomer(payload.customer);
      setPhotoState({ busy: false, error: '' });
    } catch (error) {
      setPhotoState({ busy: false, error: error.message });
    }
  };

  // Choosing a reward the customer picks (not one given automatically).
  const redeem = async (plan, level) => {
    if (!window.confirm(`Use ${level.cost} ${plan.unit} for ${level.title}?`)) return;
    setRewardState({ busy: level.id, note: '', error: '' });
    try {
      const payload = await accountRequest(`/rewards/${plan.planId}/redeem`, { method: 'POST', token: session.token, body: { levelId: level.id } });
      setRewards(payload.rewards || []);
      setCredit(payload.storeCredit || null);
      setCodes(payload.discountCodes || []);
      setRewardState({ busy: '', note: payload.reward.code ? `${payload.reward.title}! Your code is ${payload.reward.code}. It's saved under Discount codes and works at checkout.` : `${payload.reward.title} added to your account.`, error: '' });
    } catch (error) {
      setRewardState({ busy: '', note: '', error: error.message });
    }
  };

  // After rating, the account's points may have changed.
  const refreshRewards = () =>
    accountRequest('/me', { token: session.token })
      .then((payload) => {
        setRewards(payload.rewards || []);
        setCredit(payload.storeCredit || null);
        setCodes(payload.discountCodes || []);
      })
      .catch(() => {});

  // Stars for one flavor or product of a completed order; the same star again clears it.
  const rateProduct = async (order, product, stars) => {
    const value = product.stars === stars ? 0 : stars;
    const show = (next) => setOrders((list) => list.map((entry) => (entry.id === order.id ? { ...entry, ratings: entry.ratings.map((item) => (item.key === product.key ? { ...item, stars: next } : item)) } : entry)));
    show(value);
    setRatingError('');
    try {
      await accountRequest(`/orders/${order.id}/rating`, { method: 'POST', token: session.token, body: { productKey: product.key, stars: value } });
      if (value && !product.stars && rewards.length) refreshRewards();
    } catch (error) {
      show(product.stars);
      setRatingError(error.message);
    }
  };

  const removePhoto = async () => {
    setPhotoState({ busy: true, error: '' });
    try {
      const payload = await accountRequest('/photo', { method: 'DELETE', token: session.token });
      showCustomer(payload.customer);
      setPhotoState({ busy: false, error: '' });
    } catch (error) {
      setPhotoState({ busy: false, error: error.message });
    }
  };

  const currentUser = customer;
  const account = null;

  const logout = () => {
    clearCustomerSession();
    window.location.assign('/');
  };

  return (
    <>
      <section className="account-hero">
        <div className="section">
          <SiteHeader
            openCart={openCart}
            cartCount={cartCount}
            secondaryAction={{ label: 'Logout', onClick: logout }}
          />

          <div className="account-page-copy account-profile">
            <div className="account-photo">
              {currentUser.photoUrl ? (
                <img src={currentUser.photoUrl} alt="Your profile photo" />
              ) : (
                <span aria-hidden="true">{initialsOf(currentUser)}</span>
              )}
            </div>
            <div className="account-profile-text">
              <span className="eyebrow">Customer Account</span>
              <h1>
                {`${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || 'Your account'}
              </h1>
              <p>{currentUser.email || currentUser.verifiedPhone || currentUser.phone}</p>
              <div className="account-photo-actions">
                <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" hidden onChange={uploadPhoto} />
                <button type="button" className="button button-secondary" disabled={photoState.busy} onClick={() => photoInput.current?.click()}>
                  {photoState.busy ? 'Saving...' : currentUser.photoUrl ? 'Change photo' : 'Add a photo'}
                </button>
                {currentUser.photoUrl && !photoState.busy ? (
                  <button type="button" className="account-photo-remove" onClick={removePhoto}>Remove</button>
                ) : null}
              </div>
              {photoState.error ? <p className="account-error" role="alert">{photoState.error}</p> : null}
            </div>
          </div>

          <div className="account-dashboard">
            {currentUser.email ? <CommunicationPreferences email={currentUser.email} /> : null}
            <section className="account-card account-perks">
              <h2>Store Credit</h2>
              <p className="account-credit-balance">{currency(credit?.balance || 0)}</p>
              {credit?.balance > 0 ? (
                <>
                  <p className="account-helper">It comes off your total at checkout automatically while you're signed in.</p>
                  <a className="button button-primary" href="/order">Order now</a>
                </>
              ) : (
                <p className="account-helper">Credit from refunds or changed orders shows up here.</p>
              )}
              {credit?.history?.length ? (
                <ul className="account-credit-history">
                  {credit.history.map((entry) => (
                    <li key={`${entry.at}-${entry.amount}-${entry.reason}`}>
                      <span>{shortDate(entry.at)} · {entry.reason || (entry.amount > 0 ? 'Credit added' : 'Credit used')}</span>
                      <strong className={entry.amount > 0 ? 'is-added' : ''}>{entry.amount > 0 ? '+' : '-'}{currency(Math.abs(entry.amount))}</strong>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>

            <section className="account-card account-perks">
              <h2>Your Discount Codes</h2>
              {codes.length ? (
                codes.map((code) => (
                  <article className="account-list-item account-code" key={code.code}>
                    <strong className="account-code-name">{code.code}</strong>
                    <span>{code.offers.join(' + ')}</span>
                    {code.description ? <span>{code.description}</span> : null}
                    <span className="account-order-note">
                      {[
                        code.minSubtotal ? `On orders of ${currency(code.minSubtotal)} or more` : '',
                        code.endsAt ? `Ends ${shortDate(code.endsAt)}` : '',
                        code.usesLeft !== null && code.usesLeft !== undefined ? `${code.usesLeft} use${code.usesLeft === 1 ? '' : 's'} left` : ''
                      ].filter(Boolean).join(' · ')}
                    </span>
                    <div className="account-order-actions">
                      <a className="button button-secondary" href={`/order?code=${encodeURIComponent(code.code)}`}>Use code</a>
                    </div>
                  </article>
                ))
              ) : (
                <p className="account-helper">Codes sent just to you will show up here.</p>
              )}
            </section>
            <section className="account-card">
              <h2>Your Orders</h2>
              {loadError ? <p className="account-error">{loadError}</p> : null}
              {ratingError ? <p className="account-error" role="alert">{ratingError}</p> : null}
              {orders.length ? (
                orders.map((order) => (
                  <article className="account-list-item account-order" key={order.id}>
                    <strong>
                      Order #{order.reference} · {order.status}
                    </strong>
                    <span>{order.items.map(describeLine).join(', ')}</span>
                    {order.fulfillmentMethod === 'delivery' ? (order.deliveryWindow ? <span>Delivery {order.deliveryWindow}</span> : null) : order.pickupTime ? <span>Pickup {formatPickup(order.pickupTime)}{order.storeName ? ` · ${order.storeName}` : ''}</span> : null}
                    <span>
                      {currency(order.total)}
                      {order.amountDue > 0 && !order.cancelled ? ` · ${currency(order.amountDue)} due` : order.paid ? ' · Paid' : ''}
                      {order.refunded > 0 ? ` · ${currency(order.refunded)} refunded` : ''}
                    </span>
                    {order.amountDue > 0 && !order.cancelled ? <span className="account-order-note">We'll start making it once it's paid.</span> : null}
                    {order.canRate && order.ratings?.length ? (
                      <div className="account-ratings">
                        <span className="account-ratings-title">How was it?</span>
                        {order.ratings.map((product) => (
                          <div className="account-rating" key={product.key}>
                            <span>{product.label}</span>
                            <span className="account-stars" role="group" aria-label={`Rate ${product.label}`}>
                              {[1, 2, 3, 4, 5].map((stars) => (
                                <button
                                  type="button"
                                  key={stars}
                                  className={stars <= product.stars ? 'is-on' : ''}
                                  onClick={() => rateProduct(order, product, stars)}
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
                    <div className="account-order-actions">
                      {order.payLink ? (
                        <a className="button button-primary" href={order.payLink}>
                          Pay {currency(order.amountDue)}
                        </a>
                      ) : null}
                      {order.canEdit ? (
                        <button type="button" className="button button-secondary" onClick={() => editOrder(order)}>
                          {editing?.id === order.id ? 'Keep changing' : 'Change order'}
                        </button>
                      ) : !order.cancelled && order.status !== 'Completed' ? (
                        <span className="account-order-note">We've started making this one. Call us to change it.</span>
                      ) : null}
                    </div>
                  </article>
                ))
              ) : (
                <p className="account-helper">No saved orders yet. Place an order to see it here.</p>
              )}
            </section>

            <section className="account-card" id="rewards">
              <h2>Rewards</h2>
              <ReferralCode referral={referral} />
              {!rewards.length ? <p className="account-helper">No rewards running right now. Check back soon!</p> : null}
              {rewards.map((plan) => {
                const top = plan.next?.cost || plan.levels.at(-1)?.cost || 1;
                return (
                  <article className="account-list-item account-reward" key={plan.planId}>
                    <strong>{plan.name}</strong>
                    {plan.description ? <span>{plan.description}</span> : null}
                    <span className="account-reward-balance">
                      {plan.balance} {plan.unit}
                      {plan.next ? ` · ${plan.next.toGo} more for ${plan.next.title}` : ''}
                    </span>
                    {plan.next ? (
                      <span className="account-reward-bar" aria-hidden="true">
                        <span style={{ width: `${Math.min(100, Math.max(0, (plan.balance / top) * 100))}%` }} />
                      </span>
                    ) : null}
                    <ul className="account-reward-levels">
                      {plan.levels.map((level) => (
                        <li key={level.id}>
                          <span>
                            <strong>{level.cost} {plan.unit}</strong> · {level.title}
                            {level.auto ? ' (given automatically)' : ''}
                          </span>
                          {level.canRedeem ? (
                            <button type="button" className="button button-secondary" disabled={rewardState.busy === level.id} onClick={() => redeem(plan, level)}>
                              Use it
                            </button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                    <details>
                      <summary>How to earn</summary>
                      <ul>
                        {plan.ways.map((way) => <li key={way}>{way}</li>)}
                        {plan.multipliers.map((way) => <li key={way}>{way}</li>)}
                      </ul>
                    </details>
                    {plan.rewards.length ? (
                      <span className="account-helper">Earned: {plan.rewards.map((reward) => `${reward.title}${reward.code ? ` (code ${reward.code})` : ''}`).join(' · ')}</span>
                    ) : null}
                  </article>
                );
              })}
              {rewardState.note ? <p className="account-success">{rewardState.note}</p> : null}
              {rewardState.error ? <p className="account-error" role="alert">{rewardState.error}</p> : null}
            </section>

            {account?.subscriptions?.length ? <section className="account-card">
              <h2>Subscriptions</h2>
              {account.subscriptions.map((subscription) => (
                <article className="account-list-item" key={subscription.name}>
                  <strong>{subscription.name}</strong>
                  <span>{subscription.status}</span>
                </article>
              ))}
            </section> : null}
          </div>
        </div>
      </section>
      <Footer />
    </>
  );
}

export default AccountPage;
