import React, { useCallback, useEffect, useMemo, useState } from 'react';
import InfoTip from './InfoTip';
import { useUnsavedChanges } from './UnsavedChanges';
import { showcaseProducts } from '../OrderSection';
import { isShowing, resolveLayout } from '../orderLayout';
import { MIN_RATINGS, SORT_CHOICES, WINDOW_CHOICES, arrange } from './orderSort';

// Back office > Order Page: the order page's quick filters (add, rename, remove,
// put in order, show only between two dates) and the order products appear in,
// in All and in each filter. A filter shows its products in All's order
// ("Same as All", the default) unless it's given a sort of its own.

const ALL = 'all';
const FOLLOW_ALL = 'all'; // a filter's sort: show its products in All's order
const MONTH_DAY = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const productByKey = new Map(showcaseProducts.map((product) => [product.productKey, product]));
const titleOf = (key) => productByKey.get(key)?.title || key;
const kindOf = (key) => {
  const product = productByKey.get(key);
  if (!product) return '';
  return product.kind === 'take-home' ? product.badge || 'Flavor' : product.quickFilter;
};

const snapshot = (layout) => JSON.stringify(layout ? { filters: layout.filters, all: layout.all, allSort: layout.allSort } : null);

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
  const [filterDrag, setFilterDrag] = useState(null);
  const [stats, setStats] = useState({});

  const load = useCallback(async () => {
    setError('');
    try {
      const { layout, stats: loadedStats } = await request('/order-layout');
      setStats(loadedStats || {});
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
        body: { filters: draft.filters, all: draft.all, allSort: draft.allSort, known: showcaseProducts.map((product) => product.productKey) }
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

  // A filter follows All's order unless it has a sort of its own.
  const followsAll = Boolean(current) && (current.sort || FOLLOW_ALL) === FOLLOW_ALL;
  const ordering = !followsAll;
  // How this list sorts: by hand, or by itself with some products pinned to a spot.
  const sorting = (selected === ALL ? draft?.allSort : current) || {};
  const auto = Boolean(sorting.sort) && sorting.sort !== 'manual' && !followsAll;
  const pinned = new Set(auto && ordering ? sorting.pinned || [] : []);
  // The order customers will see. In an auto list a pinned product's spot is
  // its place in the saved list, so moving or pinning saves the shown order.
  const allShown = arrange(draft?.all || [], draft?.allSort || {}, stats, titleOf);
  const members = new Set(keys);
  const shown = followsAll ? allShown.filter((key) => members.has(key)) : arrange(keys, sorting, stats, titleOf);
  const changeSort = (changes) => {
    const next = { sort: sorting.sort || (current ? FOLLOW_ALL : 'manual'), window: sorting.window ?? 30, pinned: sorting.pinned || [], ...changes };
    // Switching to by hand starts from the order shown; switching to auto keeps the pins.
    if (selected === ALL) setDraft((layout) => ({ ...layout, all: shown, allSort: next }));
    else updateCurrent({ products: shown, ...next });
  };
  const togglePin = (key) => {
    const list = sorting.pinned || [];
    const nextPins = list.includes(key) ? list.filter((entry) => entry !== key) : [...list, key];
    if (selected === ALL) setDraft((layout) => ({ ...layout, all: shown, allSort: { ...(layout.allSort || {}), pinned: nextPins } }));
    else updateCurrent({ products: shown, pinned: nextPins });
  };
  const statOf = (key) => {
    if (sorting.sort === 'rating') {
      const rating = stats.ratings?.[key];
      return rating ? `★ ${rating.average.toFixed(1)} (${rating.count} rating${rating.count === 1 ? '' : 's'})` : 'No ratings yet';
    }
    if (sorting.sort === 'mostOrdered') {
      const count = stats.ordered?.[String(sorting.window ?? 0)]?.[key] || 0;
      return `${count} ordered`;
    }
    return '';
  };

  const addFilter = (event) => {
    event.preventDefault();
    const name = newName.replace(/\s+/g, ' ').trim();
    if (!name) return;
    if (name.toLowerCase() === 'all' || filters.some((filter) => filter.name.toLowerCase() === name.toLowerCase())) {
      setError(`There's already a filter called "${name}".`);
      return;
    }
    const filter = { id: newFilterId(), name, products: [], sort: FOLLOW_ALL };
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
            <span>
              Add, rename or remove filters, and drag them (or use the arrows) into the order customers see them. Pick a filter to choose its products and
              their order: drag a row, or use the arrows.
            </span>
            <span>
              A filter can show only between two dates each year, like Holiday from 11-15 to 12-31. Filters with no products are hidden from customers.
            </span>
            <span>New flavors and products go at the end of All, and into the filters they belong to, until you move them.</span>
            <span>
              Any list can sort itself instead: by most ordered, customer rating or name. A filter uses <strong>Same as All</strong> unless you pick
              another order for it: its products show in All&rsquo;s order, sorted or not. Pin a product to keep it in its spot while the rest sort around
              it. Customers rate flavors from their account once an order is completed.
            </span>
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
                <li
                  key={filter.id}
                  className={`order-page-layout-filter${selected === filter.id ? ' is-selected' : ''}${filterDrag === index ? ' is-dragging' : ''}`}
                  draggable
                  onDragStart={(event) => {
                    setFilterDrag(index);
                    event.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(event) => {
                    event.preventDefault();
                    if (filterDrag !== null && filterDrag !== index) {
                      setFilters(move(filters, filterDrag, index));
                      setFilterDrag(index);
                    }
                  }}
                  onDragEnd={() => setFilterDrag(null)}
                >
                  <span className="order-page-layout-grip" aria-hidden="true">⋮⋮</span>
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

          <div className="order-page-layout-sort">
            <label>
              Order by
              <select value={sorting.sort || (current ? FOLLOW_ALL : 'manual')} onChange={(event) => changeSort({ sort: event.target.value })}>
                {(current ? [{ value: FOLLOW_ALL, label: 'Same as All' }, ...SORT_CHOICES] : SORT_CHOICES).map((choice) => (
                  <option key={choice.value} value={choice.value}>
                    {choice.label}
                  </option>
                ))}
              </select>
            </label>
            {sorting.sort === 'mostOrdered' ? (
              <label>
                Counting
                <select value={sorting.window ?? 0} onChange={(event) => changeSort({ window: Number(event.target.value) })}>
                  {WINDOW_CHOICES.map((choice) => (
                    <option key={choice.value} value={choice.value}>
                      {choice.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {followsAll ? (
              <small className="admin-muted">Shows these in All&rsquo;s order. To change that order, pick All, or choose another order for this filter.</small>
            ) : null}
            {auto && ordering ? (
              <small className="admin-muted">
                Sorts itself as orders{sorting.sort === 'rating' ? ' and ratings' : ''} come in. Pin a product (📌) to keep it in its spot; move pinned products with the arrows.
                {sorting.sort === 'rating' ? ` Products with fewer than ${MIN_RATINGS} ratings go after rated ones, most ordered first.` : ''}
              </small>
            ) : null}
          </div>

          <h3>
            {current ? current.name : 'All'} <span className="admin-muted">· {shown.length} product{shown.length === 1 ? '' : 's'}{ordering && auto ? ` · ${pinned.size} pinned` : ''}</span>
          </h3>
          {shown.length ? (
            <ol className={`order-page-layout-list${ordering && auto ? ' is-auto' : ''}`}>
              {shown.map((key, index) => {
                const isPinned = pinned.has(key);
                const movable = ordering && (!auto || isPinned);
                return (
                  <li
                    key={key}
                    className={`order-page-layout-row${dragIndex === index ? ' is-dragging' : ''}${ordering && auto && !isPinned ? ' is-sorted' : ''}${ordering && isPinned ? ' is-pinned' : ''}`}
                    draggable={movable}
                    onDragStart={(event) => {
                      if (!movable) return;
                      setDragIndex(index);
                      event.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragOver={(event) => {
                      event.preventDefault();
                      if (dragIndex !== null && dragIndex !== index) {
                        setKeys(move(shown, dragIndex, index));
                        setDragIndex(index);
                      }
                    }}
                    onDragEnd={() => setDragIndex(null)}
                  >
                    <span className="order-page-layout-grip" aria-hidden="true">{movable ? '⋮⋮' : ''}</span>
                    <span className="order-page-layout-position">{index + 1}</span>
                    <span className="order-page-layout-title">
                      {titleOf(key)}
                      <small>
                        {kindOf(key)}
                        {ordering && auto && statOf(key) ? ` · ${statOf(key)}` : ''}
                      </small>
                    </span>
                    <span className="order-page-layout-arrows">
                      {ordering && auto ? (
                        <button
                          type="button"
                          className={`order-page-layout-pin${isPinned ? ' is-on' : ''}`}
                          onClick={() => togglePin(key)}
                          aria-pressed={isPinned}
                          aria-label={isPinned ? `Unpin ${titleOf(key)}` : `Pin ${titleOf(key)} in spot ${index + 1}`}
                          title={isPinned ? 'Pinned: stays in this spot. Click to let it sort.' : 'Pin to keep it in this spot'}
                        >
                          📌
                        </button>
                      ) : null}
                      {movable ? (
                        <>
                          <button type="button" onClick={() => setKeys(move(shown, index, 0))} disabled={index === 0} aria-label={`Move ${titleOf(key)} to the top`}>
                            ⤒
                          </button>
                          <button type="button" onClick={() => setKeys(move(shown, index, index - 1))} disabled={index === 0} aria-label={`Move ${titleOf(key)} up`}>
                            ↑
                          </button>
                          <button type="button" onClick={() => setKeys(move(shown, index, index + 1))} disabled={index === shown.length - 1} aria-label={`Move ${titleOf(key)} down`}>
                            ↓
                          </button>
                          <button type="button" onClick={() => setKeys(move(shown, index, shown.length - 1))} disabled={index === shown.length - 1} aria-label={`Move ${titleOf(key)} to the bottom`}>
                            ⤓
                          </button>
                        </>
                      ) : null}
                      {current ? (
                        <button type="button" onClick={() => setKeys(keys.filter((entry) => entry !== key))} aria-label={`Take ${titleOf(key)} out of ${current.name}`}>
                          ×
                        </button>
                      ) : null}
                    </span>
                  </li>
                );
              })}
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
