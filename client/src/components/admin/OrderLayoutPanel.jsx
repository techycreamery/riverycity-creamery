import React, { useCallback, useEffect, useMemo, useState } from 'react';
import InfoTip from './InfoTip';
import { useUnsavedChanges } from './UnsavedChanges';
import { showcaseProducts } from '../OrderSection';
import { isShowing, resolveLayout } from '../orderLayout';

// Back office > Order Page: the order page's quick filters (add, rename, remove,
// put in order, show only between two dates) and the order products appear in,
// in All and in each filter.

const ALL = 'all';
const MONTH_DAY = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const productByKey = new Map(showcaseProducts.map((product) => [product.productKey, product]));
const titleOf = (key) => productByKey.get(key)?.title || key;
const kindOf = (key) => {
  const product = productByKey.get(key);
  if (!product) return '';
  return product.kind === 'take-home' ? product.badge || 'Flavor' : product.quickFilter;
};

const snapshot = (layout) => JSON.stringify(layout ? { filters: layout.filters, all: layout.all } : null);

function move(list, from, to) {
  if (to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function newFilterId() {
  return Math.random().toString(16).slice(2, 14);
}

function OrderLayoutPanel({ request }) {
  const [draft, setDraft] = useState(null);
  const [savedSnapshot, setSavedSnapshot] = useState('');
  const [isCustom, setIsCustom] = useState(false);
  const [selected, setSelected] = useState(ALL);
  const [newName, setNewName] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [dragIndex, setDragIndex] = useState(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const { layout } = await request('/order-layout');
      const resolved = resolveLayout(showcaseProducts, layout);
      setDraft(resolved);
      setSavedSnapshot(snapshot(resolved));
      setIsCustom(Boolean(layout));
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);

  useEffect(() => {
    load();
  }, [load]);

  const dirty = Boolean(draft) && snapshot(draft) !== savedSnapshot;

  const save = useCallback(async () => {
    if (!draft) return false;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const { layout } = await request('/order-layout', {
        method: 'PUT',
        body: { filters: draft.filters, all: draft.all, known: showcaseProducts.map((product) => product.productKey) }
      });
      const resolved = resolveLayout(showcaseProducts, layout);
      setDraft(resolved);
      setSavedSnapshot(snapshot(resolved));
      setIsCustom(true);
      setNotice('Saved. The order page shows it now.');
      return true;
    } catch (saveError) {
      setError(saveError.message);
      return false;
    } finally {
      setSaving(false);
    }
  }, [draft, request]);

  const { dialog } = useUnsavedChanges({ isDirty: dirty, onSave: save, name: 'The order page layout' });

  const resetToBuiltIn = async () => {
    if (!window.confirm('Go back to the built-in filters and order? Your filters and order here will be removed.')) return;
    setError('');
    try {
      await request('/order-layout', { method: 'DELETE' });
      setSelected(ALL);
      await load();
      setNotice('Back to the built-in filters.');
    } catch (resetError) {
      setError(resetError.message);
    }
  };

  const filters = draft?.filters || [];
  const current = selected === ALL ? null : filters.find((filter) => filter.id === selected) || null;
  const keys = selected === ALL ? draft?.all || [] : current?.products || [];

  const setFilters = (next) => setDraft((layout) => ({ ...layout, filters: next }));
  const updateCurrent = (changes) => setFilters(filters.map((filter) => (filter.id === current.id ? { ...filter, ...changes } : filter)));
  const setKeys = (next) => (selected === ALL ? setDraft((layout) => ({ ...layout, all: next })) : updateCurrent({ products: next }));

  const addFilter = (event) => {
    event.preventDefault();
    const name = newName.replace(/\s+/g, ' ').trim();
    if (!name) return;
    if (name.toLowerCase() === 'all' || filters.some((filter) => filter.name.toLowerCase() === name.toLowerCase())) {
      setError(`There's already a filter called "${name}".`);
      return;
    }
    const filter = { id: newFilterId(), name, products: [] };
    setFilters([...filters, filter]);
    setSelected(filter.id);
    setNewName('');
    setError('');
  };

  const removeFilter = () => {
    if (!current) return;
    if (!window.confirm(`Remove the "${current.name}" filter? Its products stay on the order page under All.`)) return;
    setFilters(filters.filter((filter) => filter.id !== current.id));
    setSelected(ALL);
  };

  const available = useMemo(() => {
    if (!current) return [];
    const inFilter = new Set(current.products);
    const text = search.trim().toLowerCase();
    return showcaseProducts.filter(
      (product) => !inFilter.has(product.productKey) && (!text || `${product.title} ${kindOf(product.productKey)}`.toLowerCase().includes(text))
    );
  }, [current, search]);

  const datesValid = !current?.showFrom || (MONTH_DAY.test(current.showFrom) && MONTH_DAY.test(current.showUntil || ''));

  if (!draft) {
    return (
      <div className="admin-card">
        <h2>Order Page</h2>
        {error ? <p className="admin-error-text">{error}</p> : <p className="admin-muted">Loading…</p>}
      </div>
    );
  }

  return (
    <div className="admin-card order-page-layout">
      {dialog}
      <div className="admin-panel-head">
        <div className="info-tip-heading">
          <h2>Order Page</h2>
          <InfoTip label="About the order page" title="Order Page">
            <span>
              The quick filters across the top of the order page, and the order products appear in. <strong>All</strong> is always first and always shows
              every product; you choose its order.
            </span>
            <span>Add, rename or remove filters, and move them up or down. Pick a filter to choose its products and their order: drag a row, or use the arrows.</span>
            <span>
              A filter can show only between two dates each year, like Holiday from 11-15 to 12-31. Filters with no products are hidden from customers.
            </span>
            <span>New flavors and products go at the end of All, and into the filters they belong to, until you move them.</span>
          </InfoTip>
        </div>
        <div className="admin-actions">
          {isCustom ? (
            <button type="button" className="admin-link-button" onClick={resetToBuiltIn}>
              Back to built-in
            </button>
          ) : null}
          <button type="button" className="admin-button" onClick={load} disabled={!dirty || saving}>
            Discard changes
          </button>
          <button type="button" className="admin-button admin-button-primary" onClick={save} disabled={!dirty || saving || !datesValid}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
      {error ? <p className="admin-error-text" role="alert">{error}</p> : null}
      {notice && !dirty ? <p className="admin-muted" role="status">{notice}</p> : null}
      {!isCustom ? <p className="admin-muted">Showing the built-in filters. Change anything and save to make it yours.</p> : null}

      <div className="order-page-layout-grid">
        <section className="order-page-layout-filters" aria-label="Quick filters">
          <h3>Quick filters</h3>
          <ol>
            <li className={`order-page-layout-filter${selected === ALL ? ' is-selected' : ''}`}>
              <button type="button" className="order-page-layout-filter-name" onClick={() => setSelected(ALL)}>
                <strong>All</strong>
                <small>Always first · {draft.all.length} products</small>
              </button>
            </li>
            {filters.map((filter, index) => {
              const hidden = !filter.products.length ? 'Hidden: no products' : !isShowing(filter) ? `Hidden until ${filter.showFrom}` : '';
              return (
                <li key={filter.id} className={`order-page-layout-filter${selected === filter.id ? ' is-selected' : ''}`}>
                  <button type="button" className="order-page-layout-filter-name" onClick={() => setSelected(filter.id)}>
                    <strong>{filter.name}</strong>
                    <small>
                      {filter.products.length} product{filter.products.length === 1 ? '' : 's'}
                      {filter.showFrom ? ` · ${filter.showFrom} to ${filter.showUntil || '?'}` : ''}
                      {hidden ? ` · ${hidden}` : ''}
                    </small>
                  </button>
                  <span className="order-page-layout-arrows">
                    <button type="button" onClick={() => setFilters(move(filters, index, index - 1))} disabled={index === 0} aria-label={`Move ${filter.name} up`}>
                      ↑
                    </button>
                    <button type="button" onClick={() => setFilters(move(filters, index, index + 1))} disabled={index === filters.length - 1} aria-label={`Move ${filter.name} down`}>
                      ↓
                    </button>
                  </span>
                </li>
              );
            })}
          </ol>
          <form className="order-page-layout-add-filter" onSubmit={addFilter}>
            <input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="New filter name" maxLength={40} aria-label="New filter name" />
            <button type="submit" className="admin-button" disabled={!newName.trim()}>
              Add filter
            </button>
          </form>
        </section>

        <section className="order-page-layout-products" aria-label={current ? `${current.name} products` : 'All products'}>
          {current ? (
            <div className="order-page-layout-settings">
              <label>
                Name
                <input value={current.name} maxLength={40} onChange={(event) => updateCurrent({ name: event.target.value })} />
              </label>
              <div className="order-page-layout-dates">
                <label>
                  Show from
                  <input
                    value={current.showFrom || ''}
                    placeholder="MM-DD"
                    maxLength={5}
                    onChange={(event) => updateCurrent({ showFrom: event.target.value || undefined, ...(event.target.value ? {} : { showUntil: undefined }) })}
                  />
                </label>
                <label>
                  Until
                  <input
                    value={current.showUntil || ''}
                    placeholder="MM-DD"
                    maxLength={5}
                    disabled={!current.showFrom}
                    onChange={(event) => updateCurrent({ showUntil: event.target.value || undefined })}
                  />
                </label>
                <small className="admin-muted">{datesValid ? 'Leave empty to always show.' : 'Use month-day, like 11-15 and 12-31.'}</small>
              </div>
              <button type="button" className="admin-button admin-button-danger" onClick={removeFilter}>
                Remove filter
              </button>
            </div>
          ) : (
            <p className="admin-muted">All shows every product. Drag them, or use the arrows, to choose the order.</p>
          )}

          <h3>
            {current ? current.name : 'All'} <span className="admin-muted">· {keys.length} in this order</span>
          </h3>
          {keys.length ? (
            <ol className="order-page-layout-list">
              {keys.map((key, index) => (
                <li
                  key={key}
                  className={`order-page-layout-row${dragIndex === index ? ' is-dragging' : ''}`}
                  draggable
                  onDragStart={(event) => {
                    setDragIndex(index);
                    event.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(event) => {
                    event.preventDefault();
                    if (dragIndex !== null && dragIndex !== index) {
                      setKeys(move(keys, dragIndex, index));
                      setDragIndex(index);
                    }
                  }}
                  onDragEnd={() => setDragIndex(null)}
                >
                  <span className="order-page-layout-grip" aria-hidden="true">⋮⋮</span>
                  <span className="order-page-layout-position">{index + 1}</span>
                  <span className="order-page-layout-title">
                    {titleOf(key)}
                    <small>{kindOf(key)}</small>
                  </span>
                  <span className="order-page-layout-arrows">
                    <button type="button" onClick={() => setKeys(move(keys, index, 0))} disabled={index === 0} aria-label={`Move ${titleOf(key)} to the top`}>
                      ⤒
                    </button>
                    <button type="button" onClick={() => setKeys(move(keys, index, index - 1))} disabled={index === 0} aria-label={`Move ${titleOf(key)} up`}>
                      ↑
                    </button>
                    <button type="button" onClick={() => setKeys(move(keys, index, index + 1))} disabled={index === keys.length - 1} aria-label={`Move ${titleOf(key)} down`}>
                      ↓
                    </button>
                    <button type="button" onClick={() => setKeys(move(keys, index, keys.length - 1))} disabled={index === keys.length - 1} aria-label={`Move ${titleOf(key)} to the bottom`}>
                      ⤓
                    </button>
                    {current ? (
                      <button type="button" onClick={() => setKeys(keys.filter((entry) => entry !== key))} aria-label={`Take ${titleOf(key)} out of ${current.name}`}>
                        ×
                      </button>
                    ) : null}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="admin-muted">No products in this filter yet, so customers won&rsquo;t see it. Add some below.</p>
          )}

          {current ? (
            <div className="order-page-layout-available">
              <h3>Add products</h3>
              <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search flavors and products" aria-label="Search products to add" />
              <ul>
                {available.slice(0, 80).map((product) => (
                  <li key={product.productKey}>
                    <button type="button" onClick={() => setKeys([...keys, product.productKey])}>
                      <span>+ {product.title}</span>
                      <small>{kindOf(product.productKey)}</small>
                    </button>
                  </li>
                ))}
              </ul>
              {available.length > 80 ? <p className="admin-muted">Search to see more.</p> : null}
              {!available.length ? <p className="admin-muted">{search ? 'Nothing matches.' : 'Every product is in this filter.'}</p> : null}
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}

export default OrderLayoutPanel;
