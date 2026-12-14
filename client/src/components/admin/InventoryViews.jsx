import React, { useEffect, useState } from 'react';
import { emailShortcut } from '../../lib/manualEmail';

const money = (value) =>
  value == null
    ? '—'
    : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: value > 0 && value < 1 ? 4 : 2 }).format(value);

const itemUnit = (item) => (item.type === 'product' ? item.yieldUnit : item.unit);

// One editable "on hand" cell. Saves when you leave the box or press Enter.
function OnHandCell({ item, onSave }) {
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
            ['product', 'Products'],
            ['out', `Out (${outCount})`]
          ].map(([id, label]) => (
            <button key={id} type="button" className={filter === id ? 'is-active' : ''} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>
        <input className="admin-search" type="search" placeholder="Search" value={search} onChange={(event) => setSearch(event.target.value)} />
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
                  <td>{item.type === 'product' ? 'Product' : 'Ingredient'}</td>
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

const blankSupplier = { name: '', contact: '', phone: '', email: '', website: '', notes: '' };

export function SuppliersView({ request, canEdit, onChanged }) {
  const [list, setList] = useState([]);
  const [form, setForm] = useState(null);
  const [editingId, setEditingId] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const payload = await request('/suppliers');
      setList(payload.suppliers || []);
    } catch (loadError) {
      setError(loadError.message);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async (event) => {
    event.preventDefault();
    setError('');
    try {
      if (editingId) await request(`/suppliers/${editingId}`, { method: 'PATCH', body: form });
      else await request('/suppliers', { method: 'POST', body: form });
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
        <form className="admin-form-card inventory-supplier-form" onSubmit={save}>
          <div className="admin-field-row">
            <label>
              Name
              <input value={form.name} onChange={(event) => set('name', event.target.value)} required placeholder="Sysco, Costco, local dairy..." />
            </label>
            <label>
              Contact person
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
              Website or order link
              <input value={form.website} onChange={(event) => set('website', event.target.value)} />
            </label>
          </div>
          <label>
            Notes
            <textarea rows={2} value={form.notes} onChange={(event) => set('notes', event.target.value)} placeholder="Order days, minimums, account number..." />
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
                <th>Contact</th>
                <th>Phone</th>
                <th>Email</th>
                <th>Ingredients</th>
                {canEdit ? <th /> : null}
              </tr>
            </thead>
            <tbody>
              {list.map((supplier) => (
                <tr key={supplier._id}>
                  <td>
                    <strong>{supplier.name}</strong>
                    {supplier.website ? (
                      <div>
                        <a href={/^https?:\/\//.test(supplier.website) ? supplier.website : `https://${supplier.website}`} target="_blank" rel="noreferrer">
                          {supplier.website}
                        </a>
                      </div>
                    ) : null}
                  </td>
                  <td>{supplier.contact || '—'}</td>
                  <td>{supplier.phone ? <a href={`tel:${supplier.phone}`}>{supplier.phone}</a> : '—'}</td>
                  <td>{supplier.email ? <a href={emailShortcut(supplier.email)}>{supplier.email}</a> : '—'}</td>
                  <td>{supplier.items?.length ? supplier.items.map((item) => item.name).join(', ') : '—'}</td>
                  {canEdit ? (
                    <td className="inventory-actions">
                      <button
                        type="button"
                        className="admin-link-button"
                        onClick={() => {
                          setEditingId(supplier._id);
                          setForm({ ...blankSupplier, ...supplier });
                        }}
                      >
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
