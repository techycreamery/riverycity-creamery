import React, { useEffect, useMemo, useState } from 'react';
import { takeHomeFlavorNames } from '../flavorCatalog';
import { isOutOfStockFlavor } from '../hiddenProducts';
import TimeSlotPicker from '../TimeSlotPicker';
import { currency } from './adminApi';
import { useTakeHomeSizeNames } from '../../lib/takeHomeSizes';

// What staff can ring up. Prices come from the server (/orders/quote), so these
// lists only say what to send. Keep the names in step with the order page.
const PRODUCTS = [
  { id: 'take-home', label: 'Pint / Quart / Half Gallon' },
  { id: 'ice-cream-sandwiches', label: 'Ice Cream Sandwiches (pack of 6)' },
  { id: 'homemade-waffle-cones', label: 'Waffle Cones (pack of 6)' },
  { id: 'ice-cream-cake', label: 'Ice Cream Cake' },
  { id: 'party-box', label: 'Ice Cream Party in a Box' },
  { id: 'custom', label: 'Custom item (you set the price)' }
];
const SANDWICHES = ['Vanilla', 'Chocolate', 'Vanilla and Chocolate', 'Strawberry', 'Cake Batter', 'Strawberry and Cake Batter'];
const CONES = ['Vanilla', 'Chocolate', 'Vanilla and Chocolate', 'Chocolate-Dipped Vanilla', 'Chocolate-Dipped Chocolate', 'Chocolate-Dipped Vanilla and Chocolate'];
const CAKE_SIZES = ['7 Inch Cake', '8 Inch Cake', '9 Inch Cake', '11 Inch Cake', '13 Inch Cake', '15 Inch Cake'];
const CAKE_LAYERS = ['Vanilla', 'Chocolate', 'Strawberry', 'Cake Batter'];
const CAKE_MIDDLES = ['Crushed Oreos', 'Crushed Nilla Waffers', 'Crushed Graham Cracker'];
const SAUCES = ['Fudge', 'Salted Caramel', 'Peanut Butter Sauce', 'Mango Lime Couli', 'Strawberry Compote', 'Blackberry Compote', 'Peach Compote', 'Huckleberry Compote'];
const TOPPINGS = ['Rainbow Sprinkles', 'Chocolate Sprinkles', 'Cookie Crumble', 'Crushed Oreos', 'Peanuts', 'Marshmallows', 'Brownie Bits', 'Honeycomb Dust', 'Brownie Dust', 'Cookie Dust', 'Nut Dust', 'Graham Cracker Dust', 'Peanut Butter Dust', 'Cone Dust'];
const BOXES = { Small: [1, 2], Medium: [2, 4], Large: [3, 6], 'Extra Large': [4, 8] };
const FLAVORS = takeHomeFlavorNames.filter((name) => !isOutOfStockFlavor(name));

let nextKey = 1;
const newLine = (productId = 'take-home') => ({
  key: nextKey++,
  productId,
  quantity: 1,
  flavor: productId === 'take-home' ? FLAVORS[0] : productId === 'ice-cream-sandwiches' ? SANDWICHES[0] : productId === 'homemade-waffle-cones' ? CONES[0] : '',
  size: productId === 'take-home' ? 'Pint' : productId === 'ice-cream-cake' ? CAKE_SIZES[0] : '',
  boxSize: 'Small',
  sauces: [],
  toppings: [],
  cake: { shape: 'Round Cake', topLayer: 'Vanilla', middle: CAKE_MIDDLES[0], bottomLayer: 'Chocolate', extraLayers: 0, sauces: [], message: '' },
  name: '',
  price: ''
});

// The order line the server expects.
function toItem(line) {
  if (line.productId === 'keep') return { ...line.item, quantity: Number(line.quantity) || 1 };
  const base = { productId: line.productId, quantity: Number(line.quantity) || 1 };
  // Options from the order this form doesn't show (gluten free, vegan) stay on the line.
  const kept = line.customizations ? { customizations: line.customizations } : {};
  switch (line.productId) {
    case 'take-home':
      return { ...base, ...kept, name: 'Prepacked', flavor: line.flavor, size: line.size };
    case 'ice-cream-sandwiches':
      return { ...base, ...kept, name: 'Ice Cream Sandwiches', flavor: line.flavor, size: 'Package of 6' };
    case 'homemade-waffle-cones':
      return { ...base, ...kept, name: 'Waffle Cones', flavor: line.flavor, size: 'Pack of 6' };
    case 'ice-cream-cake':
      return {
        ...base,
        name: 'Ice Cream Cake',
        size: line.size,
        cakeBuild: {
          shape: line.cake.shape,
          topLayer: line.cake.topLayer,
          middle: line.cake.middle,
          additionalMiddleLayers: Array.from({ length: Number(line.cake.extraLayers) || 0 }, () => line.cake.middle),
          bottomLayer: line.cake.bottomLayer,
          sauces: line.cake.sauces,
          message: line.cake.message
        }
      };
    case 'party-box':
      return { ...base, name: 'Ice Cream Party in a Box', size: line.boxSize, customizations: { partyBox: { size: line.boxSize, sauces: line.sauces, toppings: line.toppings } } };
    default:
      return { ...base, name: line.name, price: line.price === '' ? NaN : Number(line.price) };
  }
}

