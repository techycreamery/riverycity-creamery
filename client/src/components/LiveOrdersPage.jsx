import React, { useCallback, useEffect, useState } from 'react';
import textLogo from '../assets/steel-barrel-lockup.svg';
import { describeChoices } from '../lib/partyOrders';
import { emailShortcut } from '../lib/manualEmail';

function currency(value) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(value) || 0);
}

function readToken() {
  try {
    return JSON.parse(localStorage.getItem('riverCityAdminSession') || 'null')?.token || '';
  } catch {
    return '';
  }
}

function time(value) {
  return value ? new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
}

// Staff page: every party order the server has saved, from any device, refreshed every 10 seconds.
function LiveOrdersPage() {
  const [token] = useState(readToken);
  const [orders, setOrders] = useState([]);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/party-orders', { headers: { Authorization: `Bearer ${token}` } });
      const payload = await response.json();
      if (response.status === 401) throw new Error('Your admin login has expired. Log in again.');
      if (!response.ok) throw new Error(payload.error || 'Could not load orders.');
      setOrders(payload.orders || []);
      setError('');
      setUpdatedAt(new Date());
    } catch (loadError) {
      setError(loadError.message || 'Could not reach the server. Is it running?');
    }
  }, [token]);

  useEffect(() => {
    if (!token) return undefined;
    load();
    const timer = window.setInterval(load, 10000);
    return () => window.clearInterval(timer);
  }, [load, token]);

  const total = orders.reduce((sum, order) => sum + Number(order.total || 0), 0);

  return (
    <main className="account-hero live-orders-page">
      <div className="section">
        <div className="checkout-bar">
          <a className="brand" href="/" aria-label="Steel Barrel Creamery home">
            <img className="brand-wordmark brand-lockup" src={textLogo} alt="Steel Barrel Creamery" />
          </a>
          <a className="confirmation-menu-link" href="/order">Back to menu</a>
        </div>

        <div className="order-page-intro">
          <span className="eyebrow">Ice cream party</span>
          <h1>Orders coming in</h1>
          {token ? (
            <p>
              <strong>{orders.length}</strong> order{orders.length === 1 ? '' : 's'} • <strong>{currency(total)}</strong> to collect
              {updatedAt ? ` • updated ${time(updatedAt)}` : ''}
            </p>
          ) : null}
        </div>

        {!token ? (
          <p className="order-message order-message-error">
            Log in first: <a href="/admin/login">admin login</a>, then come back to this page.
          </p>
        ) : null}
        {error ? (
          <p className="order-message order-message-error" role="alert">
            {error} {error.includes('login') ? <a href="/admin/login">Log in</a> : null}
          </p>
        ) : null}

        {token && !orders.length && !error ? <p className="empty-state">No orders yet. This page checks every 10 seconds.</p> : null}

        {orders.length ? (
          <div className="live-orders-table-wrap">
            <table className="live-orders-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Name</th>
                  <th>Contact</th>
                  <th>Amount</th>
                  <th>Address / pickup</th>
                  <th>Opted in</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order._id}>
                    <td>{time(order.createdAt)}<br /><span className="live-orders-ref">#{order.reference}</span></td>
                    <td>{order.customer.firstName} {order.customer.lastName}</td>
                    <td>
                      {order.customer.phone ? <a href={`tel:${order.customer.phone}`}>{order.customer.phone}</a> : null}
                      <br />
                      {order.customer.email ? <a href={emailShortcut(order.customer.email)}>{order.customer.email}</a> : null}
                    </td>
                    <td><strong>{currency(order.total)}</strong><br /><span className="live-orders-ref">{order.paymentStatus === 'pay-at-pickup' ? 'Send payment link' : order.paymentStatus}</span></td>
                    <td>
                      {order.fulfillmentMethod === 'delivery'
                        ? order.customer.address || 'Delivery (no address)'
                        : `Pickup${order.pickupTime ? ` ${new Date(order.pickupTime).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}`}
                    </td>
                    <td>{describeChoices(order.communication)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </main>
  );
}

export default LiveOrdersPage;
