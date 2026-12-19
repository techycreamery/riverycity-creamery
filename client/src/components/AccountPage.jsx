import React, { useEffect, useRef, useState } from 'react';
import Footer from './Footer';
import SiteHeader from './SiteHeader';
import CommunicationPreferences from './CommunicationPreferences';
import { accountRequest, clearCustomerSession, readCustomerSession, saveCustomerSession } from './customerSession';
import { readOrderEdit, startOrderEdit } from './orderEdit';

function currency(value) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value || 0);
}

const describeLine = (item) => {
  const what = [item.flavor, item.size].filter(Boolean).join(' ');
  return `${item.quantity} x ${item.productId === 'take-home' ? what : what ? `${item.name} (${what})` : item.name}`;
};

// Shrink a photo to a 400px square (cropped from the middle) as a JPEG, so uploads
// are small and every profile photo is the same shape.
async function squarePhoto(file, size = 400) {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("That photo couldn't be opened. Try a JPG or PNG."));
      img.src = url;
    });
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d');
    context.fillStyle = '#faf6ee';
    context.fillRect(0, 0, size, size);
    context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, size, size);
    return await new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("That photo couldn't be prepared."))), 'image/jpeg', 0.85));
  } finally {
    URL.revokeObjectURL(url);
  }
}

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
  const [photoState, setPhotoState] = useState({ busy: false, error: '' });
  const photoInput = useRef(null);

  useEffect(() => {
    if (!session?.token) {
      window.location.assign('/login');
      return;
    }
    accountRequest('/me', { token: session.token })
      .then((payload) => {
        setCustomer(payload.customer);
        setOrders(payload.orders || []);
        setCredit(payload.storeCredit || null);
        setCodes(payload.discountCodes || []);
      })
      .catch((error) => {
        if (error.status === 401) {
          clearCustomerSession();
          window.location.assign('/login');
          return;
        }
        setLoadError(error.message);
      });
  }, [session]);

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

  // Stars for one flavor or product of a completed order; the same star again clears it.
  const rateProduct = async (order, product, stars) => {
    const value = product.stars === stars ? 0 : stars;
    const show = (next) => setOrders((list) => list.map((entry) => (entry.id === order.id ? { ...entry, ratings: entry.ratings.map((item) => (item.key === product.key ? { ...item, stars: next } : item)) } : entry)));
    show(value);
    setRatingError('');
    try {
      await accountRequest(`/orders/${order.id}/rating`, { method: 'POST', token: session.token, body: { productKey: product.key, stars: value } });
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

            <section className="account-card">
              <h2>Rewards</h2>
              <article className="account-list-item">
                <strong>{account?.tier || 'Neighborhood Regular'}</strong>
                <span>{account?.rewardsPoints || 125} points available</span>
                <span>Next reward at 200 points</span>
              </article>
            </section>

            <section className="account-card">
              <h2>Subscriptions</h2>
              {(account?.subscriptions || []).map((subscription) => (
                <article className="account-list-item" key={subscription.name}>
                  <strong>{subscription.name}</strong>
                  <span>{subscription.status}</span>
                </article>
              ))}
            </section>
          </div>
        </div>
      </section>
      <Footer />
    </>
  );
}

export default AccountPage;
