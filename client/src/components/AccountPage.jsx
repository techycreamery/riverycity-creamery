import React, { useEffect, useState } from 'react';
import Footer from './Footer';
import SiteHeader from './SiteHeader';
import CommunicationPreferences from './CommunicationPreferences';
import { accountRequest, clearCustomerSession, readCustomerSession } from './customerSession';
import { readOrderEdit, startOrderEdit } from './orderEdit';

function currency(value) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value || 0);
}

const describeLine = (item) => {
  const what = [item.flavor, item.size].filter(Boolean).join(' ');
  return `${item.quantity} x ${item.productId === 'take-home' ? what : what ? `${item.name} (${what})` : item.name}`;
};

const formatPickup = (value) => {
  const date = new Date(`${value}:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};

function AccountPage({ openCart, cartCount = 0 }) {
  const [session] = useState(readCustomerSession);
  const [customer, setCustomer] = useState(session?.customer || null);
  const [orders, setOrders] = useState([]);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    if (!session?.token) {
      window.location.assign('/login');
      return;
    }
    accountRequest('/me', { token: session.token })
      .then((payload) => {
        setCustomer(payload.customer);
        setOrders(payload.orders || []);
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

          <div className="account-page-copy">
            <span className="eyebrow">Customer Account</span>
            <h1>
              {`${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || 'Your account'}
            </h1>
            <p>{currentUser.email || currentUser.verifiedPhone || currentUser.phone}</p>
          </div>

          <div className="account-dashboard">
            {currentUser.email ? <CommunicationPreferences email={currentUser.email} /> : null}
            <section className="account-card">
              <h2>Your Orders</h2>
              {loadError ? <p className="account-error">{loadError}</p> : null}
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
