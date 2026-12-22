import React, { useMemo, useState } from 'react';
import textLogo from '../assets/steel-barrel-lockup.svg';
import { describeChoices, describeItem, partyOrdersCsv, readPartyOrders } from '../lib/partyOrders';

function currency(value) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(value) || 0);
}

// Staff page: the party-night orders saved on this device, with a spreadsheet download.
function PartyOrdersPage() {
  const [orders, setOrders] = useState(() => readPartyOrders());
  const totals = useMemo(() => ({
    count: orders.length,
    due: orders.reduce((sum, order) => sum + Number(order.total || 0), 0)
  }), [orders]);

  const download = () => {
    const blob = new Blob([partyOrdersCsv(orders)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `party-orders-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="account-hero party-orders-page">
      <div className="section">
        <div className="checkout-bar">
          <a className="brand" href="/" aria-label="Steel Barrel Creamery home">
            <img className="brand-wordmark brand-lockup" src={textLogo} alt="Steel Barrel Creamery" />
          </a>
          <a className="confirmation-menu-link" href="/order">Back to menu</a>
        </div>

        <div className="order-page-intro">
          <span className="eyebrow">Ice cream party</span>
          <h1>Orders saved on this device</h1>
          <p>
            {totals.count} order{totals.count === 1 ? '' : 's'} • {currency(totals.due)} to collect by payment link.
            These are also saved on the server.
          </p>
        </div>

        <div className="party-orders-actions">
          <button type="button" className="button button-primary" onClick={download} disabled={!orders.length}>Download spreadsheet (CSV)</button>
          <button type="button" className="button" onClick={() => setOrders(readPartyOrders())}>Refresh</button>
          <button type="button" className="button" onClick={() => window.print()} disabled={!orders.length}>Print</button>
        </div>

        {!orders.length ? <p className="empty-state">No party orders on this device yet.</p> : null}

        <div className="party-orders-list">
          {[...orders].reverse().map((order) => (
            <article className="checkout-section party-order" key={order._id}>
              <header>
                <strong>#{order._id.slice(-6).toUpperCase()} • {order.customer?.firstName} {order.customer?.lastName}</strong>
                <span>{currency(order.total)} due</span>
              </header>
              <p>{order.customer?.phone} • {order.customer?.email}</p>
              <p>Opted in: {describeChoices(order.communication)}</p>
              <p>Pickup: {order.pickupTime ? new Date(order.pickupTime).toLocaleString() : 'not set'}</p>
              <ul>
                {order.items.map((item, index) => <li key={index}>{describeItem(item)}</li>)}
              </ul>
              {order.notes ? <p>Notes: {order.notes}</p> : null}
            </article>
          ))}
        </div>
      </div>
    </main>
  );
}

export default PartyOrdersPage;