// An order's line as a form line. Anything this form can't show exactly (a scoop
// cup, a drink, a website-only option) is kept as it was ordered: staff can change
// how many or remove it, but not its options.
function fromItem(item, sizeNames) {
  const keep = { ...newLine(), productId: 'keep', item, quantity: item.quantity };
  const inList = (list, value) => list.includes(value);
  const allIn = (list, values = []) => values.every((value) => list.includes(value));
  switch (item.productId) {
    case 'take-home':
      return inList(takeHomeFlavorNames, item.flavor) && inList(sizeNames, item.size)
        ? { ...newLine('take-home'), quantity: item.quantity, flavor: item.flavor, size: item.size, customizations: item.customizations }
        : keep;
    case 'ice-cream-sandwiches':
      return inList(SANDWICHES, item.flavor) ? { ...newLine(item.productId), quantity: item.quantity, flavor: item.flavor, customizations: item.customizations } : keep;
    case 'homemade-waffle-cones':
      return inList(CONES, item.flavor) ? { ...newLine(item.productId), quantity: item.quantity, flavor: item.flavor, customizations: item.customizations } : keep;
    case 'ice-cream-cake': {
      const build = item.cakeBuild || {};
      const extra = build.additionalMiddleLayers || [];
      const fits = inList(CAKE_SIZES, item.size) && inList(['Round Cake', 'Sheet Cake'], build.shape) && inList(CAKE_LAYERS, build.topLayer) &&
        inList(CAKE_LAYERS, build.bottomLayer) && inList(CAKE_MIDDLES, build.middle) && extra.every((layer) => layer === build.middle) && allIn(SAUCES, build.sauces);
      return fits
        ? { ...newLine('ice-cream-cake'), quantity: item.quantity, size: item.size, cake: { shape: build.shape, topLayer: build.topLayer, middle: build.middle, bottomLayer: build.bottomLayer, extraLayers: extra.length, sauces: build.sauces || [], message: build.message || '' } }
        : keep;
    }
    case 'party-box': {
      const box = item.customizations?.partyBox || {};
      const size = box.size || item.size;
      return BOXES[size] && allIn(SAUCES, box.sauces) && allIn(TOPPINGS, box.toppings)
        ? { ...newLine('party-box'), quantity: item.quantity, boxSize: size, sauces: box.sauces || [], toppings: box.toppings || [] }
        : keep;
    }
    case 'custom':
      return { ...newLine('custom'), quantity: item.quantity, name: item.name, price: String(item.price) };
    default:
      return keep;
  }
}

