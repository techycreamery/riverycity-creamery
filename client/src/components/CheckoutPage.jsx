import React, { useEffect, useMemo, useState } from 'react';
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { loadStripe } from '@stripe/stripe-js';
import textLogo from '../assets/steel-barrel-lockup.svg';
import Footer from './Footer';
import TimeSlotPicker from './TimeSlotPicker';
import { useStores, addressLine } from './storeChoice';
import { getCartItemImage } from './cartImages';
import { savePartyOrderOnDevice } from '../lib/partyOrders';
import { saveOrderConfirmation } from '../lib/orderConfirmation';
import { readCustomerSession, accountRequest } from './customerSession';
import { clearPendingCode, pendingCode } from './checkoutPerks';

const stripePublishableKey = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY || '';
const stripePromise = stripePublishableKey ? loadStripe(stripePublishableKey) : null;

// Signed-in customers send their login, so their store credit can come off the total.
function jsonHeaders() {
  const token = readCustomerSession()?.token;
  return { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

function currency(value) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD'
  }).format(value);
}

function readCart() {
  try {
    return JSON.parse(localStorage.getItem('riverCityCart') || '[]');
  } catch {
    return [];
  }
}

function toDateTimeLocalValue(date) {
  const localDate = new Date(date);
  localDate.setMinutes(localDate.getMinutes() - localDate.getTimezoneOffset());
  return localDate.toISOString().slice(0, 16);
}

// When the ordering server is down or restarting, the reply isn't JSON, and browsers
// report a confusing parse error (Safari: "The string did not match the expected pattern").
async function readJson(response) {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new Error("We can't reach the ordering system right now. Please wait a moment and try again.");
  }
}

function getNextPickupSlot(date = new Date(), leadMinutes = 30, stepMinutes = 15) {
  const next = new Date(date);
  next.setSeconds(0, 0);
  next.setMinutes(next.getMinutes() + leadMinutes);

  const remainder = next.getMinutes() % stepMinutes;
  if (remainder !== 0) {
    next.setMinutes(next.getMinutes() + (stepMinutes - remainder));
  }

  return toDateTimeLocalValue(next);
}

