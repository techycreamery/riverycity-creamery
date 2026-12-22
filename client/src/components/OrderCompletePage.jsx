import React, { useEffect, useRef } from 'react';
import { trackPurchase } from '../lib/siteAnalytics';
import textLogo from '../assets/steel-barrel-lockup.svg';
import Footer from './Footer';
import { getCartItemImage } from './cartImages';
import { isConfirmedOrder, readOrderConfirmation } from '../lib/orderConfirmation';

const currency = (value) => new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD'
}).format(value);

function pickupLabel(value) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
    : 'Contact us to confirm your pickup time.';
}

function OrderCompletePage({ order } = {}) {
  const receipt = isConfirmedOrder(order) ? order : readOrderConfirmation();
  const headingRef = useRef(null);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = receipt ? 'Order complete · Steel Barrel Creamery' : 'Order confirmation · Steel Barrel Creamery';
    headingRef.current?.focus({ preventScroll: true });
    return () => { document.title = previousTitle; };
  }, [receipt?._id]);

  // Reports → Traffic and A/B tests: an order placed (once per order; test orders aren't counted).
  useEffect(() => {
    if (receipt?._id && !receipt.testMode) trackPurchase(receipt);
  }, [receipt?._id]);

  const delivery = receipt?.fulfillmentMethod === 'delivery';
  const reference = receipt?._id.slice(-6).toUpperCase();
  const itemCount = receipt?.items.reduce((sum, item) => sum + Number(item.quantity), 0);

  return (
    <>
      <main className="account-hero order-complete-page">
        <div className="section">
          <div className="checkout-bar">
            <a className="brand" href="/" aria-label="Steel Barrel Creamery home">
              <img className="brand-wordmark brand-lockup" src={textLogo} alt="Steel Barrel Creamery" />
            </a>
            <a className="confirmation-menu-link" href="/order">Back to menu</a>
          </div>

          {!receipt ? (
            <section className="confirmation-empty checkout-section">
              <span className="eyebrow">Order confirmation</span>
              <h1 ref={headingRef} tabIndex={-1}>No order confirmation to show.</h1>
              <p>If you already placed an order, use “Find an order” below or contact us. You don’t need to pay again.</p>
              <a className="button button-primary" href="/order">Browse the menu</a>
              <a href="tel:+14062186410">Questions? Call (406) 218-6410</a>
            </section>
          ) : (
            <>
              <header className="confirmation-hero">
                <span className="confirmation-check" aria-hidden="true">
                  <svg viewBox="0 0 32 32" fill="none"><path d="m8 16 5 5 11-11" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </span>
                <span className="eyebrow">Order complete</span>
                <h1 ref={headingRef} tabIndex={-1}>Your order is confirmed.</h1>
                <p>Thanks{receipt.customer?.firstName ? `, ${receipt.customer.firstName}` : ''}! We’ve received your order. A little happiness is on the way.</p>
                <div className="confirmation-reference">
                  <span>Order reference <strong>#{reference}</strong></span>
                  <span className="confirmation-paid">
                    {receipt.paymentStatus === 'pay-at-pickup' ? 'Saved: payment link coming within the week' : receipt.testMode ? 'Test payment successful' : 'Payment successful'}
                  </span>
                </div>
                {receipt.testMode ? <p className="confirmation-test-note">Test order — no real charge. This is not a live order.</p> : null}
              </header>

              <div className="confirmation-layout">
                <section className="checkout-section confirmation-details">
                  <h2>{delivery ? 'We’ll bring the scoops to you.' : 'See you at the creamery.'}</h2>
                  <dl>
                    <div><dt>Order type</dt><dd>{delivery ? 'Local delivery' : 'Pickup'}</dd></div>
                    <div>
                      <dt>{delivery ? 'Delivery window' : 'Pickup time'}</dt>
                      <dd>{delivery ? receipt.deliveryWindow || 'Contact us to confirm your delivery window.' : pickupLabel(receipt.pickupTime)}</dd>
                    </div>
                    <div>
                      <dt>{delivery ? 'Delivering to' : 'Pickup location'}</dt>
                      <dd>{delivery ? receipt.customer?.address || 'Contact us to confirm your address.' : 'Steel Barrel Creamery · Missoula, MT'}</dd>
                    </div>
                    {receipt.notes ? <div><dt>Your notes</dt><dd>{receipt.notes}</dd></div> : null}
                  </dl>
                  <p className="confirmation-help">{delivery ? 'Keep your order reference handy if you need to contact us.' : 'Give us your name or order reference when you arrive.'}</p>
                  <div className="confirmation-actions">
                    <a className="button button-primary" href="/order">Back to the menu</a>
                    <a className="confirmation-menu-link" href="tel:+14062186410">Questions? Call us</a>
                  </div>
                </section>

                <section className="checkout-section confirmation-summary" aria-label="Order receipt">
                  <div className="order-card-head"><h2>Your scoops & treats</h2><span>{itemCount} {itemCount === 1 ? 'item' : 'items'}</span></div>
                  <ul className="confirmation-items">
                    {receipt.items.map((item, index) => (
                      <li key={`${item.productId || item.name}-${index}`}>
                        <img loading="lazy" decoding="async" src={getCartItemImage({ ...item, id: item.productId })} alt="" />
                        <div className="confirmation-item-copy">
                          <strong>{item.name === 'Prepacked' && item.flavor ? item.flavor : item.name}</strong>
                          {item.flavor && item.name !== 'Prepacked' ? <span>{item.flavor}</span> : null}
                          {item.size ? <span>{item.size}</span> : null}
                          {item.customizations?.prepacked?.glutenFree || item.customizations?.takeHomeScoops?.glutenFreeCookiesAndCream ? <span>Gluten-free option selected</span> : null}
                          {item.customizations?.prepacked?.vegan ? <span>Vegan option selected</span> : null}
                          <span>{item.quantity} × {currency(item.price)}</span>
                        </div>
                        <strong>{currency(item.quantity * item.price)}</strong>
                      </li>
                    ))}
                  </ul>
                  {Number.isFinite(receipt.subtotal) && (receipt.deliveryFee > 0 || receipt.discounts?.length) ? (
                    <div className="order-totals">
                      <div className="order-total-line"><span>Subtotal</span><span>{currency(receipt.subtotal)}</span></div>
                      {receipt.deliveryFee > 0 ? <div className="order-total-line"><span>Delivery</span><span>{currency(receipt.deliveryFee)}</span></div> : null}
                      {(receipt.discounts || []).map((line) => (
                        <div className="order-total-line order-total-discount" key={line.label}><span>{line.label}{receipt.discountCode ? ` (${receipt.discountCode})` : ''}</span><span>-{currency(line.amount)}</span></div>
                      ))}
                    </div>
                  ) : null}
                  <div className="order-total confirmation-total">
                    <span>{receipt.paymentStatus === 'pay-at-pickup' ? 'Amount due (payment link to follow)' : 'Total paid'}</span>
                    <strong>{currency(receipt.paymentStatus === 'pay-at-pickup' ? receipt.total : receipt.amountPaid ?? receipt.total)}</strong>
                  </div>
                  {receipt.paymentMethodLast4 ? <p className="confirmation-payment-method">Paid with {receipt.paymentMethodBrand || 'card'} ending in {receipt.paymentMethodLast4}</p> : null}
                </section>
              </div>
            </>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}

export default OrderCompletePage;
