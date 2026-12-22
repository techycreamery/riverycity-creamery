import React, { useEffect, useState } from 'react';
import { emailShortcut } from '../../lib/manualEmail';

const money = (value) =>
  value == null
    ? '—'
    : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: value > 0 && value < 1 ? 4 : 2 }).format(value);

const itemUnit = (item) => (item.type === 'product' ? item.yieldUnit : item.unit);

// One editable "on hand" cell. Saves when you leave the box or press Enter.
export function OnHandCell({ item, onSave }) {
  const [value, setValue] = useState(item.onHand == null ? '' : String(item.onHand));
  const [state, setState] = useState('');

  useEffect(() => {
    setValue(item.onHand == null ? '' : String(item.onHand));
  }, [item.onHand]);

  const commit = async () => {
    const current = item.onHand == null ? '' : String(item.onHand);
    if (value.trim() === current) return;
    setState('Saving...');
    try {
      const result = await onSave(item, value.trim());
      setState(result?.reorderTask ? 'Task added' : 'Saved');
    } catch (error) {
      setState(error.message);
      setValue(current);
    }
    setTimeout(() => setState(''), 2500);
  };

  return (
    <span className="inventory-onhand">
      <input
        type="number"
        min="0"
        step="any"
        inputMode="decimal"
        value={value}
        placeholder="—"
        onChange={(event) => setValue(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
        aria-label={`${item.name} on hand`}
      />
      <span className="inventory-unit">{itemUnit(item)}</span>
      {state ? <span className="inventory-state">{state}</span> : null}
    </span>
  );
}

export function StockTable({ items, onOpen, onSaveStock }) {
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const visible = items.filter((item) => {
    if (filter === 'out' && !(item.onHand != null && item.onHand <= 0)) return false;
    if (filter !== 'all' && filter !== 'out' && item.type !== filter) return false;
    const query = search.trim().toLowerCase();
    return !query || [item.name, item.category, item.supplier, item.brand].join(' ').toLowerCase().includes(query);
  });
  const outCount = items.filter((item) => item.onHand != null && item.onHand <= 0).length;

  return (
    <div className="admin-card">
      <div className="admin-panel-head">
        <h2>Stock</h2>
        <span className="admin-muted">{outCount ? `${outCount} out of stock` : 'Nothing is out'}</span>
      </div>
      <div className="inventory-toolbar">
        <div className="admin-segmented" role="group" aria-label="Show">
          {[
            ['all', 'All'],
            ['ingredient', 'Ingredients'],
            ['product', 'Recipes'],
            ['out', `Out (${outCount})`]
          ].map(([id, label]) => (
            <button key={id} type="button" className={filter === id ? 'is-active' : ''} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>
        <input className="admin-search" type="search" aria-label="Search stock" placeholder="Search" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      <p className="admin-muted inventory-hint">Type a new amount in On hand and press Enter. When something reaches 0, an "Order more" task is added to Tasks.</p>
      <div className="inventory-table-wrap">
        <table className="inventory-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Type</th>
              <th>Cost per</th>
              <th>On hand</th>
              <th>Brand</th>
              <th>Supplier</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((item) => {
              const out = item.onHand != null && item.onHand <= 0;
              return (
                <tr key={item._id} className={out ? 'is-out' : ''}>
                  <td>
                    <button type="button" className="admin-link-button inventory-name" onClick={() => onOpen(item)}>
                      {item.name}
                    </button>
                    {out ? <span className="inventory-out">Out</span> : null}
                  </td>
                  <td>{item.type === 'product' ? 'Recipe' : 'Ingredient'}</td>
                  <td>{item.costError ? <span className="admin-overdue">Incomplete</span> : `${money(item.unitCost)} / ${itemUnit(item)}`}</td>
                  <td>
                    <OnHandCell item={item} onSave={onSaveStock} />
                  </td>
                  <td>{item.type === 'ingredient' ? item.brand || '—' : ''}</td>
                  <td>{item.type === 'ingredient' ? item.supplier || '—' : 'Made here'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!visible.length ? <p className="admin-muted">Nothing to show.</p> : null}
      </div>
    </div>
  );
}

const blankSupplier = {
  name: '', contact: '', phone: '', email: '', website: '', notes: '',
  accountNumber: '', orderMethod: 'email', orderEmail: '', orderUrl: '', connectionId: '', apiPath: '',
  loginUser: '', password: '', removePassword: false,
  deliveryDays: [], cutoffDays: '1', cutoffTime: '12:00', minimumOrder: '', deliveryFee: '',
  autoSend: false, autoSendMinutes: '60'
};
const LEAD_TIMES = [
  ['15', '15 minutes'],
  ['30', '30 minutes'],
  ['60', '1 hour'],
  ['120', '2 hours'],
  ['240', '4 hours'],
  ['1440', '1 day']
];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ORDER_METHODS = [
  ['email', 'Email'],
  ['website', 'Their website'],
  ['phone', 'Phone'],
  ['api', 'API']
];
const webLink = (value) => (/^https?:\/\//.test(value) ? value : `https://${value}`);
const whenSet = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '');

// The saved website password: hidden until someone allowed to see it asks (each look is recorded).
function PasswordReveal({ supplier, request }) {
  const [shown, setShown] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!shown) return undefined;
    const timer = setTimeout(() => setShown(''), 30000);
    return () => clearTimeout(timer);
  }, [shown]);
  const reveal = async () => {
    setError('');
    try {
      const payload = await request(`/suppliers/${supplier._id}/password`, { method: 'POST' });
      setShown(payload.password);
    } catch (revealError) {
      setError(revealError.message);
    }
  };
  return (
    <span className="supplier-password">
      {shown ? (
        <>
          <code>{shown}</code>
          <button type="button" className="admin-link-button" onClick={() => navigator.clipboard?.writeText(shown)}>
            Copy
          </button>
          <button type="button" className="admin-link-button" onClick={() => setShown('')}>
            Hide
          </button>
        </>
      ) : (
        <button type="button" className="admin-link-button" onClick={reveal}>
          Show password
        </button>
      )}
      {error ? <small className="admin-error-text">{error}</small> : null}
    </span>
  );
}

export function SuppliersView({ request, canEdit, onChanged }) {
  const [list, setList] = useState([]);
  const [connections, setConnections] = useState([]);
  const [canSeePasswords, setCanSeePasswords] = useState(false);
  const [form, setForm] = useState(null);
  const [editingId, setEditingId] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const payload = await request('/suppliers');
      setList(payload.suppliers || []);
      setConnections(payload.connections || []);
      setCanSeePasswords(Boolean(payload.canSeePasswords));
    } catch (loadError) {
      setError(loadError.message);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const editing = list.find((supplier) => supplier._id === editingId);

  const save = async (event) => {
    event.preventDefault();
    setError('');
    try {
      const body = { ...form, deliveryDays: form.deliveryDays };
      if (editingId) await request(`/suppliers/${editingId}`, { method: 'PATCH', body });
      else await request('/suppliers', { method: 'POST', body });
      setForm(null);
      setEditingId('');
      await load();
      onChanged?.();
    } catch (saveError) {
      setError(saveError.message);
    }
  };

  const remove = async (supplier) => {
    if (!window.confirm(`Delete ${supplier.name}?`)) return;
    setError('');
    try {
      await request(`/suppliers/${supplier._id}`, { method: 'DELETE' });
      await load();
      onChanged?.();
    } catch (removeError) {
      setError(removeError.message);
    }
  };

  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const toggleDay = (day) => set('deliveryDays', form.deliveryDays.includes(day) ? form.deliveryDays.filter((entry) => entry !== day) : [...form.deliveryDays, day].sort());
  const startEdit = (supplier) => {
    setEditingId(supplier._id);
    setForm({
      ...blankSupplier,
      ...Object.fromEntries(Object.entries(supplier).filter(([key]) => key in blankSupplier)),
      minimumOrder: supplier.minimumOrder == null ? '' : String(supplier.minimumOrder),
      deliveryFee: supplier.deliveryFee == null ? '' : String(supplier.deliveryFee),
      cutoffDays: String(supplier.cutoffDays ?? 1),
      autoSend: Boolean(supplier.autoSend),
      autoSendMinutes: String(supplier.autoSendMinutes ?? 60),
      deliveryDays: supplier.deliveryDays || [],
      password: '',
      removePassword: false
    });
  };

  return (
    <div className="admin-card">
      <div className="admin-panel-head">
        <h2>Suppliers</h2>
        {canEdit ? (
          <button type="button" className="admin-button admin-button-primary" onClick={() => { setForm({ ...blankSupplier }); setEditingId(''); }}>
            + Supplier
          </button>
        ) : null}
      </div>

      {form ? (
        <form className="admin-form-card inventory-supplier-form" onSubmit={save} autoComplete="off">
          <div className="admin-field-row">
            <label>
              Name
              <input value={form.name} onChange={(event) => set('name', event.target.value)} required placeholder="Sysco, Costco, local dairy..." />
            </label>
            <label>
              Rep or contact
              <input value={form.contact} onChange={(event) => set('contact', event.target.value)} />
            </label>
          </div>
          <div className="admin-field-row admin-field-row-3">
            <label>
              Phone
              <input type="tel" value={form.phone} onChange={(event) => set('phone', event.target.value)} />
            </label>
            <label>
              Email
              <input type="email" value={form.email} onChange={(event) => set('email', event.target.value)} />
            </label>
            <label>
              Website
              <input value={form.website} onChange={(event) => set('website', event.target.value)} placeholder="sysco.com" />
            </label>
          </div>

          <fieldset className="supplier-fieldset">
            <legend>Ordering</legend>
            <div className="admin-field-row">
              <label>
                How we order
                <select value={form.orderMethod} onChange={(event) => set('orderMethod', event.target.value)}>
                  {ORDER_METHODS.map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Account number
                <input value={form.accountNumber} onChange={(event) => set('accountNumber', event.target.value)} />
              </label>
            </div>
            {form.orderMethod === 'email' ? (
              <label>
                Orders go to (email)
                <input type="email" value={form.orderEmail} onChange={(event) => set('orderEmail', event.target.value)} placeholder={form.email || 'orders@supplier.com'} />
              </label>
            ) : null}
            {form.orderMethod === 'website' ? (
              <label>
                Order page
                <input value={form.orderUrl} onChange={(event) => set('orderUrl', event.target.value)} placeholder="https://shop.supplier.com/order" />
              </label>
            ) : null}
            {form.orderMethod === 'api' ? (
              <div className="admin-field-row">
                <label>
                  API connection
                  <select value={form.connectionId} onChange={(event) => set('connectionId', event.target.value)}>
                    <option value="">Choose…</option>
                    {connections.map((connection) => (
                      <option key={connection._id} value={connection._id}>
                        {connection.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Orders path
                  <input value={form.apiPath} onChange={(event) => set('apiPath', event.target.value)} placeholder="/orders" />
                </label>
              </div>
            ) : null}
            {form.orderMethod === 'api' && !connections.length ? <p className="admin-muted">Add the supplier&rsquo;s API first under Settings &gt; Connections.</p> : null}
          </fieldset>

          <fieldset className="supplier-fieldset">
            <legend>Website login</legend>
            <div className="admin-field-row">
              <label>
                Username
                <input value={form.loginUser} onChange={(event) => set('loginUser', event.target.value)} autoComplete="off" />
              </label>
              <label>
                {editing?.hasPassword ? 'New password' : 'Password'}
                <input type="password" value={form.password} onChange={(event) => set('password', event.target.value)} autoComplete="new-password" placeholder={editing?.hasPassword ? 'Leave blank to keep it' : ''} disabled={form.removePassword} />
              </label>
            </div>
            {editing?.hasPassword ? (
              <p className="admin-muted supplier-password-row">
                Saved{editing.passwordSetBy ? ` by ${editing.passwordSetBy}` : ''}{editing.passwordSetAt ? ` on ${whenSet(editing.passwordSetAt)}` : ''}. Kept encrypted.{' '}
                {canSeePasswords ? <PasswordReveal supplier={editing} request={request} /> : 'Owners can show it.'}
                <label className="supplier-remove-password">
                  <input type="checkbox" checked={form.removePassword} onChange={(event) => set('removePassword', event.target.checked)} /> Remove it
                </label>
              </p>
            ) : (
              <p className="admin-muted">Kept encrypted. Only people allowed to see supplier passwords can show it, and each time is recorded.</p>
            )}
          </fieldset>

          <fieldset className="supplier-fieldset">
            <legend>Delivery</legend>
            <div className="supplier-days" role="group" aria-label="Delivery days">
              {DAY_NAMES.map((name, day) => (
                <label key={name} className={`admin-allergen-chip${form.deliveryDays.includes(day) ? ' is-on' : ''}`}>
                  <input type="checkbox" checked={form.deliveryDays.includes(day)} onChange={() => toggleDay(day)} /> {name}
                </label>
              ))}
            </div>
            <div className="admin-field-row admin-field-row-3">
              <label>
                Order by (days before)
                <input type="number" min="0" max="14" value={form.cutoffDays} onChange={(event) => set('cutoffDays', event.target.value)} />
              </label>
              <label>
                at (time)
                <input type="time" value={form.cutoffTime} onChange={(event) => set('cutoffTime', event.target.value)} />
              </label>
              <span />
            </div>
            {['email', 'api'].includes(form.orderMethod) ? (
              <div className="supplier-auto-send">
                <label className="supplier-auto-send-toggle">
                  <input type="checkbox" checked={form.autoSend} onChange={(event) => set('autoSend', event.target.checked)} disabled={!form.deliveryDays.length} />
                  Send the order by itself
                </label>
                {form.autoSend ? (
                  <label>
                    <select value={form.autoSendMinutes} onChange={(event) => set('autoSendMinutes', event.target.value)} aria-label="How long before the cutoff">
                      {LEAD_TIMES.map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>{' '}
                    before the cutoff
                  </label>
                ) : null}
                <small className="admin-muted">
                  {form.deliveryDays.length
                    ? 'The draft goes out unless someone holds it, it’s empty, or it’s under the minimum (managers are told instead).'
                    : 'Choose delivery days first.'}
                </small>
              </div>
            ) : null}
            <div className="admin-field-row">
              <label>
                Minimum order ($)
                <input type="number" min="0" step="0.01" value={form.minimumOrder} onChange={(event) => set('minimumOrder', event.target.value)} />
              </label>
              <label>
                Delivery fee ($)
                <input type="number" min="0" step="0.01" value={form.deliveryFee} onChange={(event) => set('deliveryFee', event.target.value)} />
              </label>
            </div>
          </fieldset>

          <label>
            Notes
            <textarea rows={2} value={form.notes} onChange={(event) => set('notes', event.target.value)} />
          </label>
          <div className="admin-actions">
            <button type="submit" className="admin-button admin-button-primary">
              {editingId ? 'Save' : 'Add supplier'}
            </button>
            <button type="button" className="admin-button" onClick={() => { setForm(null); setEditingId(''); }}>
              Cancel
            </button>
          </div>
        </form>
      ) : null}

      {!list.length && !form ? <p className="admin-muted">No suppliers yet. Add the places you buy from, then pick one on each ingredient.</p> : null}
      {list.length ? (
        <div className="inventory-table-wrap">
          <table className="inventory-table">
            <thead>
              <tr>
                <th>Supplier</th>
                <th>Order by</th>
                <th>Next delivery</th>
                <th>Account</th>
                <th>Items</th>
                {canEdit ? <th /> : null}
              </tr>
            </thead>
            <tbody>
              {list.map((supplier) => (
                <tr key={supplier._id}>
                  <td>
                    <strong>{supplier.name}</strong>
                    {supplier.contact ? <div className="admin-muted">{supplier.contact}</div> : null}
                    {supplier.phone ? <div><a href={`tel:${supplier.phone}`}>{supplier.phone}</a></div> : null}
                    {supplier.email ? <div><a href={emailShortcut(supplier.email)}>{supplier.email}</a></div> : null}
                    {supplier.website ? <div><a href={webLink(supplier.website)} target="_blank" rel="noreferrer">{supplier.website}</a></div> : null}
                  </td>
                  <td>
                    {ORDER_METHODS.find(([id]) => id === (supplier.orderMethod || 'email'))?.[1]}
                    {supplier.orderMethod === 'website' && supplier.orderUrl ? (
                      <div><a href={webLink(supplier.orderUrl)} target="_blank" rel="noreferrer">Order page</a></div>
                    ) : null}
                    {supplier.minimumOrder ? <div className="admin-muted">Min ${supplier.minimumOrder}</div> : null}
                    {supplier.autoSend ? <div className="admin-muted">Sends itself</div> : null}
                  </td>
                  <td>
                    {supplier.next ? (
                      <>
                        {supplier.next.label}
                        <div className="admin-muted">order by {supplier.next.cutoff.slice(5, 10).replace('-', '/')} {supplier.next.cutoff.slice(11)}</div>
                      </>
                    ) : (
                      <span className="admin-muted">No days set</span>
                    )}
                  </td>
                  <td>
                    {supplier.accountNumber || '—'}
                    {supplier.loginUser ? <div className="admin-muted">Login: {supplier.loginUser}</div> : null}
                    {supplier.hasPassword && canSeePasswords ? <PasswordReveal supplier={supplier} request={request} /> : null}
                  </td>
                  <td>{supplier.items?.length ? supplier.items.map((item) => item.name).join(', ') : '—'}</td>
                  {canEdit ? (
                    <td className="inventory-actions">
                      <button type="button" className="admin-link-button" onClick={() => startEdit(supplier)}>
                        Edit
                      </button>
                      <button type="button" className="admin-link-button" onClick={() => remove(supplier)}>
                        Delete
                      </button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {error ? <p className="account-error">{error}</p> : null}
    </div>
  );
}