function parseDateTimeLocal(value) {
  if (!value) {
    return null;
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function buildOrderPayload(form, cart, pricing, discountCode) {
  return {
    communicationPreferences: { orderEmail: form.orderEmail, orderSms: form.orderSms, marketingEmail: form.marketingEmail, marketingSms: form.marketingSms },
    termsAccepted: form.agreeTerms === true,
    fulfillmentMethod: form.fulfillmentMethod,
    deliveryZip: form.fulfillmentMethod === 'delivery' ? form.deliveryZip : '',
    discountCode,
    pickupTime: form.pickupTime,
    storeId: form.fulfillmentMethod === 'pickup' ? form.storeId : '',
    deliveryWindow: form.deliveryWindow,
    notes: form.notes,
    customer: {
      firstName: form.firstName,
      lastName: form.lastName,
      fullName: `${form.firstName} ${form.lastName}`.trim(),
      email: form.email,
      phone: form.phone,
      address: form.address
    },
    total: pricing.total,
    items: cart.map(({ id, name, quantity, price, flavor, size, cakeBuild, customizations }) => ({
      productId: id,
      name,
      quantity,
      price,
      flavor,
      size,
      cakeBuild,
      customizations
    }))
  };
}

function CheckoutForm({
  cart,
  form,
  handleChange,
  handleSubmit,
  status,
  deliveryWindows,
  deliveryWindowsStatus,
  pickupTimes,
  pickupTimesStatus,
  pickupStores,
  pickupStore,
  onChooseStore,
  subtotal,
  paymentClientSecret,
  paymentIntentStatus,
  paymentIntentMessage,
  deliveryZipMessage,
  savedAddresses = [],
  savedAddressId = '',
  onPickAddress,
  pricing
}) {
  const partyNight = Boolean(pricing?.partyNight);
  // Typing an address (no saved ones, or "A different address").
  const typing = !savedAddresses.length || !savedAddresses.some((entry) => entry.id === savedAddressId);
  const freeOrder = !partyNight && paymentIntentStatus === 'free';
  const deliveryClosed = pricing ? !pricing.deliveryOpen : false;
  const stripe = useStripe();
  const elements = useElements();
  const [paymentElementReady, setPaymentElementReady] = useState(false);
  const [paymentElementError, setPaymentElementError] = useState('');

  return (
    <form className="order-form checkout-form" onSubmit={(event) => handleSubmit(event, { stripe, elements })}>
      <section className="checkout-section">
        <h2>Customer Information</h2>
        <label>
          First Name
          <input name="firstName" autoComplete="given-name" value={form.firstName} onChange={handleChange} required />
        </label>
        <label>
          Last Name
          <input name="lastName" autoComplete="family-name" value={form.lastName} onChange={handleChange} required />
        </label>
        <label>
          Email
          <input type="email" name="email" autoComplete="email" value={form.email} onChange={handleChange} required />
        </label>
        <label>
          Phone
          <input type="tel" name="phone" autoComplete="tel" value={form.phone} onChange={handleChange} required />
        </label>
      </section>

      <section className="checkout-section">
        <h2>Stay in the loop</h2>
        <h3 className="consent-group-title">Order updates</h3>
        <div className="sms-consent-cards">
          <label className="sms-consent-card">
            <input type="checkbox" name="orderEmail" checked={form.orderEmail} onChange={handleChange} />
            <span>
              <strong>Email me order updates</strong>
              <span>Your order confirmation and pickup or delivery reminders, sent to the email above.</span>
            </span>
          </label>
          <label className="sms-consent-card">
            <input type="checkbox" name="orderSms" checked={form.orderSms} onChange={handleChange} />
            <span>
              <strong>Text me order updates</strong>
              <span>Order confirmations and pickup or delivery reminders from Steel Barrel Creamery, sent to the phone number above. About 2 messages per order.</span>
            </span>
          </label>
        </div>
        <h3 className="consent-group-title">New flavors and offers <span>(optional)</span></h3>
        <div className="sms-consent-cards">
          <label className="sms-consent-card">
            <input type="checkbox" name="marketingEmail" checked={form.marketingEmail} onChange={handleChange} />
            <span>
              <strong>Email me new flavors, offers, and creamery news</strong>
              <span>We’ll send a verification link before subscribing you. Unsubscribe in any marketing email or manage preferences in your account.</span>
            </span>
          </label>
          <label className="sms-consent-card">
            <input type="checkbox" name="marketingSms" checked={form.marketingSms} onChange={handleChange} />
            <span>
              <strong>Text me new flavors and offers</strong>
              <span>Recurring automated marketing texts about new flavors, specials and events from Steel Barrel Creamery, sent to the phone number above. Up to 4 messages per month, never between 9 PM and 8 AM.</span>
            </span>
          </label>
        </div>
        <div className="sms-disclosure">
          <p><strong>Msg &amp; data rates may apply.</strong> Message frequency varies by message type. You are not required to consent as a condition of purchase.</p>
          <p>Reply <strong>STOP</strong> to opt out of any or all messages at any time. Reply <strong>HELP</strong> for help or contact us at <a href="mailto:hello@steelbarrelcreamery.com">hello@steelbarrelcreamery.com</a>.</p>
          <p>For more information, see our <a href="/terms#sms">Terms of Service</a> and <a href="/privacy">Privacy Policy</a>.</p>
        </div>
        <p className="account-helper">Existing opt-outs stay in effect until you change them through a secure link.</p>
      </section>
      <section className="checkout-section">
        <h2>Fulfillment</h2>
        <label>
          Fulfillment Method
          <select name="fulfillmentMethod" value={form.fulfillmentMethod} onChange={handleChange}>
            <option value="pickup">Pickup</option>
            <option value="delivery" disabled={deliveryClosed}>
              {deliveryClosed ? `Local delivery (starts ${pricing.deliveryStartsOn})` : 'Local delivery'}
            </option>
          </select>
          {deliveryClosed ? (
            <span className="checkout-field-note">Delivery starts {pricing.deliveryStartsOn}. Orders are pickup only until then.</span>
          ) : null}
          {partyNight && form.fulfillmentMethod === 'delivery' ? (
            <span className="checkout-field-note">Deliveries start {pricing.deliveryStartsOn}. Pick a delivery window below.</span>
          ) : null}
        </label>
        {form.fulfillmentMethod === 'delivery' ? (
          <>
            {savedAddresses.length ? (
              <fieldset className="store-picker saved-addresses">
                <legend>Deliver to</legend>
                {savedAddresses.map((entry) => (
                  <label key={entry.id} className={`store-option${savedAddressId === entry.id ? ' is-selected' : ''}`}>
                    <input type="radio" name="savedAddress" value={entry.id} checked={savedAddressId === entry.id} onChange={() => onPickAddress(entry)} />
                    <span>
                      <strong>{entry.label || (entry.current ? 'Your address' : 'Saved address')}</strong>
                      <span>{entry.line}</span>
                      {entry.instructions ? <span className="store-option-today">{entry.instructions}</span> : null}
                    </span>
                  </label>
                ))}
                <label className={`store-option${typing ? ' is-selected' : ''}`}>
                  <input type="radio" name="savedAddress" value="" checked={typing} onChange={() => onPickAddress(null)} />
                  <span>
                    <strong>A different address</strong>
                  </span>
                </label>
              </fieldset>
            ) : null}
            {typing ? (
              <label>
                Delivery address
                <input name="address" value={form.address} onChange={handleChange} placeholder="Street address" autoComplete="street-address" required />
              </label>
            ) : null}
          </>
        ) : (
          <div className="delivery-picker">
            {pickupStores.length > 1 ? (
              <fieldset className="store-picker">
                <legend>Pick up from</legend>
                {pickupStores.map((entry) => (
                  <label key={entry.id} className={`store-option${pickupStore?.id === entry.id ? ' is-selected' : ''}`}>
                    <input type="radio" name="storeId" value={entry.id} checked={pickupStore?.id === entry.id} onChange={() => onChooseStore(entry.id)} />
                    <span>
                      <strong>{entry.name}</strong>
                      <span>{addressLine(entry)}</span>
                      <span className="store-option-today">{entry.today}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
            ) : pickupStore ? (
              <p className="store-single">
                Pickup at <strong>{pickupStore.name}</strong>
                {addressLine(pickupStore) ? `, ${addressLine(pickupStore)}` : ''}. {pickupStore.today}.
              </p>
            ) : null}
            {pickupTimesStatus === 'choose' ? <p className="delivery-window-message">Choose a store to see pickup times.</p> : null}
            {pickupTimesStatus === 'loading' ? <p className="delivery-window-message">Loading pickup times...</p> : null}
            {pickupTimesStatus === 'error' ? <p className="delivery-window-message">Unable to load pickup times right now.</p> : null}
            {pickupTimesStatus === 'ready' && !pickupTimes.length ? (
              <p className="delivery-window-message">No pickup times are open right now. Please call us.</p>
            ) : null}
            {pickupTimesStatus === 'ready' ? (
              <TimeSlotPicker
                name="pickupTime"
                slots={pickupTimes}
                value={form.pickupTime}
                onChange={(next) => handleChange({ target: { name: 'pickupTime', value: next, type: 'radio' } })}
                dateLabel="Pickup date"
                timeLabel="Pickup time"
              />
            ) : null}
          </div>
        )}
        {form.fulfillmentMethod === 'delivery' && typing ? (
          <label>
            Delivery ZIP code
            <input
              name="deliveryZip"
              value={form.deliveryZip}
              onChange={handleChange}
              inputMode="numeric"
              autoComplete="postal-code"
              maxLength={10}
              placeholder="59801"
              required
            />
            {deliveryZipMessage ? <span className="checkout-field-error" role="alert">{deliveryZipMessage}</span> : null}
          </label>
        ) : form.fulfillmentMethod === 'delivery' && deliveryZipMessage ? (
          <span className="checkout-field-error" role="alert">{deliveryZipMessage}</span>
        ) : null}
        {form.fulfillmentMethod === 'delivery' ? (
          <div className="delivery-picker">
            {deliveryWindowsStatus === 'loading' ? (
              <p className="delivery-window-message">Loading delivery times...</p>
            ) : null}
            {deliveryWindowsStatus === 'error' ? (
              <p className="delivery-window-message">Unable to load delivery times right now.</p>
            ) : null}
            {deliveryWindowsStatus === 'ready' && !deliveryWindows.length ? (
              <p className="delivery-window-message">No delivery times are open right now. Choose pickup or call us.</p>
            ) : null}
            {deliveryWindowsStatus === 'ready' ? (
              <TimeSlotPicker
                name="deliveryWindow"
                slots={deliveryWindows.map((window) => ({ ...window, value: window.label }))}
                value={form.deliveryWindow}
                onChange={(next) => handleChange({ target: { name: 'deliveryWindow', value: next, type: 'radio' } })}
                dateLabel="Delivery date"
                timeLabel="Delivery time"
              />
            ) : null}
          </div>
        ) : null}
        <label>
          Notes
          <textarea
            name="notes"
            value={form.notes}
            onChange={handleChange}
            rows="4"
            placeholder="Flavor requests, cake message, allergy notes, etc."
          />
        </label>
      </section>

      <section className="checkout-section">
        <h2>Payment</h2>
        {partyNight ? (
          <div className="party-payment-note">
            <strong>Ice cream party tonight</strong>
            <p>Have tonight's party code? Enter it under Discount code for 25% off tonight's orders.</p>
            <p>No card needed. Tap Save Order and then we will send you a payment link within the week.</p>
          </div>
        ) : null}
        {freeOrder ? (
          <div className="party-payment-note">
            <strong>Nothing to pay</strong>
            <p>{pricing?.storeCredit?.applied > 0 ? 'Your store credit covers your whole order' : pricing?.discountCode ? `${pricing.discountCode} covers your whole order` : 'Your order total is $0'}, so no card is needed. Tap Place Order to finish.</p>
          </div>
        ) : null}
        {!partyNight && !freeOrder && !stripePublishableKey ? (
          <p className="order-message order-message-error">
            Stripe publishable key is missing. Add `VITE_STRIPE_PUBLISHABLE_KEY` to enable checkout.
          </p>
        ) : null}
        {paymentIntentStatus === 'loading' ? (
          <p className="delivery-window-message">Loading secure payment form...</p>
        ) : null}
        {paymentIntentStatus === 'error' ? (
          <p className="order-message order-message-error">{paymentIntentMessage}</p>
        ) : null}
        {paymentClientSecret ? (
          <>
            {stripePublishableKey.startsWith('pk_test_') ? (
              <p className="delivery-window-message">Test mode — no real charges. Use a Stripe test card, not a real card.</p>
            ) : null}
            <div className="stripe-payment-shell">
              <PaymentElement
                options={{
                  // Apple Pay (Safari on iPhone, iPad, Mac) and Google Pay (Chrome)
                  // show up when the device has them set up and the site's domain
                  // is registered with Stripe.
                  wallets: { applePay: 'auto', googlePay: 'auto' },
                  layout: { type: 'tabs', defaultCollapsed: false }
                }}
                onReady={() => {
                  setPaymentElementReady(true);
                  setPaymentElementError('');
                }}
                onLoadError={() => {
                  setPaymentElementReady(false);
                  setPaymentElementError('The secure payment form could not load. Refresh the page and check your connection to Stripe.');
                }}
              />
            </div>
            {paymentElementError ? (
              <p className="order-message order-message-error" role="alert">{paymentElementError}</p>
            ) : null}
            <p className="delivery-window-message">Card details are encrypted and processed by Stripe.</p>
          </>
        ) : null}
      </section>

      <label className="communication-choice terms-agreement">
        <input type="checkbox" name="agreeTerms" checked={form.agreeTerms} onChange={handleChange} required />
        <span>
          I have read and agree to the <a href="/terms" target="_blank" rel="noreferrer">Terms of Service</a> and{' '}
          <a href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.
        </span>
      </label>

      <button
        type="submit"
        className="button button-primary"
        disabled={
          !form.agreeTerms ||
          (partyNight || freeOrder
            ? !cart.length || paymentIntentStatus === 'loading' || status.type === 'loading'
            : !cart.length || !paymentClientSecret || !stripe || !elements || !paymentElementReady || paymentIntentStatus === 'loading' || status.type === 'loading')
        }
      >
        {status.type === 'loading'
          ? partyNight ? 'Saving Order...' : freeOrder ? 'Placing Order...' : 'Processing Payment...'
          : partyNight ? `Save Order${pricing ? ` ${currency(pricing.total)}` : ''}` : freeOrder ? 'Place Order ($0.00)' : 'Pay & Submit Order'}
      </button>

      {status.type !== 'idle' ? (
        <p className={`order-message order-message-${status.type}`}>{status.message}</p>
      ) : null}
    </form>
  );
}

function CheckoutPage({ onOrderComplete }) {
  const [cart, setCart] = useState(() => readCart());
  const itemCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  // Signed in: start with their name, email and phone.
  const [signedIn] = useState(() => readCustomerSession()?.customer || null);
  const [form, setForm] = useState({
    firstName: signedIn?.firstName || '',
    lastName: signedIn?.lastName || '',
    email: signedIn?.email || '',
    phone: signedIn?.phone || signedIn?.verifiedPhone || '',
    fulfillmentMethod: 'pickup',
    address: '',
    deliveryZip: '',
    pickupTime: '',
    deliveryWindow: '',
    notes: '',
    storeId: '',
    orderEmail: true,
    orderSms: false,
    marketingEmail: false,
    marketingSms: false,
    agreeTerms: false,
  });
  const [status, setStatus] = useState({ type: 'idle', message: '' });
  const [paymentClientSecret, setPaymentClientSecret] = useState('');
  const [paymentIntentStatus, setPaymentIntentStatus] = useState('idle');
  const [paymentIntentMessage, setPaymentIntentMessage] = useState('');
  const [deliveryWindows, setDeliveryWindows] = useState([]);
  const [deliveryWindowsStatus, setDeliveryWindowsStatus] = useState('idle');
  const [pickupTimeMin, setPickupTimeMin] = useState(() => getNextPickupSlot());
  // Server-priced totals: subtotal, delivery fee, discount lines and total.
  const [pricing, setPricing] = useState(null);
  const [deliveryZipMessage, setDeliveryZipMessage] = useState('');
  // Signed in: their saved delivery addresses to pick from.
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [savedAddressId, setSavedAddressId] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [appliedCode, setAppliedCode] = useState('');
  const [codeEmail, setCodeEmail] = useState('');
  const [codePhone, setCodePhone] = useState('');
  // Store credit comes off automatically for signed-in customers; they can turn it off.
  const [useCredit, setUseCredit] = useState(true);
  const [codeMessage, setCodeMessage] = useState({ type: 'idle', text: '' });
  const [pickupTimes, setPickupTimes] = useState([]);
  const { pickupStores, store: pickupStore, storeId, choose: chooseStore } = useStores();
  const [pickupTimesStatus, setPickupTimesStatus] = useState('idle');

  const subtotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.price * item.quantity, 0),
    [cart]
  );

  useEffect(() => {
    const syncCart = () => setCart(readCart());
    window.addEventListener('storage', syncCart);
    window.addEventListener('river-city-cart-updated', syncCart);

    return () => {
      window.removeEventListener('storage', syncCart);
      window.removeEventListener('river-city-cart-updated', syncCart);
    };
  }, []);

  const zipDigits = form.deliveryZip.trim();
  const zipReady = /^\d{5}(-\d{4})?$/.test(zipDigits);
  const isDelivery = form.fulfillmentMethod === 'delivery';

  useEffect(() => {
    if (!cart.length) {
      setPaymentClientSecret('');
      setPaymentIntentStatus('idle');
      setPaymentIntentMessage('');
      setPricing(null);
      return;
    }

    let cancelled = false;
    const cartItems = cart.map(({ id, name, quantity, price, flavor, size, cakeBuild, customizations }) => ({
      productId: id,
      name,
      quantity,
      price,
      flavor,
      size,
      cakeBuild,
      customizations
    }));
    const orderShape = {
      items: cartItems,
      fulfillmentMethod: form.fulfillmentMethod,
      deliveryZip: isDelivery && zipReady ? zipDigits : '',
      discountCode: appliedCode,
      customer: { email: codeEmail, phone: codePhone },
      useStoreCredit: useCredit
    };

    async function priceAndPrepare() {
      setPaymentIntentStatus('loading');
      setPaymentIntentMessage('');

      try {
        // Prices, delivery fee and discounts come from the server. A cart saved before a
        // price change is updated to the current prices first, so the total shown is what's charged.
        const pricingResponse = await fetch('/api/payments/price-cart', {
          method: 'POST',
          headers: jsonHeaders(),
          body: JSON.stringify(orderShape)
        });
        const priced = await readJson(pricingResponse);
        if (cancelled) return;

        if (!pricingResponse.ok) {
          if (priced.code === 'DISCOUNT_CODE') {
            // Drop the code and price again without it.
            setCodeMessage({ type: 'error', text: priced.error });
            setAppliedCode('');
            return;
          }
          if (priced.code === 'DELIVERY_CLOSED') {
            // Delivery isn't open yet; switch the order to pickup and price again.
            setForm((current) => ({ ...current, fulfillmentMethod: 'pickup', address: '', deliveryWindow: '', deliveryZip: '' }));
            return;
          }
          if (priced.code === 'DELIVERY_ZIP') {
            setDeliveryZipMessage(priced.error);
            setPricing(null);
            setPaymentClientSecret('');
            setPaymentIntentStatus('idle');
            return;
          }
          throw new Error(priced.error || 'Unable to price your cart.');
        }

        setDeliveryZipMessage('');
        if (appliedCode) {
          setCodeMessage({ type: 'success', text: `${priced.discountCode} applied.` });
        }

        const repriced = cart.some((item, index) => Math.round(item.price * 100) !== Math.round(priced.items[index].price * 100));
        if (repriced) {
          const nextCart = cart.map((item, index) => ({ ...item, price: priced.items[index].price }));
          localStorage.setItem('riverCityCart', JSON.stringify(nextCart));
          window.dispatchEvent(new Event('river-city-cart-updated'));
          return;
        }

        setPricing(priced);

        if (priced.partyNight) {
          // Party night: no card. The order is saved when the customer taps Pay.
          setPaymentClientSecret('');
          setPaymentIntentStatus('party');
          return;
        }

        if (Math.round(Number(priced.amountDue ?? priced.total) * 100) === 0 && !priced.needsDeliveryZip) {
          // A discount or store credit covers everything: nothing to charge, so no card form.
          setPaymentClientSecret('');
          setPaymentIntentStatus('free');
          return;
        }

        if (!stripePublishableKey) {
          setPaymentClientSecret('');
          setPaymentIntentStatus('error');
          setPaymentIntentMessage('Stripe publishable key is missing.');
          return;
        }

        if (priced.needsDeliveryZip) {
          // Payment waits until the delivery fee is known.
          setPaymentClientSecret('');
          setPaymentIntentStatus('idle');
          return;
        }

        const response = await fetch('/api/payments/create-intent', {
          method: 'POST',
          headers: jsonHeaders(),
          body: JSON.stringify({ ...orderShape, source: 'web', total: priced.total })
        });

        const payload = await readJson(response);

        if (!response.ok) {
          throw new Error(payload.error || 'Unable to initialize payment.');
        }

        if (!cancelled) {
          setPaymentClientSecret(payload.clientSecret || '');
          setPaymentIntentStatus('ready');
        }
      } catch (error) {
        if (!cancelled) {
          setPaymentClientSecret('');
          setPaymentIntentStatus('error');
          setPaymentIntentMessage(error.message || 'Unable to initialize payment.');
        }
      }
    }

    // A short pause so typing a ZIP or switching options doesn't start a payment each keystroke.
    const timer = window.setTimeout(priceAndPrepare, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [cart, form.fulfillmentMethod, isDelivery, zipReady, zipDigits, appliedCode, codeEmail, codePhone, useCredit]);

  // A code picked with "Use code" on the account page.
  useEffect(() => {
    const code = pendingCode();
    if (!code) return;
    clearPendingCode();
    setCodeInput(code);
    setCodeEmail(form.email.trim());
    setCodePhone(form.phone.trim());
    setCodeMessage({ type: 'loading', text: 'Checking code...' });
    setAppliedCode(code);
    // Only once, when checkout opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isDelivery && zipDigits && !zipReady) {
      setDeliveryZipMessage('Enter a 5-digit ZIP code.');
    } else if (!zipDigits || !isDelivery) {
      setDeliveryZipMessage('');
    }
  }, [isDelivery, zipDigits, zipReady]);

  const applyCode = (event) => {
    event.preventDefault();
    const next = codeInput.trim().toUpperCase();
    if (!next) {
      setCodeMessage({ type: 'error', text: 'Enter a code.' });
      return;
    }
    setCodeMessage({ type: 'loading', text: 'Checking code...' });
    setCodeEmail(form.email.trim());
    setCodePhone(form.phone.trim());
    setAppliedCode(next);
  };

  // A code can belong to certain people, so it's checked again if they change who's ordering.
  useEffect(() => {
    if (!appliedCode) return undefined;
    const email = form.email.trim();
    const phone = form.phone.trim();
    const timer = setTimeout(() => {
      if (email !== codeEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) setCodeEmail(email);
      if (phone !== codePhone && phone.replace(/\D/g, '').length >= 10) setCodePhone(phone);
    }, 800);
    return () => clearTimeout(timer);
  }, [appliedCode, form.email, form.phone, codeEmail, codePhone]);

  const removeCode = () => {
    setAppliedCode('');
    setCodeInput('');
    setCodeMessage({ type: 'idle', text: '' });
  };

  useEffect(() => {
    let cancelled = false;

    async function loadPickupTimes() {
      if (!storeId) {
        setPickupTimes([]);
        setPickupTimesStatus(pickupStores.length > 1 ? 'choose' : 'loading');
        return;
      }
      setPickupTimesStatus('loading');
      try {
        const response = await fetch(`/api/delivery-windows/pickup?store=${encodeURIComponent(storeId)}`);
        const payload = await readJson(response);
        if (!response.ok) throw new Error(payload.error || 'Unable to load pickup times.');
        if (!cancelled) {
          const times = payload.times || [];
          setPickupTimes(times);
          setPickupTimesStatus('ready');
          // A time picked at another store may not exist at this one.
          setForm((current) => ({
            ...current,
            storeId,
            pickupTime: times.some((slot) => slot.value === current.pickupTime) ? current.pickupTime : ''
          }));
        }
      } catch {
        if (!cancelled) setPickupTimesStatus('error');
      }
    }

    loadPickupTimes();
    // Refresh every 10 minutes so times that have passed drop off.
    const timer = window.setInterval(loadPickupTimes, 600000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [storeId, pickupStores.length]);

  useEffect(() => {
    let cancelled = false;

    async function loadDeliveryWindows() {
      setDeliveryWindowsStatus('loading');

      try {
        const response = await fetch('/api/delivery-windows');
        const payload = await readJson(response);

        if (!response.ok) {
          throw new Error(payload.error || 'Unable to load delivery windows.');
        }

        if (!cancelled) {
          setDeliveryWindows(payload.windows || []);
          setDeliveryWindowsStatus('ready');
        }
      } catch (error) {
        if (!cancelled) {
          setDeliveryWindowsStatus('error');
        }
      }
    }

    loadDeliveryWindows();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const syncPickupWindow = () => {
      const nextMin = getNextPickupSlot();
      setPickupTimeMin(nextMin);

      setForm((current) => {
        if (current.fulfillmentMethod !== 'pickup') {
          return current;
        }

        const selectedPickup = parseDateTimeLocal(current.pickupTime);
        const minimumPickup = parseDateTimeLocal(nextMin);

        if (!selectedPickup || !minimumPickup || selectedPickup >= minimumPickup) {
          return current;
        }

        // The chosen time is now too soon; make the customer choose again.
        return {
          ...current,
          pickupTime: ''
        };
      });
    };

    syncPickupWindow();
    const intervalId = window.setInterval(syncPickupWindow, 60000);

    return () => window.clearInterval(intervalId);
  }, []);

  const handleChange = (event) => {
    const { name, value } = event.target;

    if (name === 'fulfillmentMethod') {
      const nextPickupTime =
        value === 'pickup'
          ? (() => {
              const selectedPickup = parseDateTimeLocal(form.pickupTime);
              const minimumPickup = parseDateTimeLocal(pickupTimeMin);
              return selectedPickup && minimumPickup && selectedPickup >= minimumPickup
                ? form.pickupTime
                : '';
            })()
          : '';

      setForm((current) => ({
        ...current,
        fulfillmentMethod: value,
        address: value === 'delivery' ? current.address : '',
        deliveryZip: value === 'delivery' ? current.deliveryZip : '',
        deliveryWindow: value === 'delivery' ? current.deliveryWindow : '',
        pickupTime: nextPickupTime
      }));
      return;
    }

    setForm((current) => ({ ...current, [name]: event.target.type === 'checkbox' ? event.target.checked : value }));
  };

  // Picking a saved address fills in the street (with the unit) and ZIP; its
  // delivery notes go into the order notes if those are empty.
  const pickAddress = (entry) => {
    setSavedAddressId(entry ? entry.id : 'other');
    setForm((current) =>
      entry
        ? { ...current, address: [entry.street, entry.unit].filter(Boolean).join(', '), deliveryZip: entry.zip || '', notes: current.notes || entry.instructions || '' }
        : { ...current, address: '', deliveryZip: '' }
    );
  };

  useEffect(() => {
    const token = readCustomerSession()?.token;
    if (!token) return undefined;
    let cancelled = false;
    accountRequest('/addresses', { token })
      .then((payload) => {
        if (!cancelled) setSavedAddresses((payload.addresses || []).filter((entry) => entry.street));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Delivery starts with the saved address they picked, or their current one.
  useEffect(() => {
    if (form.fulfillmentMethod !== 'delivery' || savedAddressId === 'other' || form.address || !savedAddresses.length) return;
    pickAddress(savedAddresses.find((entry) => entry.id === savedAddressId) || savedAddresses.find((entry) => entry.current) || savedAddresses[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.fulfillmentMethod, form.address, savedAddresses]);

  // Party night: save the order without a card, keep a copy on this device, show the receipt.
  const submitPartyOrder = async () => {
    if (form.fulfillmentMethod === 'pickup' && !parseDateTimeLocal(form.pickupTime)) {
      setStatus({ type: 'error', message: 'Choose a pickup time.' });
      return;
    }
    if (form.fulfillmentMethod === 'delivery' && !zipReady) {
      setStatus({ type: 'error', message: 'Enter your delivery ZIP code.' });
      return;
    }
    if (form.fulfillmentMethod === 'delivery' && !form.deliveryWindow) {
      setStatus({ type: 'error', message: 'Choose a delivery window.' });
      return;
    }

    setStatus({ type: 'loading', message: 'Saving your order...' });
    try {
      const response = await fetch('/api/orders/party', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildOrderPayload(form, cart, pricing, pricing.discountCode || ''))
      });
      const payload = await readJson(response);
      if (!response.ok) {
        throw new Error(payload.error || 'Unable to save your order.');
      }

      savePartyOrderOnDevice(payload);
      const receipt = saveOrderConfirmation(payload);
      localStorage.setItem('riverCityCart', '[]');
      window.dispatchEvent(new Event('river-city-cart-updated'));
      setCart([]);
      onOrderComplete(receipt);
    } catch (error) {
      setStatus({ type: 'error', message: error.message || 'There was a problem saving your order.' });
    }
  };

  const handleSubmit = async (event, paymentContext) => {
    event.preventDefault();

    if (!cart.length) {
      setStatus({ type: 'error', message: 'Your cart is empty.' });
      return;
    }

    if (!form.agreeTerms) {
      setStatus({ type: 'error', message: 'Please agree to the Terms of Service and Privacy Policy.' });
      return;
    }

    if (form.fulfillmentMethod === 'delivery' && !zipReady) {
      setStatus({ type: 'error', message: 'Enter your delivery ZIP code.' });
      return;
    }

    if (pricing?.partyNight) {
      await submitPartyOrder();
      return;
    }

    const freeOrder = paymentIntentStatus === 'free';

    if (!freeOrder && (!paymentClientSecret || !pricing)) {
      setStatus({ type: 'error', message: 'Secure payment is still loading. Try again in a moment.' });
      return;
    }

    if (form.fulfillmentMethod === 'pickup') {
      const selectedPickup = parseDateTimeLocal(form.pickupTime);
      const minimumPickup = parseDateTimeLocal(pickupTimeMin);

      if (!selectedPickup || !minimumPickup || selectedPickup < minimumPickup) {
        setStatus({
          type: 'error',
          message: 'Choose a valid pickup time at least 30 minutes from now.'
        });
        return;
      }

      // Check the time against the store's hours before the card is charged.
      try {
        const response = await fetch('/api/stores/check-pickup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ storeId: form.storeId, pickupTime: form.pickupTime })
        });
        const payload = await readJson(response);
        if (!response.ok) {
          setStatus({ type: 'error', message: payload.error || 'Choose another pickup time.' });
          return;
        }
      } catch {
        setStatus({ type: 'error', message: "We couldn't check the pickup time. Please try again." });
        return;
      }
    }

    if (freeOrder) {
      if (form.fulfillmentMethod === 'delivery' && !form.deliveryWindow) {
        setStatus({ type: 'error', message: 'Choose a delivery window.' });
        return;
      }
      setStatus({ type: 'loading', message: 'Placing your order...' });
      try {
        const response = await fetch('/api/payments/free-order', {
          method: 'POST',
          headers: jsonHeaders(),
          body: JSON.stringify({ ...buildOrderPayload(form, cart, pricing, pricing.discountCode || ''), useStoreCredit: useCredit })
        });
        const payload = await readJson(response);
        if (!response.ok) {
          throw new Error(payload.error || 'Unable to place your order.');
        }
        const receipt = saveOrderConfirmation(payload);
        localStorage.setItem('riverCityCart', '[]');
        window.dispatchEvent(new Event('river-city-cart-updated'));
        setCart([]);
        onOrderComplete(receipt);
      } catch (error) {
        setStatus({ type: 'error', message: error.message || 'There was a problem placing your order.' });
      }
      return;
    }

    setStatus({ type: 'loading', message: 'Submitting your order...' });

    try {
      const { stripe, elements } = paymentContext || {};

      if (!stripe || !elements) {
        throw new Error('Stripe payment form is not ready yet.');
      }

      const paymentResult = await stripe.confirmPayment({
        elements,
        redirect: 'if_required',
        confirmParams: {
          payment_method_data: {
            billing_details: {
              name: `${form.firstName} ${form.lastName}`.trim(),
              email: form.email,
              phone: form.phone
            }
          }
        }
      });

      if (paymentResult.error) {
        throw new Error(paymentResult.error.message || 'Payment could not be completed.');
      }

      if (paymentResult.paymentIntent?.status !== 'succeeded') {
        throw new Error('Payment was not completed. Please try again.');
      }

      const orderPayload = buildOrderPayload(form, cart, pricing, pricing.discountCode || '');
      const response = await fetch('/api/payments/confirm-order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          ...orderPayload,
          paymentIntentId: paymentResult.paymentIntent.id
        })
      });

      const payload = await readJson(response);

      if (!response.ok) {
        throw new Error(payload.error || payload.message || 'Unable to place order.');
      }

      const receipt = saveOrderConfirmation(payload, {
        testMode: stripePublishableKey.startsWith('pk_test_')
      });
      window.dispatchEvent(new Event('river-city-cart-updated'));
      setCart([]);
      onOrderComplete(receipt);
    } catch (error) {
      setStatus({
        type: 'error',
        message: error.message || 'There was a problem placing your order.'
      });
    }
  };

  return (
    <>
      <section className="account-hero">
        <div className="section">
          <div className="checkout-bar">
            <a className="brand" href="/" aria-label="Steel Barrel Creamery home">
              <img className="brand-wordmark brand-lockup" src={textLogo} alt="Steel Barrel Creamery" />
            </a>
            <div className="checkout-links">
              <a href="/order">Back to Order</a>
            </div>
          </div>

          <div className="order-page-intro">
            <span className="eyebrow">Checkout</span>
            <h1>Complete your order.</h1>
            <p>Enter customer details, choose fulfillment, and finish payment in one place.</p>
          </div>

          <div className="checkout-layout">
            {/* Stripe hooks need a provider even while payment is loading or unavailable. */}
            <Elements
              key={paymentClientSecret || 'payment-pending'}
              stripe={paymentClientSecret ? stripePromise : null}
              options={paymentClientSecret ? { clientSecret: paymentClientSecret } : undefined}
            >
              <CheckoutForm
                cart={cart}
                form={form}
                handleChange={handleChange}
                handleSubmit={handleSubmit}
                status={status}
                deliveryWindows={deliveryWindows}
                deliveryWindowsStatus={deliveryWindowsStatus}
                pickupTimes={pickupTimes}
                pickupStores={pickupStores}
                pickupStore={pickupStore}
                onChooseStore={chooseStore}
                pickupTimesStatus={pickupTimesStatus}
                paymentClientSecret={paymentClientSecret}
                paymentIntentStatus={paymentIntentStatus}
                paymentIntentMessage={paymentIntentMessage}
                deliveryZipMessage={deliveryZipMessage}
                savedAddresses={savedAddresses}
                savedAddressId={savedAddressId}
                onPickAddress={pickAddress}
                pricing={pricing}
              />
            </Elements>

            <aside className="order-panel">
              <div className="order-card">
                <div className="order-card-head">
                  <h3>Order Summary</h3>
                  <span>{itemCount} {itemCount === 1 ? 'item' : 'items'}</span>
                </div>

                <div className="cart-list">
                  {cart.length ? (
                    cart.map((item) => (
                      <div className="cart-item" key={item.cartId}>
                        <div className="checkout-cart-item-main">
                          <img loading="lazy" decoding="async" className="checkout-cart-item-image" src={getCartItemImage(item)} alt={item.name} />
                          <div>
                            <strong>{item.name === 'Prepacked' && item.flavor ? item.flavor : item.name}</strong>
                            {item.size ? <p className="cart-meta">Size: {item.size}</p> : null}
                            {item.flavor && item.name !== 'Prepacked' ? <p className="cart-meta">Flavor: {item.flavor}</p> : null}
                            {item.customizations?.prepacked?.glutenFree || item.customizations?.takeHomeScoops?.glutenFreeCookiesAndCream ? <p className="cart-meta">Gluten-free option selected</p> : null}
                            {item.customizations?.prepacked?.vegan ? <p className="cart-meta">Vegan option selected</p> : null}
                            <p>{item.quantity} x {currency(item.price)}</p>
                          </div>
                        </div>
                        <strong>{currency(item.price * item.quantity)}</strong>
                      </div>
                    ))
                  ) : (
                    <p className="empty-state">Your cart is empty.</p>
                  )}
                </div>

                <form className="discount-code-form" onSubmit={applyCode}>
                  <label htmlFor="discount-code">Discount or friend’s code</label>
                  {appliedCode && codeMessage.type === 'success' ? (
                    <div className="discount-code-applied">
                      <span>{appliedCode}</span>
                      <button type="button" className="discount-code-remove" onClick={removeCode}>Remove</button>
                    </div>
                  ) : (
                    <div className="discount-code-row">
                      <input
                        id="discount-code"
                        value={codeInput}
                        onChange={(event) => setCodeInput(event.target.value)}
                        autoComplete="off"
                        autoCapitalize="characters"
                        placeholder="Enter code"
                      />
                      <button type="submit" className="button" disabled={!cart.length || codeMessage.type === 'loading'}>Apply</button>
                    </div>
                  )}
                  {appliedCode && codeMessage.type === 'success' && pricing?.fromFriend ? (
                    <p className="discount-code-message" role="status">Your friend earns a reward when your order is completed.</p>
                  ) : null}
                  {codeMessage.text && !(appliedCode && codeMessage.type === 'success') ? (
                    <p className={`discount-code-message discount-code-message-${codeMessage.type}`} role="status">{codeMessage.text}</p>
                  ) : null}
                </form>

                <div className="order-totals">
                  <div className="order-total-line">
                    <span>Subtotal</span>
                    <span>{currency(pricing?.subtotal ?? subtotal)}</span>
                  </div>
                  {isDelivery ? (
                    <div className="order-total-line">
                      <span>Delivery{pricing?.deliveryZip ? ` (${pricing.deliveryZip})` : ''}</span>
                      <span>{pricing && !pricing.needsDeliveryZip && zipReady ? currency(pricing.deliveryFee) : 'Enter ZIP'}</span>
                    </div>
                  ) : null}
                  {(pricing?.discounts || []).map((line) => (
                    <div className="order-total-line order-total-discount" key={line.label}>
                      <span>{line.label}</span>
                      <span>-{currency(line.amount)}</span>
                    </div>
                  ))}
                  <div className="order-total">
                    <span>Total</span>
                    <strong>{currency(pricing?.total ?? subtotal)}</strong>
                  </div>
                  {pricing?.storeCredit?.available > 0 && !pricing.partyNight ? (
                    <div className="checkout-credit">
                      <label className="communication-choice">
                        <input type="checkbox" checked={useCredit} onChange={(event) => setUseCredit(event.target.checked)} />
                        <span>Use my store credit ({currency(pricing.storeCredit.available)} available)</span>
                      </label>
                      {pricing.storeCredit.applied > 0 ? (
                        <>
                          <div className="order-total-line order-total-discount">
                            <span>Store credit</span>
                            <span>-{currency(pricing.storeCredit.applied)}</span>
                          </div>
                          <div className="order-total">
                            <span>Due today</span>
                            <strong>{currency(pricing.amountDue)}</strong>
                          </div>
                        </>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
            </aside>
          </div>
        </div>
      </section>
      <Footer />
    </>
  );
}

export default CheckoutPage;
