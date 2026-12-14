import React, { useEffect, useState } from 'react';
import Footer from './Footer';
import SiteHeader from './SiteHeader';
import CommunicationPreferences from './CommunicationPreferences';
import { accountRequest, clearCustomerSession, readCustomerSession } from './customerSession';

function currency(value) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value || 0);
}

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
              {currentUser.firstName} {currentUser.lastName}
            </h1>
            <p>{currentUser.email}</p>
          </div>

          <div className="account-dashboard">
            <CommunicationPreferences email={currentUser.email} />
            <section className="account-card">
              <h2>Previous Orders</h2>
              {loadError ? <p className="account-error">{loadError}</p> : null}
              {orders.length ? (
                orders.map((order) => (
                  <article className="account-list-item" key={order.reference}>
                    <strong>
                      Order #{order.reference} · {order.status}
                    </strong>
                    <span>{order.items.map((item) => `${item.quantity} x ${[item.flavor, item.size].filter(Boolean).join(' ') || item.name}`).join(', ')}</span>
                    <span>
                      {currency(order.total)}
                      {order.amountDue > 0 && !order.cancelled ? ` · ${currency(order.amountDue)} due` : order.paid ? ' · Paid' : ''}
                    </span>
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