function describeKept(item) {
  const parts = [item.name, item.flavor, item.size].filter(Boolean);
  const extras = Object.values(item.customizations || {})
    .flatMap((group) => Object.entries(group || {}))
    .filter(([, value]) => value && (!Array.isArray(value) || value.length))
    .map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(', ') : value === true ? 'yes' : value}`);
  return [parts.join(' · '), extras.join(' · ')].filter(Boolean).join(' — ');
}

// How the customer asked for a change (staff edits). Keys match the server.
const CHANNELS = [
  ['phone', 'Phone call'],
  ['email', 'Email'],
  ['text', 'Text'],
  ['in-person', 'In person'],
  ['chat', 'Website chat'],
  ['staff', 'Our decision']
];
const REFUND_METHODS = [
  ['store-credit', 'Store credit'],
  ['card', 'Back to their card'],
  ['cash', 'Cash'],
  ['check', 'Check'],
  ['venmo', 'Venmo'],
  ['other', 'Other'],
  ['later', 'Settle it later']
];

function staffDiscountOf(order) {
  const line = (order?.discounts || []).find((entry) => String(entry.label || '').startsWith('Staff discount'));
  return line ? { amount: String(line.amount), reason: String(line.label).replace(/^Staff discount:?\s*/, '') } : { amount: '', reason: '' };
}

function Picks({ label, options, value, onChange }) {
  const toggle = (option) => onChange(value.includes(option) ? value.filter((entry) => entry !== option) : [...value, option]);
  return (
    <fieldset className="new-order-picks">
      <legend>{label}</legend>
      {options.map((option) => (
        <label key={option} className={value.includes(option) ? 'is-on' : ''}>
          <input type="checkbox" checked={value.includes(option)} onChange={() => toggle(option)} />
          {option}
        </label>
      ))}
    </fieldset>
  );
}

const nowLocal = () => {
  const date = new Date(Date.now() + 15 * 60000);
  date.setMinutes(Math.ceil(date.getMinutes() / 15) * 15, 0, 0);
  const pad = (number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

// Taking an order that came in by phone or in person.
// editOrder: change an existing order instead (same form, filled in from it).
function NewOrderForm({ request, onClose, onCreated, editOrder = null, canRefund = false }) {
  const editing = Boolean(editOrder);
  const sizeNames = useTakeHomeSizeNames();
  const [source, setSource] = useState('phone');
  const [customer, setCustomer] = useState(() => ({
    firstName: editOrder?.customer?.firstName || '',
    lastName: editOrder?.customer?.lastName || '',
    phone: editOrder?.customer?.phone || '',
    email: editOrder?.customer?.email || '',
    address: editOrder?.customer?.address || ''
  }));
  const [lines, setLines] = useState(() => (editOrder?.items?.length ? editOrder.items.map((item) => fromItem(item, sizeNames)) : [newLine()]));
  const [fulfillmentMethod, setFulfillmentMethod] = useState(editOrder?.fulfillmentMethod || 'pickup');
  const [pickupTime, setPickupTime] = useState(editOrder ? editOrder.pickupTime || '' : nowLocal());
  const [stores, setStores] = useState([]);
  const [storeId, setStoreId] = useState(editOrder?.storeId || '');
  const [outsideHours, setOutsideHours] = useState(false);
  const [deliveryZip, setDeliveryZip] = useState(editOrder?.deliveryZip || '');
  const [deliveryWindow, setDeliveryWindow] = useState(editOrder?.deliveryWindow || '');
  const [windows, setWindows] = useState([]);
  const [waiveDeliveryFee, setWaiveDeliveryFee] = useState(() => (editOrder?.discounts || []).some((line) => line.label === 'Delivery fee waived'));
  const [discountCode, setDiscountCode] = useState(editOrder?.discountCode || '');
  const [staffDiscount, setStaffDiscount] = useState(() => staffDiscountOf(editOrder));
  const [notes, setNotes] = useState(editOrder?.notes || '');
  // Editing: why, how the customer asked, and what happens to the money.
  const [channel, setChannel] = useState('phone');
  const [reason, setReason] = useState('');
  const [refundMethod, setRefundMethod] = useState('store-credit');
  const [payment, setPayment] = useState({ when: 'later', method: 'Cash' });
  const [consent, setConsent] = useState({ orderEmail: false, orderSms: false, marketingEmail: false, marketingSms: false });
  const [quote, setQuote] = useState(null);
  const [quoteError, setQuoteError] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // Returning customers: suggestions appear as the name, phone or email is typed.
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState([]);
  const [picked, setPicked] = useState(() => (editOrder ? { key: 'editing' } : null));
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (picked || dismissed || query.trim().length < 2) {
      setMatches([]);
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const payload = await request(`/orders/customer-search?q=${encodeURIComponent(query.trim())}`);
        if (!cancelled) setMatches(payload.customers || []);
      } catch {
        if (!cancelled) setMatches([]);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, picked, dismissed, request]);

  const pickCustomer = (match) => {
    setCustomer({ firstName: match.firstName, lastName: match.lastName, phone: match.phone, email: match.email, address: match.address || '' });
    if (match.deliveryZip) setDeliveryZip(match.deliveryZip);
    setPicked(match);
    setMatches([]);
  };

  const newCustomer = () => {
    setCustomer({ firstName: '', lastName: '', phone: '', email: '', address: '' });
    setPicked(null);
    setDismissed(false);
    setQuery('');
    setMatches([]);
  };

  useEffect(() => {
    fetch('/api/stores')
      .then((response) => response.json())
      .then((payload) => {
        const list = (payload.stores || []).filter((entry) => entry.pickup);
        setStores(list);
        setStoreId((current) => current || list[0]?.id || '');
      })
      .catch(() => setStores([]));
  }, []);

  useEffect(() => {
    if (fulfillmentMethod !== 'delivery' || windows.length) return;
    fetch('/api/delivery-windows')
      .then((response) => response.json())
      .then((payload) => setWindows(payload.windows || []))
      .catch(() => setWindows([]));
  }, [fulfillmentMethod, windows.length]);

  // In person usually means paying at the counter.
  useEffect(() => {
    setPayment((current) => ({ ...current, when: source === 'in-person' ? 'now' : 'later' }));
  }, [source]);

  const items = useMemo(() => lines.map(toItem), [lines]);
  const pricingBody = useMemo(
    () => ({
      items,
      fulfillmentMethod,
      deliveryZip,
      waiveDeliveryFee,
      discountCode: discountCode.trim(),
      staffDiscount: Number(staffDiscount.amount) > 0 ? { amount: Number(staffDiscount.amount), reason: staffDiscount.reason } : undefined,
      customer: { email: customer.email, phone: customer.phone }
    }),
    [items, fulfillmentMethod, deliveryZip, waiveDeliveryFee, discountCode, staffDiscount, customer.email, customer.phone]
  );

  // Live total from the server, a moment after each change.
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const priced = editing
          ? await request(`/orders/${editOrder._id}/edit/quote`, { method: 'POST', body: { ...pricingBody, fulfillmentMethod, deliveryZip } })
          : await request('/orders/quote', { method: 'POST', body: pricingBody });
        if (!cancelled) {
          setQuote(priced);
          setQuoteError('');
        }
      } catch (quoteFailure) {
        if (!cancelled) {
          setQuote(null);
          setQuoteError(quoteFailure.message);
        }
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [request, pricingBody, editing, editOrder, fulfillmentMethod, deliveryZip]);

  const setLine = (key, changes) => setLines((current) => current.map((line) => (line.key === key ? { ...line, ...changes } : line)));
  const setCake = (line, changes) => setLine(line.key, { cake: { ...line.cake, ...changes } });

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      if (editing) {
        if (!reason.trim()) throw new Error('Add a note saying why the order changed.');
        const money = quote?.money || {};
        const { order } = await request(`/orders/${editOrder._id}/edit`, {
          method: 'POST',
          body: {
            ...pricingBody,
            customer,
            fulfillmentMethod,
            pickupTime: fulfillmentMethod === 'pickup' ? pickupTime : '',
            storeId: fulfillmentMethod === 'pickup' ? storeId : '',
            outsideHours: fulfillmentMethod === 'pickup' && outsideHours,
            deliveryWindow: fulfillmentMethod === 'delivery' ? deliveryWindow : '',
            notes,
            channel,
            reason: reason.trim(),
            refundMethod: money.refundDue > 0 ? refundMethod : undefined,
            payment: money.amountDue > 0 ? payment : undefined,
            expectedTotal: quote?.total
          }
        });
        onCreated(order);
        setSaving(false);
        return;
      }
      const { order } = await request('/orders', {
        method: 'POST',
        body: {
          ...pricingBody,
          source,
          customer,
          pickupTime: fulfillmentMethod === 'pickup' ? pickupTime : '',
          storeId: fulfillmentMethod === 'pickup' ? storeId : '',
          outsideHours: fulfillmentMethod === 'pickup' && outsideHours,
          deliveryWindow: fulfillmentMethod === 'delivery' ? deliveryWindow : '',
          notes,
          payment,
          communicationPreferences: consent
        }
      });
      onCreated(order);
    } catch (saveError) {
      setError(saveError.message);
    }
    setSaving(false);
  };

  const field = (key, label, props = {}) => (
    <label>
      {label}
      <input
        value={customer[key]}
        autoComplete="off"
        onChange={(event) => {
          const next = { ...customer, [key]: event.target.value };
          setCustomer(next);
          // Search on what's being typed; names search on first + last together.
          if (key === 'firstName' || key === 'lastName') setQuery(`${next.firstName} ${next.lastName}`.trim());
          else if (key !== 'address') setQuery(event.target.value);
        }}
        {...props}
      />
    </label>
  );
  const ago = (value) => (value ? new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');

  return (
    <div className="new-order-backdrop" role="dialog" aria-modal="true" aria-label={editing ? 'Change order' : 'New order'}>
      <form className="admin-card admin-form-card new-order" onSubmit={submit}>
        <div className="admin-panel-head">
          <h2>{editing ? `Change order #${editOrder.reference || String(editOrder._id).slice(-6).toUpperCase()}` : 'New order'}</h2>
          <button type="button" className="admin-link-button" onClick={onClose}>
            Close
          </button>
        </div>

        {editing ? null : (
        <div className="admin-segmented" role="group" aria-label="Order came in">
          <button type="button" className={source === 'phone' ? 'is-active' : ''} onClick={() => setSource('phone')}>
            Phone call
          </button>
          <button type="button" className={source === 'in-person' ? 'is-active' : ''} onClick={() => setSource('in-person')}>
            In person
          </button>
        </div>
        )}

        {editing ? (
          <section className="new-order-section new-order-why">
            <h3>Why is it changing?</h3>
            <div className="admin-segmented" role="group" aria-label="How the customer asked">
              {CHANNELS.map(([key, label]) => (
                <button key={key} type="button" className={channel === key ? 'is-active' : ''} onClick={() => setChannel(key)}>
                  {label}
                </button>
              ))}
            </div>
            <label>
              Note (required)
              <textarea rows={2} maxLength={300} value={reason} required onChange={(event) => setReason(event.target.value)} placeholder="Called to add a pint of Strawberry for the party" />
            </label>
          </section>
        ) : null}

        <section className="new-order-section">
          <div className="admin-panel-head">
            <h3>Customer</h3>
            {!editing && (picked || customer.firstName || customer.phone || customer.email) ? (
              <button type="button" className="admin-link-button" onClick={newCustomer}>
                New customer
              </button>
            ) : null}
          </div>
          {editing ? null : picked ? (
            <p className="new-order-picked">
              Returning customer: <strong>{`${picked.firstName} ${picked.lastName}`.trim() || picked.email || picked.phone}</strong>
              {picked.orderCount ? ` · ${picked.orderCount} order${picked.orderCount === 1 ? '' : 's'}, last ${ago(picked.lastOrderAt)}` : ''}
              {picked.hasAccount ? ' · has an account' : ''}
            </p>
          ) : (
            <p className="admin-muted">Start typing a name, phone or email. Past customers show up to pick from.</p>
          )}
          <div className="admin-field-row">
            {field('firstName', 'First name', { required: true, autoFocus: !editing })}
            {field('lastName', 'Last name')}
          </div>
          <div className="admin-field-row">
            {field('phone', 'Phone', { type: 'tel' })}
            {field('email', 'Email', { type: 'email' })}
          </div>
          {matches.length ? (
            <div className="new-order-matches" role="listbox" aria-label="Matching customers">
              {matches.map((match) => (
                <button key={match.key} type="button" role="option" aria-selected="false" onClick={() => pickCustomer(match)}>
                  <strong>{`${match.firstName} ${match.lastName}`.trim() || '(no name)'}</strong>
                  <span>{[match.phone, match.email].filter(Boolean).join(' · ')}</span>
                  <span className="admin-muted">
                    {match.orderCount ? `${match.orderCount} order${match.orderCount === 1 ? '' : 's'} · last ${ago(match.lastOrderAt)}` : 'On the mailing list'}
                    {match.address ? ` · ${match.address}` : ''}
                  </span>
                </button>
              ))}
              <button type="button" className="new-order-matches-none" onClick={() => setDismissed(true)}>
                None of these. It's a new customer.
              </button>
            </div>
          ) : null}
          {payment.when === 'later' && !customer.phone && !customer.email ? <p className="admin-muted">Add a phone or email so you can send the payment link.</p> : null}
        </section>

        <section className="new-order-section">
          <h3>Items</h3>
          {lines.map((line) => (
            <div key={line.key} className="new-order-line">
              <div className="new-order-line-head">
                <select value={line.productId} onChange={(event) => setLines((current) => current.map((entry) => (entry.key === line.key ? { ...newLine(event.target.value), key: line.key } : entry)))} aria-label="Product">
                  {line.productId === 'keep' ? <option value="keep">{line.item.name} (as ordered)</option> : null}
                  {PRODUCTS.map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.label}
                    </option>
                  ))}
                </select>
                <label className="new-order-qty">
                  Qty
                  <input type="number" min="1" max="100" value={line.quantity} onChange={(event) => setLine(line.key, { quantity: event.target.value })} />
                </label>
                <span className="new-order-line-price">{quote?.items?.[lines.indexOf(line)] ? currency(quote.items[lines.indexOf(line)].price * quote.items[lines.indexOf(line)].quantity) : ''}</span>
                {lines.length > 1 ? (
                  <button type="button" className="admin-link-button" onClick={() => setLines((current) => current.filter((entry) => entry.key !== line.key))}>
                    Remove
                  </button>
                ) : null}
              </div>

              {line.productId === 'keep' ? (
                <p className="new-order-kept">
                  {describeKept(line.item)}
                  <span className="admin-muted"> Built on the website. Change how many or remove it; to change its options, pick a product above or add a new item.</span>
                </p>
              ) : null}

              {line.productId === 'take-home' ? (
                <div className="admin-field-row">
                  <label>
                    Flavor
                    <select value={line.flavor} onChange={(event) => setLine(line.key, { flavor: event.target.value })}>
                      {FLAVORS.map((name) => (
                        <option key={name}>{name}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Size
                    <select value={line.size} onChange={(event) => setLine(line.key, { size: event.target.value })}>
                      {sizeNames.map((size) => (
                        <option key={size}>{size}</option>
                      ))}
                    </select>
                  </label>
                </div>
              ) : null}

              {line.productId === 'ice-cream-sandwiches' || line.productId === 'homemade-waffle-cones' ? (
                <label>
                  Pack
                  <select value={line.flavor} onChange={(event) => setLine(line.key, { flavor: event.target.value })}>
                    {(line.productId === 'ice-cream-sandwiches' ? SANDWICHES : CONES).map((name) => (
                      <option key={name} value={name}>
                        {name}
                        {name.includes(' and ') ? ' (3 of each)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              {line.productId === 'ice-cream-cake' ? (
                <>
                  <div className="admin-field-row">
                    <label>
                      Size
                      <select value={line.size} onChange={(event) => setLine(line.key, { size: event.target.value })}>
                        {CAKE_SIZES.map((size) => (
                          <option key={size}>{size}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Shape
                      <select value={line.cake.shape} onChange={(event) => setCake(line, { shape: event.target.value })}>
                        <option>Round Cake</option>
                        <option>Sheet Cake</option>
                      </select>
                    </label>
                  </div>
                  <div className="admin-field-row">
                    <label>
                      Top ice cream
                      <select value={line.cake.topLayer} onChange={(event) => setCake(line, { topLayer: event.target.value })}>
                        {CAKE_LAYERS.map((name) => (
                          <option key={name}>{name}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Middle layer
                      <select value={line.cake.middle} onChange={(event) => setCake(line, { middle: event.target.value })}>
                        {CAKE_MIDDLES.map((name) => (
                          <option key={name}>{name}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Bottom ice cream
                      <select value={line.cake.bottomLayer} onChange={(event) => setCake(line, { bottomLayer: event.target.value })}>
                        {CAKE_LAYERS.map((name) => (
                          <option key={name}>{name}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="admin-field-row">
                    <label>
                      Extra middle layers (+$7 each)
                      <select value={line.cake.extraLayers} onChange={(event) => setCake(line, { extraLayers: Number(event.target.value) })}>
                        {[0, 1, 2, 3, 4].map((count) => (
                          <option key={count} value={count}>
                            {count}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Message on the cake
                      <input value={line.cake.message} maxLength={60} onChange={(event) => setCake(line, { message: event.target.value })} />
                    </label>
                  </div>
                  <Picks label="Sauces" options={SAUCES} value={line.cake.sauces} onChange={(sauces) => setCake(line, { sauces })} />
                </>
              ) : null}

              {line.productId === 'party-box' ? (
                <>
                  <label>
                    Size
                    <select value={line.boxSize} onChange={(event) => setLine(line.key, { boxSize: event.target.value })}>
                      {Object.entries(BOXES).map(([size, [sauces, toppings]]) => (
                        <option key={size} value={size}>
                          {size} ({sauces} sauce{sauces === 1 ? '' : 's'}, {toppings} toppings included)
                        </option>
                      ))}
                    </select>
                  </label>
                  <Picks label={`Sauces (${BOXES[line.boxSize][0]} included, +$8 each extra)`} options={SAUCES} value={line.sauces} onChange={(sauces) => setLine(line.key, { sauces })} />
                  <Picks label={`Toppings (${BOXES[line.boxSize][1]} included, +$7 each extra)`} options={TOPPINGS} value={line.toppings} onChange={(toppings) => setLine(line.key, { toppings })} />
                </>
              ) : null}

              {line.productId === 'custom' ? (
                <div className="admin-field-row">
                  <label>
                    What is it
                    <input value={line.name} onChange={(event) => setLine(line.key, { name: event.target.value })} placeholder="Birthday candles" />
                  </label>
                  <label>
                    Price each ($)
                    <input type="number" min="0" step="0.01" value={line.price} onChange={(event) => setLine(line.key, { price: event.target.value })} />
                  </label>
                </div>
              ) : null}
            </div>
          ))}
          <button type="button" className="admin-button" onClick={() => setLines((current) => [...current, newLine()])}>
            + Add item
          </button>
        </section>

        <section className="new-order-section">
          <h3>Pickup or delivery</h3>
          <div className="admin-segmented" role="group" aria-label="Pickup or delivery">
            <button type="button" className={fulfillmentMethod === 'pickup' ? 'is-active' : ''} onClick={() => setFulfillmentMethod('pickup')}>
              Pickup
            </button>
            <button type="button" className={fulfillmentMethod === 'delivery' ? 'is-active' : ''} onClick={() => setFulfillmentMethod('delivery')}>
              Delivery
            </button>
          </div>
          {fulfillmentMethod === 'pickup' ? (
            <>
              {stores.length > 1 ? (
                <label>
                  Store
                  <select value={storeId} onChange={(event) => setStoreId(event.target.value)}>
                    {stores.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label>
                Pickup time
                <input type="datetime-local" value={pickupTime} onChange={(event) => setPickupTime(event.target.value)} step="900" />
              </label>
              {stores.find((entry) => entry.id === storeId) ? (
                <p className="admin-muted">
                  {stores.find((entry) => entry.id === storeId).hours.map((line) => `${line.days} ${line.hours}`).join(' · ')}
                </p>
              ) : null}
              <label className="admin-inline-check">
                <input type="checkbox" checked={outsideHours} onChange={(event) => setOutsideHours(event.target.checked)} /> Allow a time outside store hours
              </label>
            </>
          ) : (
            <>
              <div className="admin-field-row">
                {field('address', 'Delivery address')}
                <label>
                  ZIP
                  <input value={deliveryZip} onChange={(event) => setDeliveryZip(event.target.value)} inputMode="numeric" maxLength={10} />
                </label>
              </div>
              <label className="admin-inline-check">
                <input type="checkbox" checked={waiveDeliveryFee} onChange={(event) => setWaiveDeliveryFee(event.target.checked)} /> Waive the delivery fee
              </label>
              {windows.length ? (
                <TimeSlotPicker name="staffDeliveryWindow" slots={windows.map((window) => ({ ...window, value: window.label }))} value={deliveryWindow} onChange={setDeliveryWindow} dateLabel="Delivery date" timeLabel="Delivery time" />
              ) : (
                <p className="admin-muted">Loading delivery times...</p>
              )}
            </>
          )}
          <label>
            Order notes
            <textarea rows={2} value={notes} maxLength={500} onChange={(event) => setNotes(event.target.value)} placeholder="Allergies, who's picking up, anything to remember" />
          </label>
        </section>

        <section className="new-order-section">
          <h3>Discounts</h3>
          <div className="admin-field-row">
            <label>
              Discount code
              <input value={discountCode} onChange={(event) => setDiscountCode(event.target.value.toUpperCase())} placeholder="Optional" />
            </label>
            <label>
              Staff discount ($)
              <input type="number" min="0" step="0.01" value={staffDiscount.amount} onChange={(event) => setStaffDiscount({ ...staffDiscount, amount: event.target.value })} placeholder="0.00" />
            </label>
            <label>
              Reason
              <input value={staffDiscount.reason} onChange={(event) => setStaffDiscount({ ...staffDiscount, reason: event.target.value })} placeholder="Regular, make-good..." />
            </label>
          </div>
        </section>

        {editing && quote?.money ? (
          <section className="new-order-section">
            <h3>Money</h3>
            <p className="admin-muted">
              Was {currency(quote.money.oldTotal)}, now {currency(quote.money.newTotal)}. Paid so far {currency(quote.money.paid)}.
            </p>
            {quote.money.amountDue > 0 ? (
              <>
                <p>
                  <strong>{currency(quote.money.amountDue)} more to pay.</strong> Until it's paid the order waits in Awaiting Payment.
                </p>
                <div className="admin-segmented" role="group" aria-label="Payment for the difference">
                  <button type="button" className={payment.when === 'later' ? 'is-active' : ''} onClick={() => setPayment({ ...payment, when: 'later' })}>
                    They'll pay later
                  </button>
                  <button type="button" className={payment.when === 'now' ? 'is-active' : ''} onClick={() => setPayment({ ...payment, when: 'now' })}>
                    Paid now
                  </button>
                </div>
                {payment.when === 'now' ? (
                  <label>
                    Paid by
                    <select value={payment.method} onChange={(event) => setPayment({ ...payment, method: event.target.value })}>
                      <option>Cash</option>
                      <option>Card (in store)</option>
                      <option>Check</option>
                      <option>Venmo</option>
                      <option>Other</option>
                    </select>
                  </label>
                ) : (
                  <p className="admin-muted">After saving, use "Send payment link" on the order.</p>
                )}
              </>
            ) : null}
            {quote.money.refundDue > 0 ? (
              <>
                <p>
                  <strong>{currency(quote.money.refundDue)} to give back.</strong>
                  {quote.money.refundDue < quote.money.cardRefundMinimum ? ` Under ${currency(quote.money.cardRefundMinimum)}, so it goes on as store credit.` : ''}
                </p>
                {quote.money.refundDue >= quote.money.cardRefundMinimum ? (
                  <label>
                    Give it back as
                    <select value={refundMethod} onChange={(event) => setRefundMethod(event.target.value)}>
                      {REFUND_METHODS.filter(([key]) => (key !== 'card' || quote.money.cardRefundAllowed) && (canRefund || ['store-credit', 'later'].includes(key))).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {!canRefund ? <p className="admin-muted">Only a manager or owner can refund money; store credit or settle later is fine.</p> : null}
              </>
            ) : null}
            {!quote.money.amountDue && !quote.money.refundDue ? <p className="admin-muted">Nothing more to pay or give back.</p> : null}
          </section>
        ) : null}

        {editing ? null : (
        <>
        <section className="new-order-section">
          <h3>Payment</h3>
          <div className="admin-segmented" role="group" aria-label="Payment">
            <button type="button" className={payment.when === 'now' ? 'is-active' : ''} onClick={() => setPayment({ ...payment, when: 'now' })}>
              Paid now
            </button>
            <button type="button" className={payment.when === 'later' ? 'is-active' : ''} onClick={() => setPayment({ ...payment, when: 'later' })}>
              Pay later
            </button>
          </div>
          {payment.when === 'now' ? (
            <label>
              Paid by
              <select value={payment.method} onChange={(event) => setPayment({ ...payment, method: event.target.value })}>
                <option>Cash</option>
                <option>Card (in store)</option>
                <option>Check</option>
                <option>Venmo</option>
                <option>Other</option>
              </select>
            </label>
          ) : (
            <p className="admin-muted">After saving, use "Send payment link" on the order, or mark it paid when they pay at pickup.</p>
          )}
        </section>

        <section className="new-order-section">
          <h3>What the customer agreed to</h3>
          <p className="admin-muted">Only tick what they said yes to.</p>
          <div className="new-order-consent">
            {[
              ['orderEmail', 'Email them order updates'],
              ['orderSms', 'Text them order updates'],
              ['marketingEmail', 'Add to the email list'],
              ['marketingSms', 'Marketing texts']
            ].map(([key, label]) => (
              <label key={key} className="admin-inline-check">
                <input type="checkbox" checked={consent[key]} onChange={(event) => setConsent({ ...consent, [key]: event.target.checked })} /> {label}
              </label>
            ))}
          </div>
        </section>
        </>
        )}

        <div className="new-order-total">
          {quote ? (
            <dl>
              <div>
                <dt>Subtotal</dt>
                <dd>{currency(quote.subtotal)}</dd>
              </div>
              {quote.deliveryFee ? (
                <div>
                  <dt>Delivery ({quote.deliveryZip})</dt>
                  <dd>{currency(quote.deliveryFee)}</dd>
                </div>
              ) : null}
              {quote.discounts.map((line) => (
                <div key={line.label}>
                  <dt>{line.label}</dt>
                  <dd>-{currency(line.amount)}</dd>
                </div>
              ))}
              <div className="new-order-grand">
                <dt>Total</dt>
                <dd>{currency(quote.total)}</dd>
              </div>
            </dl>
          ) : (
            <p className="account-error">{quoteError || 'Pricing...'}</p>
          )}
          {error ? <p className="account-error">{error}</p> : null}
          <div className="admin-actions">
            <button type="submit" className="button button-primary" disabled={saving || !quote}>
              {saving ? 'Saving...' : editing ? 'Save changes' : payment.when === 'now' ? `Save paid order${quote ? ` (${currency(quote.total)})` : ''}` : 'Save order'}
            </button>
            <button type="button" className="admin-button" onClick={onClose}>
              Cancel
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export default NewOrderForm;
