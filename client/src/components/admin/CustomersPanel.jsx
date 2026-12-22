import React, { useCallback, useEffect, useMemo, useState } from 'react';
import PaneDivider from './PaneDivider';
import TeamThread from './TeamThread';
import MessageHistory from './MessageHistory';
import ListControls from './ListControls';
import TagEditor, { TagChips } from './TagEditor';
import AddressMap from './AddressMap';
import ReferralCode from '../ReferralCode';
import { customerSorts, fullName, visibleCustomers } from './listOptions';
import { currency, itemLine, pickupLabel, shortDate } from './adminApi';

const filters = [
  { key: 'account', label: 'Account', options: [['', 'All customers'], ['active', 'Active'], ['deactivated', 'Deactivated'], ['guest', 'No account']] },
  { key: 'mailing', label: 'Mailing list', options: [['', 'Any status'], ['on', 'On list'], ['off', 'Off list']] },
  { key: 'history', label: 'Order history', options: [['', 'Any history'], ['none', 'No orders'], ['once', 'One order'], ['repeat', 'Repeat orders']] }
];

const yesNo = (value) => (value ? 'Yes' : 'No');

function when(order) {
  if (order.fulfillmentMethod === 'delivery') return order.deliveryWindow ? `Delivery ${order.deliveryWindow}` : 'Delivery';
  return order.pickupTime ? `Pickup ${pickupLabel(order.pickupTime)}` : 'Pickup';
}

// Customers without an email are keyed by phone ("phone:4065550101").
const keyOf = (customer) => customer.key || customer.email;

