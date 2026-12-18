import React, { useEffect, useMemo, useState } from 'react';
import Footer from './Footer';
import SiteHeader from './SiteHeader';
import { accountRequest, clearCustomerSession, readCustomerSession } from './customerSession';
import { endOrderEdit, orderItemsFromCart, readOrderEdit } from './orderEdit';

function currency(value) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value || 0);
}

function readCart() {
  try {
    return JSON.parse(localStorage.getItem('riverCityCart') || '[]');
  } catch {
    return [];
  }
}

const describe = (item) => {
  const what = [item.flavor, item.size].filter(Boolean).join(' ');
  if (item.productId === 'take-home') return what;
  return what ? `${item.name} (${what})` : item.name;
};

// Reviewing and saving changes to a placed order. The changed items come from the
// cart; the server prices them and says what's left to pay or what comes back.
function OrderEditPage({ openCart, cartCount = 0 }) {
  const [session] = useState(readCustomerSession);
  const [editing] = useState(readOrderEdit);
  const [cart, setCart] = useState(readCart);
  const [quote, setQuote] = useState(null);
  const [error, setError] = useState('');
  const [notes, setNotes] = useState(editing?.notes || '');
  const [reason, setReason] = useState('');
  const [pay, setPay] = useState('now');
  const [refundMethod, setRefundMethod] = useState('store-credit');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => {
    if (!session?.token) window.location.assign('/login');
  }, [session]);

  useEffect(() => {
    const sync = () => setCart(readCart());
    window.addEventListener('river-city-cart-updated', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('river-city-cart-updated', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const items = useMemo(() => orderItemsFromCart(cart), [cart]);

  useEffect(() => {
    if (!session?.token || !editing || done) return undefined;
    if (!items.length) {
      setQuote(null);
      setError('');
      return undefined;
    }
    let cancelled = false;
    accountRequest(`/orders/${editing.id}/edit/quote`, { method: 'POST', token: session.token, body: { items } })
      .then((payload) => {
        if (cancelled) return;
        setQuote(payload.quote);
        setError('');
      })
      .catch((quoteError) => {
        if (cancelled) return;
        if (quoteError.status === 401) {
          clearCustomerSession();
          window.location.assign('/login');
          return;
        }
        setQuote(null);
        setError(quoteError.message);
      });
    return () => {
      cancelled = true;
    };
  }, [session, editing, items, done]);

  const money = quote?.money;

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const result = await accountRequest(`/orders/${editing.id}/edit`, {
        method: 'POST',
        token: session.token,
        body: {
          items,
          notes,
          reason,
          expectedTotal: quote.total,
          pay: money.amountDue > 0 ? pay : undefined,
          refundMethod: money.refundDue > 0 ? (money.cardRefundAllowed ? refundMethod : 'store-credit') : undefined
        }
      });
      endOrderEdit();
      if (result.payUrl) {
        window.location.assign(result.payUrl);
        return;
      }
      setDone(result);
    } catch (saveError) {
      setError(saveError.message);
    }
    setSaving(false);
  };

  const stop = () => {
    endOrderEdit();
    window.location.assign('/account');
  };

  let body;
  if (done) {
    const { order, money: settled, refundMethod: method, linkSent } = done;
    body = (
      <section className="account-card order-edit-card">
        <h2>Order #{order.reference} is updated</h2>
        <p>New total: <strong>{currency(order.total)}</strong></p>
        {settled.refundDue > 0 ? (
          <p>
            {currency(settled.refundDue)} {method === 'card' ? 'is going back to your card. It can take 5 to 10 days to show up.' : 'is on your account as store credit, for your next order.'}
          </p>
        ) : null}
        {order.amountDue > 0 ? (
          <p>
            There's {currency(order.amountDue)} left to pay. We'll start making your order once it's paid.
            {linkSent ? ' We emailed you a link to pay.' : ''}
          </p>
        ) : null}
        <div className="account-order-actions">
          {order.payLink ? (
            <a className="button button-primary" href={order.payLink}>
              Pay {currency(order.amountDue)}
            </a>
          ) : null}
          <a className="button button-secondary" href="/account">
            Back to your orders
          </a>
        </div>
      </section>
    );
  } else if (!editing) {
    body = (
      <section className="account-card order-edit-card">
        <h2>Nothing to review</h2>
        <p>Choose "Change order" on one of your orders to change it.</p>
        <a className="button button-primary" href="/account">
          Your orders
        </a>
      </section>
    );
  } else {
    body = (
      <section className="account-card order-edit-card">
        <h2>Review changes to order #{editing.reference}</h2>
        {!items.length ? (
          <p className="account-error">Your order needs at least one item. To cancel the whole order, please call the creamery.</p>
        ) : null}
        {quote ? (
          <>
            <ul className="order-edit-lines">
              {quote.items.map((item, index) => (
                <li key={`${item.productId}-${index}`}>
                  <span>
                    {item.quantity} x {describe(item)}
                    {item.cakeBuild?.message ? <em> "{item.cakeBuild.message}"</em> : null}
                  </span>
                  <span>{currency(item.price * item.quantity)}</span>
                </li>
              ))}
            </ul>
            <dl className="order-edit-totals">
              <div>
                <dt>Subtotal</dt>
                <dd>{currency(quote.subtotal)}</dd>
              </div>
              {quote.deliveryFee ? (
                <div>
                  <dt>Delivery</dt>
                  <dd>{currency(quote.deliveryFee)}</dd>
                </div>
              ) : null}
              {quote.discounts.map((line) => (
                <div key={line.label}>
                  <dt>{line.label}</dt>
                  <dd>-{currency(line.amount)}</dd>
                </div>
              ))}
              <div className="order-edit-grand">
                <dt>New total</dt>
                <dd>{currency(quote.total)}</dd>
              </div>
              <div className="order-edit-was">
                <dt>Was</dt>
                <dd>{currency(money.oldTotal)}</dd>
              </div>
            </dl>

            {money.amountDue > 0 ? (
              <fieldset className="order-edit-money">
                <legend>
                  {money.paid > 0 ? `You've paid ${currency(money.paid)}. ` : ''}
                  There's {currency(money.amountDue)} {money.paid > 0 ? 'more ' : ''}to pay.
                </legend>
                <p className="account-helper">We'll start making your order once it's paid.</p>
                <label className="order-edit-choice">
                  <input type="radio" name="pay" checked={pay === 'now'} onChange={() => setPay('now')} />
                  <span>Pay now with a card</span>
                </label>
                <label className="order-edit-choice">
                  <input type="radio" name="pay" checked={pay === 'link'} onChange={() => setPay('link')} />
                  <span>Pay later. We'll email you a link, and it's on your account page.</span>
                </label>
              </fieldset>
            ) : null}

            {money.refundDue > 0 ? (
              <fieldset className="order-edit-money">
                <legend>You'll get {currency(money.refundDue)} back.</legend>
                {money.cardRefundAllowed ? (
                  <>
                    <label className="order-edit-choice">
                      <input type="radio" name="refund" checked={refundMethod === 'store-credit'} onChange={() => setRefundMethod('store-credit')} />
                      <span>Store credit for your next order</span>
                    </label>
                    <label className="order-edit-choice">
                      <input type="radio" name="refund" checked={refundMethod === 'card'} onChange={() => setRefundMethod('card')} />
                      <span>Back to your card (5 to 10 days)</span>
                    </label>
                  </>
                ) : (
                  <p className="account-helper">
                    It goes on your account as store credit for your next order
                    {money.refundDue < money.cardRefundMinimum ? ` (amounts under ${currency(money.cardRefundMinimum)} are always store credit)` : ''}.
                  </p>
                )}
              </fieldset>
            ) : null}

            {!money.amountDue && !money.refundDue ? <p className="account-helper">The price stays the same.</p> : null}
          </>
        ) : items.length && !error ? (
          <p className="account-helper">Working out the new total...</p>
        ) : null}

        <label>
          Order notes
          <textarea rows={2} maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Allergies, who's picking up, anything to remember" />
        </label>
        <label>
          Anything we should know about the change? (optional)
          <input value={reason} maxLength={300} onChange={(event) => setReason(event.target.value)} placeholder="More people coming, changed my mind..." />
        </label>

        {error ? <p className="account-error">{error}</p> : null}
        <div className="account-order-actions">
          <button type="button" className="button button-primary" disabled={!quote || saving || !items.length} onClick={save}>
            {saving
              ? 'Saving...'
              : money?.amountDue > 0 && pay === 'now'
                ? `Save and pay ${currency(money.amountDue)}`
                : 'Save changes'}
          </button>
          <button type="button" className="button button-secondary" onClick={() => openCart && openCart()}>
            Keep changing
          </button>
          <button type="button" className="clear-cart-button" onClick={stop}>
            Stop changing
          </button>
        </div>
      </section>
    );
  }

  return (
    <>
      <section className="account-hero">
        <div className="section">
          <SiteHeader openCart={openCart} cartCount={cartCount} />
          <div className="account-dashboard order-edit-page">{body}</div>
        </div>
      </section>
      <Footer />
    </>
  );
}

export default OrderEditPage;