// Store credit balance, what added or used it, and a form to give or take away credit.
function StoreCredit({ request, customerKey, detail, onChanged, onError, onNote }) {
  const [form, setForm] = useState({ amount: '', reason: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => setForm({ amount: '', reason: '' }), [customerKey]);
  if (!detail) return <p className="admin-muted">Loading…</p>;
  const { balance = 0, entries = [] } = detail.storeCredit || {};
  const change = async (sign) => {
    const amount = Number(String(form.amount).replace(/[$,\s]/g, ''));
    if (!amount || amount <= 0) return onError('Enter an amount.');
    setBusy(true);
    onError('');
    try {
      await request(`/customers/${encodeURIComponent(customerKey)}/store-credit`, { method: 'POST', body: { amount: sign * amount, reason: form.reason } });
      setForm({ amount: '', reason: '' });
      onNote(`${sign > 0 ? 'Added' : 'Removed'} ${currency(amount)} of store credit.`);
      await onChanged();
    } catch (error) {
      onError(error.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <p>
        <strong>{currency(balance)}</strong> available. {balance > 0 ? 'Use it from an order with money due: "Use store credit" under Payment.' : ''}
      </p>
      {entries.length ? (
        <ul className="admin-refund-list">
          {entries.map((entry, index) => (
            <li key={index}>
              <strong>{entry.amount > 0 ? '+' : '−'}{currency(Math.abs(entry.amount))}</strong> · {entry.reason}
              <span className="admin-muted"> · {shortDate(entry.at)} · {entry.by}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="admin-field-row admin-credit-form">
        <label>
          Amount
          <input inputMode="decimal" value={form.amount} placeholder="5.00" onChange={(event) => setForm({ ...form, amount: event.target.value })} />
        </label>
        <label>
          Reason
          <input value={form.reason} maxLength={200} placeholder="For example: Sorry about the wait" onChange={(event) => setForm({ ...form, reason: event.target.value })} />
        </label>
      </div>
      <div className="admin-actions">
        <button type="button" className="admin-button" onClick={() => change(1)} disabled={busy}>
          Add credit
        </button>
        <button type="button" className="admin-button" onClick={() => change(-1)} disabled={busy || balance <= 0}>
          Remove credit
        </button>
      </div>
    </>
  );
}

const EMPTY_ADDRESS = { label: '', street: '', unit: '', city: '', state: '', zip: '', instructions: '' };
const addressLine = (address) => {
  const cityState = [address.city, [address.state, address.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [address.street, address.unit, cityState].filter(Boolean).join(', ');
};

// A customer's addresses, each its own record: the one they're at now, others
// they've used, and ones they've moved out of (kept so past orders still show
// where they went). Delivery orders fill this in by themselves.
function CustomerAddresses({ request, customerKey, detail, onChanged, onError, onNote }) {
  const [editing, setEditing] = useState(''); // '' | 'new' | address id
  const [mapFor, setMapFor] = useState(''); // address id whose map is open
  const [form, setForm] = useState(EMPTY_ADDRESS);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setEditing('');
    setMapFor('');
    setForm(EMPTY_ADDRESS);
  }, [customerKey]);
  if (!detail) return <p className="admin-muted">Loading…</p>;
  const list = detail.addresses || [];
  const base = `/customers/${encodeURIComponent(customerKey)}/addresses`;
  const run = async (fn, message) => {
    setBusy(true);
    onError('');
    try {
      await fn();
      onNote(message);
      setEditing('');
      setForm(EMPTY_ADDRESS);
      await onChanged();
    } catch (error) {
      onError(error.message);
    } finally {
      setBusy(false);
    }
  };
  const open = (address) => {
    setEditing(address ? address._id : 'new');
    setForm(address ? { ...EMPTY_ADDRESS, ...Object.fromEntries(Object.keys(EMPTY_ADDRESS).map((key) => [key, address[key] || ''])) } : EMPTY_ADDRESS);
  };
  const save = (event) => {
    event.preventDefault();
    if (editing === 'new') run(() => request(base, { method: 'POST', body: { ...form, current: !list.some((entry) => !entry.movedOut) || form.current } }), 'Address added.');
    else run(() => request(`${base}/${editing}`, { method: 'PATCH', body: form }), 'Address saved.');
  };
  const field = (key, label, extra = {}) => (
    <label>
      {label}
      <input value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} {...extra} />
    </label>
  );
  const editor = (
    <form className="customer-address-form" onSubmit={save}>
      {field('street', 'Street', { required: true, maxLength: 160, placeholder: '123 Main St' })}
      <div className="admin-field-row">
        {field('unit', 'Apt / unit', { maxLength: 40 })}
        {field('label', 'Label', { maxLength: 40, placeholder: 'Home, Work…' })}
      </div>
      <div className="customer-address-city">
        {field('city', 'City', { maxLength: 60 })}
        {field('state', 'State', { maxLength: 20 })}
        {field('zip', 'ZIP', { maxLength: 10, inputMode: 'numeric' })}
      </div>
      {field('instructions', 'Delivery notes', { maxLength: 300, placeholder: 'Gate code, leave at side door…' })}
      {editing === 'new' && list.some((entry) => !entry.movedOut) ? (
        <label className="admin-check">
          <input type="checkbox" checked={Boolean(form.current)} onChange={(event) => setForm({ ...form, current: event.target.checked })} /> They live here now
        </label>
      ) : null}
      <div className="admin-actions">
        <button type="submit" className="admin-button" disabled={busy}>
          {editing === 'new' ? 'Add address' : 'Save address'}
        </button>
        <button type="button" className="admin-link-button" onClick={() => setEditing('')}>
          Cancel
        </button>
      </div>
    </form>
  );
  return (
    <>
      {!list.length && editing !== 'new' ? <p className="admin-muted">No address yet. Delivery orders add theirs here.</p> : null}
      <ul className="customer-addresses">
        {list.map((address) => (
          <li key={address._id} className={`customer-address${address.current ? ' is-current' : ''}${address.movedOut ? ' is-moved' : ''}`}>
            {editing === address._id ? (
              editor
            ) : (
              <>
                <div className="customer-address-main">
                  <strong>{addressLine(address)}</strong>
                  {address.current ? <span className="admin-pill">Current</span> : null}
                  {address.movedOut ? <span className="admin-pill customer-address-moved">Moved out {shortDate(address.movedOutAt)}</span> : null}
                  {address.label ? <span className="admin-muted">{address.label}</span> : null}
                </div>
                {address.instructions ? <span className="admin-muted">Notes: {address.instructions}</span> : null}
                <span className="admin-muted">
                  {address.orderCount ? `${address.orderCount} deliver${address.orderCount === 1 ? 'y' : 'ies'} · last ${shortDate(address.lastUsedAt)}` : 'No deliveries yet'}
                  {!address.city ? ' · city not filled in' : ''}
                </span>
                {mapFor === address._id ? <AddressMap key={addressLine(address)} load={() => request('/maps/address', { method: 'POST', body: { address: addressLine(address) } })} /> : null}
                <div className="customer-address-actions">
                  <button type="button" className="admin-link-button" aria-expanded={mapFor === address._id} onClick={() => setMapFor(mapFor === address._id ? '' : address._id)}>
                    {mapFor === address._id ? 'Hide map' : 'Show on map'}
                  </button>
                  <button type="button" className="admin-link-button" onClick={() => open(address)} disabled={busy}>
                    Edit
                  </button>
                  {!address.current ? (
                    <button type="button" className="admin-link-button" disabled={busy} onClick={() => run(() => request(`${base}/${address._id}/current`, { method: 'POST' }), 'Marked as their current address.')}>
                      {address.movedOut ? 'They moved back' : 'Make current'}
                    </button>
                  ) : null}
                  {!address.movedOut ? (
                    <button type="button" className="admin-link-button" disabled={busy} onClick={() => run(() => request(`${base}/${address._id}/moved-out`, { method: 'POST' }), 'Marked as moved out. Past orders keep it.')}>
                      Moved out
                    </button>
                  ) : null}
                  {!address.orderCount ? (
                    <button
                      type="button"
                      className="admin-link-button admin-link-danger"
                      disabled={busy}
                      onClick={() => window.confirm('Delete this address?') && run(() => request(`${base}/${address._id}`, { method: 'DELETE' }), 'Address deleted.')}
                    >
                      Delete
                    </button>
                  ) : null}
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
      {editing === 'new' ? (
        editor
      ) : (
        <button type="button" className="admin-button" onClick={() => open(null)}>
          {list.length && !list.some((entry) => !entry.movedOut) ? 'Add their new address' : 'Add address'}
        </button>
      )}
    </>
  );
}

// Rewards balances in each plan, recent activity, and adding or taking away points.
function CustomerRewards({ request, customer, onError, onNote, onChanged }) {
  const [plans, setPlans] = useState(null);
  const [referral, setReferral] = useState(null);
  const [form, setForm] = useState({ planId: '', points: '', reason: '' });
  const [busy, setBusy] = useState(false);
  const who = { email: customer.email || '', phone: customer.phone || '' };
  const query = new URLSearchParams(who).toString();
  useEffect(() => {
    let current = true;
    setPlans(null);
    setReferral(null);
    request(`/rewards/customer?${query}`)
      .then((payload) => {
        if (!current) return;
        setPlans(payload.rewards || []);
        setReferral(payload.referral || null);
      })
      .catch(() => current && setPlans([]));
    return () => {
      current = false;
    };
  }, [request, query]);
  if (!plans) return <p className="admin-muted">Loading…</p>;
  if (!plans.length) return <p className="admin-muted">No rewards plans yet. Build one under Marketing → Rewards.</p>;
  const change = async (sign) => {
    const points = Number(form.points);
    if (!form.planId) return onError('Choose a plan.');
    if (!points || points <= 0) return onError('Enter how many.');
    setBusy(true);
    onError('');
    try {
      const payload = await request(`/rewards/${form.planId}/adjust`, { method: 'POST', body: { ...who, points: sign * points, reason: form.reason } });
      setPlans(payload.rewards || []);
      onNote(`${sign > 0 ? 'Added' : 'Took away'} ${points}.`);
      // A reward given automatically may have added store credit.
      onChanged?.();
      setForm({ ...form, points: '', reason: '' });
    } catch (error) {
      onError(error.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <ReferralCode referral={referral} staff />
      {plans.map((plan) => (
        <div key={plan.planId} className="customer-reward">
          <p>
            <strong>{plan.name}</strong>: {plan.balance} {plan.unit}
            {plan.next ? <span className="admin-muted"> · {plan.next.toGo} to {plan.next.title}</span> : null}
            {plan.running ? '' : <span className="admin-muted"> · not in this plan now</span>}
          </p>
          {plan.rewards.length ? (
            <p className="admin-muted">Rewards: {plan.rewards.map((reward) => `${reward.title}${reward.code ? ` (${reward.code})` : ''} ${shortDate(reward.at)}`).join(' · ')}</p>
          ) : null}
          {plan.history.length ? (
            <details>
              <summary>History</summary>
              <ul className="admin-refund-list">
                {plan.history.map((entry, index) => (
                  <li key={index}>
                    <strong>{entry.points > 0 ? '+' : '−'}{Math.abs(entry.points)}</strong> · {entry.reason}
                    <span className="admin-muted"> · {shortDate(entry.at)} · {entry.by}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ))}
      <div className="admin-field-row admin-credit-form">
        <label>
          Plan
          <select value={form.planId} onChange={(event) => setForm({ ...form, planId: event.target.value })}>
            <option value="">Choose…</option>
            {plans.map((plan) => <option key={plan.planId} value={plan.planId}>{plan.name}</option>)}
          </select>
        </label>
        <label>
          How many
          <input inputMode="decimal" value={form.points} placeholder="10" onChange={(event) => setForm({ ...form, points: event.target.value })} />
        </label>
        <label>
          Reason
          <input value={form.reason} maxLength={200} placeholder="For example: Missed stamp at the counter" onChange={(event) => setForm({ ...form, reason: event.target.value })} />
        </label>
      </div>
      <div className="admin-actions">
        <button type="button" className="admin-button" onClick={() => change(1)} disabled={busy}>Add</button>
        <button type="button" className="admin-button" onClick={() => change(-1)} disabled={busy}>Take away</button>
      </div>
    </>
  );
}

function CustomersPanel({ request, onCompose, onOpenOrder, focusEmail = '', team = [], groups = [], me = '' }) {
  const [customers, setCustomers] = useState([]);
  const [view, setView] = useState({});
  const [loading, setLoading] = useState(true);
  const [selectedEmail, setSelectedEmail] = useState(focusEmail);

  useEffect(() => {
    if (focusEmail) {
      setView({});
      setSelectedEmail(focusEmail);
    }
  }, [focusEmail]);
  const [form, setForm] = useState({ firstName: '', lastName: '', phone: '', notes: '' });
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [adding, setAdding] = useState(false);
  const [newCustomer, setNewCustomer] = useState({ firstName: '', lastName: '', email: '', phone: '', notes: '', invite: false });

  const load = useCallback(async () => {
    try {
      setCustomers((await request('/customers')).customers || []);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(() => visibleCustomers(customers, view), [customers, view]);
  const tagFilter = useMemo(() => {
    const seen = new Map();
    customers.forEach((customer) => (customer.tags || []).forEach((tag) => seen.set(tag.toLowerCase(), tag)));
    const options = [...seen.values()].sort((a, b) => a.localeCompare(b));
    return { key: 'tag', label: 'Tag', options: [['', 'Any tag'], ...options.map((tag) => [tag, tag])] };
  }, [customers]);
  const accounts = visible.filter((customer) => customer.hasAccount).length;

  const selected = customers.find((customer) => keyOf(customer) === selectedEmail);
  const selectedKey = selected ? keyOf(selected) : '';
  const [detail, setDetail] = useState(null);

  const loadDetail = useCallback(async (email) => {
    setDetail(null);
    if (!email) return;
    try {
      setDetail(await request(`/customers/${encodeURIComponent(email)}/detail`));
    } catch (detailError) {
      setError(detailError.message);
    }
  }, [request]);

  useEffect(() => {
    loadDetail(selectedEmail);
  }, [selectedEmail, loadDetail]);

  useEffect(() => {
    if (selected) setForm({ firstName: selected.firstName || '', lastName: selected.lastName || '', phone: selected.phone || '', notes: selected.notes || '', email: '' });
    setNote('');
  }, [selectedEmail]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (changes, message) => {
    setError('');
    try {
      const { customer } = await request(`/customers/${encodeURIComponent(selectedKey)}`, { method: 'PATCH', body: changes });
      await load();
      if (customer?.key && customer.key !== selectedKey) setSelectedEmail(customer.key);
      else await loadDetail(selectedKey);
      setNote(message);
    } catch (saveError) {
      setError(saveError.message);
    }
  };

  const resetLink = async (target = selected) => {
    setError('');
    try {
      const payload = await request(`/customers/${encodeURIComponent(target.email)}/reset-link`, { method: 'POST' });
      onCompose({ onSent: () => loadDetail(target.email), title: payload.invite ? 'Send account setup link' : 'Send password reset link', to: { name: fullName(target), email: target.email, phone: target.phone }, subject: payload.message.subject, body: payload.message.body, link: payload.link, kind: 'reset-link' });
    } catch (linkError) {
      setError(linkError.message);
    }
  };

  const addCustomer = async (event) => {
    event.preventDefault();
    setError('');
    try {
      const { customer } = await request('/customers', { method: 'POST', body: newCustomer });
      await load();
      setView({});
      setSelectedEmail(keyOf(customer));
      setAdding(false);
      setNote(`${fullName(customer)} added.`);
      if (newCustomer.invite && customer.email) await resetLink(customer);
      setNewCustomer({ firstName: '', lastName: '', email: '', phone: '', notes: '', invite: false });
    } catch (addError) {
      setError(addError.message);
    }
  };

  return (
    <div className={`admin-split admin-records${(!selected || !visible.includes(selected)) && !error ? ' is-single' : ''}`}>
      <div className="admin-card admin-split-list">
        <div className="admin-panel-head">
          <h2>Customers</h2>
          <button type="button" className="admin-button admin-button-primary" onClick={() => setAdding((value) => !value)}>
            {adding ? 'Cancel' : '+ Add customer'}
          </button>
        </div>
        {adding ? (
          <form className="admin-form-card customer-add" onSubmit={addCustomer}>
            <div className="admin-field-row">
              <label>
                First name
                <input value={newCustomer.firstName} onChange={(event) => setNewCustomer({ ...newCustomer, firstName: event.target.value })} required autoFocus />
              </label>
              <label>
                Last name
                <input value={newCustomer.lastName} onChange={(event) => setNewCustomer({ ...newCustomer, lastName: event.target.value })} />
              </label>
            </div>
            <label>
              Email
              <input type="email" value={newCustomer.email} onChange={(event) => setNewCustomer({ ...newCustomer, email: event.target.value })} placeholder="Optional if you add a phone number" />
            </label>
            <label>
              Phone
              <input type="tel" value={newCustomer.phone} onChange={(event) => setNewCustomer({ ...newCustomer, phone: event.target.value })} />
            </label>
            <label>
              Notes
              <textarea rows={2} value={newCustomer.notes} onChange={(event) => setNewCustomer({ ...newCustomer, notes: event.target.value })} />
            </label>
            <label className="admin-inline-check">
              <input type="checkbox" checked={newCustomer.invite} onChange={(event) => setNewCustomer({ ...newCustomer, invite: event.target.checked })} /> Send them a link to set up a login
            </label>
            <button type="submit" className="button button-primary">
              Add customer
            </button>
          </form>
        ) : null}
        <ListControls name="customers" placeholder="Search name, email or phone"
          sorts={customerSorts} filters={[...filters, tagFilter]} value={view} onChange={setView}
          count={visible.length} total={customers.length} loading={loading}
          summary={`${accounts} ${accounts === 1 ? 'account' : 'accounts'}`} />
        {!loading && !visible.length ? <p className="admin-muted">{customers.length ? 'No matching customers.' : 'No customers yet.'}</p> : null}
        <div className="admin-rows">
          {visible.map((customer) => (
            <button key={keyOf(customer)} type="button" className={`admin-row${keyOf(customer) === selectedEmail ? ' is-selected' : ''}`} onClick={() => setSelectedEmail(keyOf(customer))}>
              <span className="admin-row-main">
                <strong>{fullName(customer)}</strong>
                <span className="admin-record-email" title={customer.email || customer.phone}>{customer.email || `${customer.phone} · no email`}</span>
                {view.sort === 'latest' && <span>{customer.lastOrderAt ? `Last order ${shortDate(customer.lastOrderAt)}` : 'No orders yet'}</span>}
                <TagChips tags={customer.tags} />
              </span>
              <span className="admin-row-side">
                <span>
                  {customer.orderCount} {customer.orderCount === 1 ? 'order' : 'orders'} · {currency(customer.totalSpend)}
                </span>
                <span>
                  {customer.hasAccount ? (customer.active ? 'Account' : 'Deactivated') : 'No account'}
                  {customer.subscribed ? ' · On list' : ''}
                  {customer.storeCredit > 0 ? ` · ${currency(customer.storeCredit)} credit` : ''}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="admin-card admin-split-detail">
        <PaneDivider name="customers" />
        {!selected || !visible.includes(selected) ? null : (
          <>
            <div className="admin-panel-head">
              <div>
                <h2>{fullName(selected)}</h2>
                <p className="admin-muted">
                  {selected.orderCount} {selected.orderCount === 1 ? 'order' : 'orders'} · {currency(selected.totalSpend)} total
                  {selected.lastOrderAt ? ` · last order ${shortDate(selected.lastOrderAt)}` : ''}
                </p>
              </div>
              <span className={`admin-pill ${selected.hasAccount ? (selected.active ? 'admin-pill-ready' : 'admin-pill-cancelled') : ''}`}>
                {selected.hasAccount ? (selected.active ? 'Has account' : 'Deactivated') : 'No account'}
              </span>
            </div>
            <section className="admin-detail-section">
              <h3>Tags</h3>
              <TagEditor
                key={selectedKey}
                request={request}
                tags={selected.tags || []}
                onSave={async (tags) => {
                  setError('');
                  try {
                    await request(`/customers/${encodeURIComponent(selectedKey)}`, { method: 'PATCH', body: { tags } });
                    await load();
                  } catch (tagError) {
                    setError(tagError.message);
                  }
                }}
              />
            </section>
            <section className="admin-detail-section">
              <h3>Addresses</h3>
              <CustomerAddresses request={request} customerKey={selectedKey} detail={detail} onChanged={() => loadDetail(selectedKey)} onError={setError} onNote={setNote} />
            </section>
            <section className="admin-detail-section">
              <h3>Store credit</h3>
              <StoreCredit request={request} customerKey={selectedKey} detail={detail} onChanged={async () => { await load(); await loadDetail(selectedKey); }} onError={setError} onNote={setNote} />
            </section>
            <section className="admin-detail-section">
              <h3>Rewards</h3>
              <CustomerRewards key={selectedKey} request={request} customer={selected} onError={setError} onNote={setNote} onChanged={() => loadDetail(selectedKey)} />
            </section>
            <section className="admin-detail-section">
              <h3>Account</h3>
              {detail?.account ? (
                <p>
                  Rewards account since {shortDate(detail.account.createdAt)}
                  {detail.account.lastLoginAt ? ` · last login ${shortDate(detail.account.lastLoginAt)}` : ' · never logged in'}
                  {detail.account.active ? '' : ' · deactivated (cannot log in)'}
                </p>
              ) : (
                <p>{selected.orderCount ? 'No login yet. They ordered as a guest.' : 'No login yet.'} Use "Invite to create a login" to send them a setup link, or they can sign up on the website with this email.</p>
              )}
            </section>
            <section className="admin-detail-section">
              <h3>Details</h3>
            <form
              className="admin-form-card"
              onSubmit={(event) => {
                event.preventDefault();
                save(form, 'Saved.');
              }}
            >
              <div className="admin-field-row">
                <label>
                  First name
                  <input value={form.firstName} onChange={(event) => setForm({ ...form, firstName: event.target.value })} />
                </label>
                <label>
                  Last name
                  <input value={form.lastName} onChange={(event) => setForm({ ...form, lastName: event.target.value })} />
                </label>
              </div>
              <label>
                Email
                {selected.email ? (
                  <input value={selected.email} disabled />
                ) : (
                  <input type="email" value={form.email || ''} placeholder="No email yet. Add one to send emails and invite them." onChange={(event) => setForm({ ...form, email: event.target.value })} />
                )}
              </label>
              <label>
                Phone
                <input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
              </label>
              <label>
                Staff notes
                <textarea rows={3} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} placeholder="Allergies, favorite flavors, anything useful." />
              </label>
              <div className="admin-actions">
                <button type="submit" className="admin-button admin-button-primary">
                  Save
                </button>
                <button type="button" className="admin-button" onClick={() => onCompose({ onSent: () => loadDetail(selectedKey), title: 'Message customer', to: { name: fullName(selected), email: selected.email, phone: form.phone }, subject: 'From Steel Barrel Creamery', body: `Hi ${selected.firstName || 'there'}, ` })}>
                  Message
                </button>
                {selected.hasAccount ? (
                  <>
                    <button type="button" className="admin-button" onClick={() => resetLink()} disabled={!selected.active}>
                      Send password reset link
                    </button>
                    <button
                      type="button"
                      className={`admin-button${selected.active ? ' admin-button-danger' : ''}`}
                      onClick={() => {
                        if (selected.active && !window.confirm(`Deactivate ${fullName(selected)}'s account? They won't be able to log in until you activate it again. Their orders stay.`)) return;
                        save({ active: !selected.active }, selected.active ? 'Account deactivated. They can no longer log in.' : 'Account activated. They can log in again.');
                      }}
                    >
                      {selected.active ? 'Deactivate account' : 'Activate account'}
                    </button>
                  </>
                ) : (
                  <button type="button" className="admin-button" onClick={() => resetLink()} disabled={!selected.email} title={selected.email ? '' : 'Add an email first'}>
                    Invite to create a login
                  </button>
                )}
              </div>
            </form>
            {note ? <p className="admin-success">{note}</p> : null}
            </section>

            <section className="admin-detail-section">
              <h3>Communication preferences</h3>
              {detail ? (
                <>
                  <table className="admin-pref-table">
                    <thead>
                      <tr>
                        <th />
                        <th>Email</th>
                        <th>Text</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>Order updates</td>
                        <td>{yesNo(detail.preferences.orderEmail)}</td>
                        <td>{yesNo(detail.preferences.orderSms)}</td>
                      </tr>
                      <tr>
                        <td>Marketing</td>
                        <td>{yesNo(detail.preferences.marketingEmail)}</td>
                        <td>{yesNo(detail.preferences.marketingSms)}</td>
                      </tr>
                    </tbody>
                  </table>
                  <p className="admin-muted">
                    {detail.preferences.source ? `From: ${detail.preferences.source}` : "They haven't chosen yet, so these are the defaults."}
                    {detail.preferences.textsBlocked ? ' · They replied STOP, so no texts can be sent.' : ''}
                  </p>
                  <p className="admin-muted">
                    Mailing list:{' '}
                    {detail.preferences.mailingList
                      ? `${detail.preferences.mailingList.status}${detail.preferences.mailingList.status === 'Subscribed' ? ` (${[detail.preferences.mailingList.email && 'email', detail.preferences.mailingList.text && 'texts'].filter(Boolean).join(' and ') || 'no channels'})` : ''} · added from ${detail.preferences.mailingList.source}`
                      : 'Not on the list'}
                  </p>
                  {detail.preferences.changes.length ? (
                    <ul className="admin-history">
                      {detail.preferences.changes.map((entry, index) => (
                        <li key={index}>
                          <span>{shortDate(entry.at)}</span> Changed on {entry.source}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </>
              ) : (
                <p className="admin-muted">Loading...</p>
              )}
            </section>

            <section className="admin-detail-section">
              <h3>Order history</h3>
              {detail && !detail.orders.length ? <p className="admin-muted">No orders yet.</p> : null}
              <div className="admin-rows">
                {(detail?.orders || []).map((order) => (
                  <button key={order._id} type="button" className="admin-row" onClick={() => onOpenOrder && onOpenOrder(order._id)}>
                    <span className="admin-row-main">
                      <strong>
                        #{order.reference} · {shortDate(order.createdAt)}
                      </strong>
                      <span>{order.items.map(itemLine).join(', ')}</span>
                      <span>{when(order)}</span>
                      {order.deliveredTo ? <span className="admin-muted">Delivered to {order.deliveredTo}</span> : null}
                    </span>
                    <span className="admin-row-side">
                      <span className={`admin-pill admin-pill-${order.status.toLowerCase().replace(/\s+/g, '-')}`}>{order.statusLabel}</span>
                      <span>{currency(order.total)}</span>
                      {order.amountDue > 0 && order.status !== 'Cancelled' ? <span>{currency(order.amountDue)} due</span> : null}
                      {order.refundedAmount > 0 ? <span>{currency(order.refundedAmount)} refunded</span> : null}
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <section className="admin-detail-section">
              <h3>Team discussion</h3>
              <TeamThread
                request={request}
                thread={`customer:${selectedKey}`}
                team={team}
                groups={groups}
                me={me}
                compact
                placeholder="Talk about this customer. Type @ to tag someone, or ! for shortcuts like !message or !task."
                taskContext={{ customerEmail: selectedKey, label: fullName(selected) }}
                commands={[
                  {
                    id: 'message',
                    aliases: ['msg', 'email', 'text', 'tell'],
                    hint: 'Write to the customer. Words after it start the message.',
                    run: async (rest, word) => ({
                      draft: {
                        title: 'Message customer',
                        to: { name: fullName(selected), email: selected.email, phone: form.phone },
                        channel: word === 'text' ? 'Text' : word === 'email' ? 'Email' : undefined,
                        subject: 'From Steel Barrel Creamery',
                        body: `Hi ${selected.firstName || 'there'}, ${rest}`.trim(),
                        onSent: () => loadDetail(selectedKey)
                      }
                    })
                  }
                ]}
                onCompose={onCompose}
              />
            </section>

            <section className="admin-detail-section">
              <h3>Communication history</h3>
              <MessageHistory request={request} onCompose={onCompose} entries={detail ? detail.history : null} onChanged={() => loadDetail(selectedKey)} />
            </section>
          </>
        )}
        {error ? <p className="account-error">{error}</p> : null}
      </div>
    </div>
  );
}

export default CustomersPanel;
