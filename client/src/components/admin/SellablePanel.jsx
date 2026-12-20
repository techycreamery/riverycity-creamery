import InfoTip from './InfoTip';
import { useUnsavedChanges } from './UnsavedChanges';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { amountForSave, formatAmount } from './amounts';
import MediaManager from './MediaManager';
import { AllergenSummary } from './Allergens';
import { UnitSelect } from './CatalogPanel';
import PurchaseLines, { defaultPurchaseLines, linesForForm, linesForSave } from './PurchaseLines';
import { showcaseProducts } from '../OrderSection';
import { useTakeHomeSizeNames } from '../../lib/takeHomeSizes';

// What the shop sells: ice cream products (which can use recipes), merchandise,
// drinks and anything else. Stored as catalog items of type "sellable".

const money = (value, digits = 2) =>
  value == null ? '—' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
const unitMoney = (value) => (value == null ? '—' : money(value, value > 0 && value < 1 ? 4 : 2));
const percent = (value) => (value == null ? '' : `${Math.round(value * 100)}%`);

const KINDS = [
  ['ice-cream', 'Ice cream'],
  ['drink', 'Drinks'],
  ['merchandise', 'Merchandise'],
  ['other', 'Other']
];
const KIND_LABEL = { 'ice-cream': 'Ice cream', drink: 'Drink', merchandise: 'Merchandise', other: 'Other' };
const PLACEHOLDER = {
  'ice-cream': ['Chocolate', 'Ice cream, Sorbet, Pet treats...'],
  drink: ['Root Beer, 12 oz can', 'Sodas, Coffee, Floats...'],
  merchandise: ['Steel Barrel T-shirt', 'Apparel, Stickers, Mugs...'],
  other: ['Gift card', '']
};

const blank = (kind) => ({
  type: 'sellable',
  kind,
  name: '',
  category: kind === 'ice-cream' ? 'Ice cream' : '',
  sku: '',
  price: '',
  cost: '',
  supplierId: '',
  supplier: '',
  onHand: '',
  components: [],
  notes: '',
  media: [],
  active: true,
  siteFlavor: '',
  recipeId: '',
  lines: kind === 'ice-cream' ? defaultPurchaseLines() : []
});
// The flavors on the website, for "Sells on the website as".
const SITE_FLAVORS = showcaseProducts.filter((product) => product.kind === 'take-home').map((product) => product.title);

function SellablePanel({ request, canEdit, authHeaders, mode = 'products' }) {
  const sizeNames = useTakeHomeSizeNames();
  const merchMode = mode === 'merchandise';
  const [items, setItems] = useState([]);
  const [units, setUnits] = useState([]);
  const [dimensions, setDimensions] = useState({});
  const [suppliers, setSuppliers] = useState([]);
  const [kindFilter, setKindFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [managingCategories, setManagingCategories] = useState(false);
  const [categoryEdits, setCategoryEdits] = useState({});
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [form, setForm] = useState(null);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [sortBy, setSortBy] = useState('name');
  const [orphans, setOrphans] = useState([]);
  const previewTimer = useRef(null);

  const load = useCallback(async () => {
    try {
      const payload = await request('/catalog');
      setItems(payload.items || []);
      setOrphans(payload.orderedWithoutProduct || []);
      setUnits(payload.units || []);
      setDimensions(payload.dimensions || {});
      const supplierPayload = await request('/suppliers');
      setSuppliers(supplierPayload.suppliers || []);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);

  useEffect(() => {
    load();
  }, [load]);

  const itemById = useMemo(() => Object.fromEntries(items.map((item) => [item._id, item])), [items]);
  const selected = itemById[selectedId] || null;
  const recipes = items.filter((item) => item.type === 'product');
  const ingredients = items.filter((item) => item.type === 'ingredient');

  const inKind = (item) => item.type === 'sellable' && (merchMode ? item.kind === 'merchandise' : kindFilter === 'all' || item.kind === kindFilter);
  const categoryKey = (name) => String(name || '').trim().toLowerCase();
  // Every category in use (any case counts as the same one), with how many products
  // are in it, overall and in the kind shown now.
  const categories = useMemo(() => {
    const byKey = new Map();
    for (const item of items) {
      if (item.type !== 'sellable' || !String(item.category || '').trim()) continue;
      const key = categoryKey(item.category);
      if (!byKey.has(key)) byKey.set(key, { key, name: item.category.trim(), count: 0, shown: 0 });
      const entry = byKey.get(key);
      entry.count += 1;
      if (inKind(item)) entry.shown += 1;
    }
    return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [items, kindFilter, merchMode]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownCategories = categories.filter((entry) => entry.shown);
  const activeCategory = shownCategories.some((entry) => entry.key === categoryFilter) ? categoryFilter : '';

  const renameCategory = async (entry, to) => {
    const next = String(to || '').replace(/\s+/g, ' ').trim();
    if (next === entry.name) return;
    if (!next && !window.confirm(`Remove the "${entry.name}" category? Its ${entry.count} product${entry.count === 1 ? '' : 's'} stay, with no category.`)) return;
    const merging = next && categories.find((other) => other.key === categoryKey(next) && other.key !== entry.key);
    if (merging && !window.confirm(`"${merging.name}" already exists. Move ${entry.count} product${entry.count === 1 ? '' : 's'} from "${entry.name}" into it?`)) return;
    setError('');
    try {
      const { updated } = await request('/catalog/categories/rename', { method: 'POST', body: { from: entry.name, to: next } });
      setCategoryEdits((current) => ({ ...current, [entry.key]: undefined }));
      if (categoryFilter === entry.key) setCategoryFilter(next ? categoryKey(next) : '');
      if (form && categoryKey(form.category) === entry.key) setForm((current) => ({ ...current, category: next }));
      await load();
      setNote(next ? `Renamed on ${updated} product${updated === 1 ? '' : 's'}.` : `Removed from ${updated} product${updated === 1 ? '' : 's'}.`);
    } catch (renameError) {
      setError(renameError.message);
    }
  };

  const visible = items.filter((item) => {
    if (!inKind(item)) return false;
    if (activeCategory && categoryKey(item.category) !== activeCategory) return false;
    const query = search.trim().toLowerCase();
    return !query || [item.name, item.category, item.sku, item.supplier].join(' ').toLowerCase().includes(query);
  });
  if (sortBy === 'ordered') visible.sort((a, b) => (b.ordered || 0) - (a.ordered || 0) || a.name.localeCompare(b.name));
  const sizeBreakdown = (item) =>
    Object.entries(item.orderedBySize || {})
      .sort(([a], [b]) => sizeNames.indexOf(a) - sizeNames.indexOf(b))
      .map(([size, count]) => `${count} ${size.toLowerCase()}${count === 1 ? '' : 's'}`)
      .join(', ');

  const dirtyKey = (value) => (value ? JSON.stringify(value) : '');
  const [baseline, setBaseline] = useState('');
  const openForm = (next) => {
    setForm(next);
    setBaseline(dirtyKey(next));
  };
  const isDirty = Boolean(form) && canEdit && dirtyKey(form) !== baseline;

  const startNew = (kind) => {
    setSelectedId('');
    openForm(blank(kind));
    setPreview(null);
    setError('');
    setNote('');
  };

  const startEdit = (item) => {
    setSelectedId(item._id);
    setError('');
    setNote('');
    setPreview(null);
    openForm({
      type: 'sellable',
      kind: item.kind || 'other',
      name: item.name,
      category: item.category || '',
      sku: item.sku || '',
      price: item.price == null ? '' : String(item.price),
      cost: item.cost == null ? '' : String(item.cost),
      supplierId: item.supplierId || '',
      supplier: item.supplier || '',
      onHand: item.onHand == null ? '' : String(item.onHand),
      components: (item.components || []).map((line) => ({ ...line, quantity: formatAmount(line.quantity, line.unit) })),
      notes: item.notes || '',
      media: item.media || [],
      active: item.active !== false,
      siteFlavor: item.siteFlavor || '',
      recipeId: item.recipeId || '',
      lines: linesForForm(item.sizes)
    });
  };

  const forSave = ({ lines: _lines, ...current }) => ({
    ...current,
    components: current.components.map((line) => ({ ...line, quantity: amountForSave(line.quantity) })),
    sizes: linesForSave(_lines || [])
  });

  // Live cost while editing.
  const costKey = form ? JSON.stringify([form.name, form.cost, form.price, form.components, form.recipeId, form.lines]) : '';
  useEffect(() => {
    if (!form) return undefined;
    clearTimeout(previewTimer.current);
    previewTimer.current = setTimeout(async () => {
      try {
        const { media: _media, ...draft } = forSave(form);
        const payload = await request('/catalog/preview', { method: 'POST', body: { ...draft, name: draft.name || 'Draft', id: selectedId || '__draft__' } });
        setPreview(payload.item ? payload.item : { previewError: payload.error });
      } catch {
        setPreview(null);
      }
    }, 300);
    return () => clearTimeout(previewTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [costKey, selectedId, request]);

  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  // The other product already selling a website flavor, if any.
  const siteFlavorOwner = (flavor) => items.find((item) => item.type === 'sellable' && item._id !== selectedId && item.siteFlavor === flavor)?.name || '';
  const applyLinesToAll = async () => {
    const count = items.filter((item) => item.type === 'sellable' && item.kind === 'ice-cream' && item._id !== selectedId).length;
    if (!window.confirm(`Give all ${count} other ice cream products these sizes, prices, amounts and icons? Their own sizes are replaced, and the website changes right away.`)) return;
    setError('');
    setNote('');
    try {
      const result = await request(`/catalog/${selectedId}/apply-lines`, { method: 'POST' });
      await load();
      setNote(`Updated ${result.updated} product${result.updated === 1 ? '' : 's'}.${result.skipped?.length ? ` Not changed (their recipe is measured another way): ${result.skipped.join(', ')}.` : ''}`);
    } catch (applyError) {
      setError(applyError.message);
    }
  };
  const setLine = (index, changes) => setForm((current) => ({ ...current, components: current.components.map((line, i) => (i === index ? { ...line, ...changes } : line)) }));
  const addLine = () => setForm((current) => ({ ...current, components: [...current.components, { itemId: '', quantity: '1', unit: 'pint' }] }));
  const removeLine = (index) => setForm((current) => ({ ...current, components: current.components.filter((_, i) => i !== index) }));
  const pickLineItem = (index, itemId) => {
    const used = itemById[itemId];
    setLine(index, { itemId, unit: used ? (used.type === 'product' ? used.yieldUnit : used.unit) : 'each' });
  };

  const save = (event) => {
    event.preventDefault();
    saveForm();
  };
  const saveForm = async () => {
    setError('');
    setNote('');
    try {
      const body = forSave(form);
      const payload = selectedId
        ? await request(`/catalog/${selectedId}`, { method: 'PATCH', body })
        : await request('/catalog', { method: 'POST', body });
      await load();
      setSelectedId(payload.item._id);
      setBaseline(dirtyKey(form));
      setNote('Saved.');
      return true;
    } catch (saveError) {
      setError(saveError.message);
      return false;
    }
  };
  const { guard, dialog: unsavedDialog } = useUnsavedChanges({ isDirty, onSave: saveForm, name: form?.name });
  const closeForm = () =>
    guard(() => {
      setForm(null);
      setSelectedId('');
      setBaseline('');
    });

  const remove = async () => {
    if (!window.confirm(`Delete ${selected.name}?`)) return;
    setError('');
    try {
      await request(`/catalog/${selected._id}`, { method: 'DELETE' });
      setSelectedId('');
      setForm(null);
      await load();
    } catch (removeError) {
      setError(removeError.message);
    }
  };

  const title = merchMode ? 'Merchandise' : 'Products';
  const unitOf = (item) => (item.type === 'product' ? item.yieldUnit : item.unit);

  return (
    <div className={`admin-split${form || error ? '' : ' is-single'}`}>
      {unsavedDialog}
      <div className="admin-card admin-split-list">
        <div className="admin-panel-head">
          <div className="info-tip-heading">
            <h2>{title}</h2>
            {merchMode ? (
              <InfoTip label="About merchandise" title="Merchandise">
                <span>Merchandise is anything you sell that isn&rsquo;t food: apparel, stickers, mugs, gift cards. Enter what one costs you to buy and what it sells for, and keep count of how many you have.</span>
              </InfoTip>
            ) : (
              <InfoTip label="About products" title="Products">
                <span>
                  <strong>Products</strong> are what you sell. An ice cream product can use your <strong>recipes</strong>: a Chocolate Pint uses 1 pint of the Chocolate recipe and a pint container, and its cost is worked out from them.
                </span>
                <span>Drinks and merchandise you buy in (a can of soda, a T-shirt) just need what one costs you. A product can have both, such as a float made from a soda and a scoop.</span>
                <span>The count on each one is how many have been ordered, not counting cancelled orders.</span>
              </InfoTip>
            )}
          </div>
          {canEdit ? (
            <button type="button" className="admin-button admin-button-primary" onClick={() => guard(() => startNew(merchMode ? 'merchandise' : 'ice-cream'))}>
              + {merchMode ? 'Merchandise' : 'Product'}
            </button>
          ) : null}
        </div>
        {merchMode ? null : (
          <div className="admin-segmented admin-segmented-wrap" role="group" aria-label="Show">
            {[['all', 'All'], ...KINDS].map(([id, label]) => (
              <button key={id} type="button" className={kindFilter === id ? 'is-active' : ''} onClick={() => setKindFilter(id)}>
                {label}
              </button>
            ))}
          </div>
        )}
        {shownCategories.length ? (
          <div className="sellable-categories">
            <div className="sellable-category-chips" role="group" aria-label="Category">
              <span className="admin-muted">Category</span>
              <button type="button" className={!activeCategory ? 'is-active' : ''} onClick={() => setCategoryFilter('')}>
                All
              </button>
              {shownCategories.map((entry) => (
                <button key={entry.key} type="button" className={activeCategory === entry.key ? 'is-active' : ''} onClick={() => setCategoryFilter(entry.key)}>
                  {entry.name} <small>{entry.shown}</small>
                </button>
              ))}
              {canEdit ? (
                <button type="button" className="admin-link-button" onClick={() => setManagingCategories((open) => !open)} aria-expanded={managingCategories}>
                  {managingCategories ? 'Done' : 'Edit categories'}
                </button>
              ) : null}
            </div>
            {managingCategories && canEdit ? (
              <div className="sellable-category-manager">
                <p className="admin-muted">
                  Rename a category to change it on every product in it, or remove it. To add one, type a new name in a product&rsquo;s Category box.
                </p>
                <ul>
                  {categories.map((entry) => {
                    const value = categoryEdits[entry.key] ?? entry.name;
                    return (
                      <li key={entry.key}>
                        <input
                          value={value}
                          maxLength={60}
                          onChange={(event) => setCategoryEdits((current) => ({ ...current, [entry.key]: event.target.value }))}
                          onKeyDown={(event) => event.key === 'Enter' && value.trim() && renameCategory(entry, value)}
                          aria-label={`Rename ${entry.name}`}
                        />
                        <span className="admin-muted">
                          {entry.count} product{entry.count === 1 ? '' : 's'}
                        </span>
                        <button type="button" className="admin-button" disabled={!value.trim() || value.trim() === entry.name} onClick={() => renameCategory(entry, value)}>
                          Rename
                        </button>
                        <button type="button" className="admin-link-button" onClick={() => renameCategory(entry, '')}>
                          Remove
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="sellable-search-row">
          <input className="admin-search" type="search" placeholder="Search name, category, SKU or supplier" value={search} onChange={(event) => setSearch(event.target.value)} />
          <select value={sortBy} onChange={(event) => setSortBy(event.target.value)} aria-label="Sort products">
            <option value="name">Name A–Z</option>
            <option value="ordered">Most ordered</option>
          </select>
        </div>
        {!visible.length && !search ? (
          <p className="admin-muted">
            {merchMode
              ? 'No merchandise yet. Add T-shirts, stickers, mugs and anything else you sell that isn’t food.'
              : 'Nothing here yet. Add what you sell: pints and cakes (built from your recipes), drinks, merchandise and anything else.'}
          </p>
        ) : null}
        {!merchMode && orphans.length ? (
          <details className="sellable-orphans">
            <summary>
              {orphans.reduce((sum, entry) => sum + entry.ordered, 0)} ordered item{orphans.reduce((sum, entry) => sum + entry.ordered, 0) === 1 ? '' : 's'} have no product here
            </summary>
            <p className="admin-muted">Add a product named after the flavor (for example &ldquo;{orphans[0].name} Pint&rdquo;) to count these.</p>
            <ul>
              {orphans.map((entry) => (
                <li key={entry.name}>
                  {entry.name}: <strong>{entry.ordered}</strong>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        <div className="admin-rows">
          {visible.map((item) => {
            const thumb = (item.media || []).find((entry) => entry.type === 'image');
            return (
              <button key={item._id} type="button" className={`admin-row${item._id === selectedId ? ' is-selected' : ''}`} onClick={() => item._id !== selectedId && guard(() => startEdit(item))}>
                {thumb ? <img className="admin-row-thumb" src={thumb.url} alt="" loading="lazy" /> : null}
                <span className="admin-row-main">
                  <strong>
                    {item.name}
                    {item.active === false ? <span className="recipe-stage recipe-stage-archived">Not selling</span> : null}
                  </strong>
                  <span>
                    {KIND_LABEL[item.kind] || 'Other'}
                    {item.category ? ` · ${item.category}` : ''}
                    {item.sku ? ` · ${item.sku}` : ''}
                    {item.onHand != null ? ` · ${item.onHand} on hand` : ''}
                    {item.kind === 'ice-cream' && !item.recipeId ? ' · No recipe yet' : ''}
                  </span>
                </span>
                <span className="admin-row-side">
                  <span className={`sellable-ordered${item.ordered ? '' : ' is-zero'}`} title={sizeBreakdown(item) || undefined}>
                    {item.ordered || 0} ordered
                  </span>
                  <span>
                    {item.sizes?.length
                      ? item.sizes.map((line) => `${line.short || line.name} ${money(line.price)}`).join(' · ')
                      : item.price != null
                        ? `Sells ${money(item.price)}`
                        : 'No price yet'}
                  </span>
                  {item.costError ? (
                    <span className="admin-muted">{item.costError === 'No cost yet' || item.costError === 'No recipe chosen' ? 'No cost yet' : 'Cost incomplete'}</span>
                  ) : (
                    <span>
                      {item.sizes?.length ? `${item.sizes[0].name} costs` : 'Costs'} {unitMoney(item.unitCost)}
                      {item.margin != null ? ` · ${percent(item.margin)} margin` : ''}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {form || error ? (
      <div className="admin-card admin-split-detail">
        {!form ? null : (
          <form className="admin-form-card" onSubmit={save}>
            <div className="admin-panel-head">
              <h2>{selectedId ? form.name || 'Edit' : `New ${merchMode ? 'merchandise' : 'product'}`}</h2>
              <span className="recipe-head-side">
                <span className="admin-pill">{KIND_LABEL[form.kind]}</span>
                <button type="button" className="admin-close-x" onClick={closeForm} aria-label="Close">
                  ×
                </button>
              </span>
            </div>
            {selected ? (
              <p className="sellable-ordered-summary">
                <strong>{selected.ordered || 0}</strong> ordered
                {selected.orderCount ? ` across ${selected.orderCount} order${selected.orderCount === 1 ? '' : 's'}` : ''}
                {sizeBreakdown(selected) ? ` (${sizeBreakdown(selected)})` : ''}
                <span className="admin-muted"> · cancelled orders not counted</span>
              </p>
            ) : null}
            <div className="admin-field-row">
              <label>
                Name
                <input value={form.name} onChange={(event) => set('name', event.target.value)} required disabled={!canEdit} placeholder={PLACEHOLDER[form.kind][0]} />
              </label>
              <label>
                Type
                <select value={form.kind} onChange={(event) => set('kind', event.target.value)} disabled={!canEdit}>
                  {KINDS.map(([id]) => (
                    <option key={id} value={id}>
                      {KIND_LABEL[id]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="admin-field-row">
              <label>
                Category
                <input value={form.category} onChange={(event) => set('category', event.target.value)} disabled={!canEdit} placeholder={PLACEHOLDER[form.kind][1]} list="sellable-category-list" maxLength={60} />
                <datalist id="sellable-category-list">
                  {categories.map((entry) => (
                    <option key={entry.key} value={entry.name} />
                  ))}
                </datalist>
                {form.category.trim() && !categories.some((entry) => entry.key === categoryKey(form.category)) ? (
                  <small className="admin-muted">New category: saves with this product.</small>
                ) : null}
              </label>
              <label>
                SKU (optional)
                <input value={form.sku} onChange={(event) => set('sku', event.target.value)} disabled={!canEdit} placeholder="SB-TEE-M" />
              </label>
            </div>
            {form.kind === 'ice-cream' ? (
              <>
                <div className="admin-field-row">
                  <label>
                    Recipe
                    <select value={form.recipeId} onChange={(event) => set('recipeId', event.target.value)} disabled={!canEdit}>
                      <option value="">Choose the recipe it's filled with…</option>
                      {recipes.map((item) => (
                        <option key={item._id} value={item._id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Sells on the website as
                    <select value={form.siteFlavor} onChange={(event) => set('siteFlavor', event.target.value)} disabled={!canEdit}>
                      <option value="">Not on the website</option>
                      {form.siteFlavor && !SITE_FLAVORS.includes(form.siteFlavor) ? <option value={form.siteFlavor}>{form.siteFlavor} (not on the site now)</option> : null}
                      {SITE_FLAVORS.map((flavor) => {
                        const taken = siteFlavorOwner(flavor);
                        return (
                          <option key={flavor} value={flavor} disabled={Boolean(taken)}>
                            {flavor}
                            {taken ? ` (${taken})` : ''}
                          </option>
                        );
                      })}
                    </select>
                  </label>
                </div>
                {form.recipeId && itemById[form.recipeId] ? (
                  <p className="admin-muted sellable-recipe-link">
                    Filled with <strong>{itemById[form.recipeId].name}</strong>
                    {itemById[form.recipeId].costError ? ` · its cost is incomplete (${itemById[form.recipeId].costError})` : ''}
                  </p>
                ) : null}
                <PurchaseLines
                  lines={form.lines}
                  onChange={(next) => set('lines', next)}
                  units={units}
                  dimensions={dimensions}
                  recipe={itemById[form.recipeId] || null}
                  costs={preview?.purchaseLines || []}
                  canEdit={canEdit}
                  authHeaders={authHeaders}
                  onWebsite={Boolean(form.siteFlavor)}
                  applyAll={selectedId && !isDirty && canEdit && form.lines.length ? applyLinesToAll : null}
                />
                <div className="admin-field-row">
                  <label>
                    On hand
                    <input type="number" min="0" step="any" value={form.onHand} onChange={(event) => set('onHand', event.target.value)} disabled={!canEdit} placeholder="Not tracked" />
                  </label>
                  <span />
                </div>
              </>
            ) : (
              <>
              <div className="admin-field-row">
                <label>
                  Sells for (each)
                  <input type="number" min="0" step="0.01" value={form.price} onChange={(event) => set('price', event.target.value)} disabled={!canEdit} placeholder="7.95" />
                </label>
                <label>
                  On hand
                  <input type="number" min="0" step="any" value={form.onHand} onChange={(event) => set('onHand', event.target.value)} disabled={!canEdit} placeholder="Not tracked" />
                </label>
              </div>
  
              <div className="admin-recipe">
                <h3>Made with</h3>
                <p className="admin-muted">
                  {form.kind === 'ice-cream'
                    ? 'Choose the recipes and ingredients one of these uses, such as 1 pint of a recipe plus its container.'
                    : 'Optional. Add recipes or ingredients if you make it here; leave it empty if you buy it in.'}
                </p>
                {form.components.map((line, index) => {
                  const used = itemById[line.itemId];
                  const dimension = used ? (used.lineDimensions?.length ? used.lineDimensions : units.find((unit) => unit.id === unitOf(used))?.dimension) : undefined;
                  const lineCost = preview?.lines?.[index]?.cost;
                  return (
                    <div className="admin-recipe-line" key={index}>
                      <select value={line.itemId} onChange={(event) => pickLineItem(index, event.target.value)} aria-label="Recipe or ingredient" disabled={!canEdit}>
                        <option value="">Choose...</option>
                        <optgroup label="Recipes">
                          {recipes.map((item) => (
                            <option key={item._id} value={item._id}>
                              {item.name}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Ingredients">
                          {ingredients.map((item) => (
                            <option key={item._id} value={item._id}>
                              {item.name}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                      <input type="text" inputMode="decimal" value={line.quantity} onChange={(event) => setLine(index, { quantity: event.target.value })} aria-label="Amount" disabled={!canEdit} />
                      <UnitSelect units={units} dimensions={dimensions} value={line.unit} onChange={(value) => setLine(index, { unit: value })} dimension={dimension} ariaLabel="Unit" />
                      <span className="admin-recipe-cost">{lineCost == null ? '' : money(lineCost)}</span>
                      {canEdit ? (
                        <button type="button" className="admin-link-button" onClick={() => removeLine(index)} aria-label="Remove line">
                          Remove
                        </button>
                      ) : null}
                    </div>
                  );
                })}
                {canEdit ? (
                  <button type="button" className="admin-button" onClick={addLine}>
                    + Add recipe or ingredient
                  </button>
                ) : null}
              </div>
  
              <div className="admin-field-row">
                <label>
                  {form.components.length ? 'Extra cost to buy (each, optional)' : 'Costs you to buy (each)'}
                  <input type="number" min="0" step="0.01" value={form.cost} onChange={(event) => set('cost', event.target.value)} disabled={!canEdit} placeholder={form.kind === 'drink' ? '0.85' : '6.50'} />
                </label>
                <label>
                  Supplier
                  <select
                    value={form.supplierId}
                    onChange={(event) => {
                      const supplier = suppliers.find((entry) => entry._id === event.target.value);
                      setForm((current) => ({ ...current, supplierId: event.target.value, supplier: supplier ? supplier.name : '' }));
                    }}
                    disabled={!canEdit}
                  >
                    <option value="">None</option>
                    {suppliers.map((supplier) => (
                      <option key={supplier._id} value={supplier._id}>
                        {supplier.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
  
              <div className="admin-cost-callout">
                {preview?.previewError ? (
                  <span className="admin-muted">{preview.previewError}</span>
                ) : preview?.costError ? (
                  <span className={preview.costError === 'No cost yet' ? 'admin-muted' : 'admin-overdue'}>
                    {preview.costError === 'No cost yet' ? 'Add what it’s made with or what it costs to buy, and the cost shows here.' : preview.costError}
                  </span>
                ) : preview ? (
                  <>
                    Costs <strong>{unitMoney(preview.unitCost)}</strong> each
                    {Number(form.price) > 0 && preview.unitCost != null ? (
                      <>
                        {' '}
                        · profit <strong>{money(Number(form.price) - preview.unitCost)}</strong> ({percent((Number(form.price) - preview.unitCost) / Number(form.price))} margin)
                      </>
                    ) : null}
                  </>
                ) : (
                  'Cost appears here as you fill this in.'
                )}
              </div>
  
              </>
            )}

            {form.recipeId || form.components.some((line) => line.itemId) ? (
              <AllergenSummary
                allergens={(preview?.containsAllergens ? preview : selected)?.containsAllergens || null}
                notes={(preview?.containsAllergens ? preview : selected)?.allergenNotes || []}
                empty={form.recipeId ? 'None of its recipe’s ingredients list an allergen.' : 'None of its ingredients list an allergen.'}
              />
            ) : null}

            <label className="admin-inline-check">
              <input type="checkbox" checked={form.active} onChange={(event) => set('active', event.target.checked)} disabled={!canEdit} />
              Currently selling
            </label>

            <MediaManager media={form.media || []} onChange={(next) => set('media', next)} authHeaders={authHeaders} canEdit={canEdit} />

            <label>
              Notes
              <textarea rows={3} value={form.notes} onChange={(event) => set('notes', event.target.value)} disabled={!canEdit} />
            </label>

            {canEdit ? (
              <div className="admin-actions">
                <button type="submit" className="admin-button admin-button-primary">
                  {selectedId ? 'Save' : 'Add'}
                </button>
                <button type="button" className="admin-button" onClick={closeForm}>
                  Cancel
                </button>
                {selectedId ? (
                  <button type="button" className="admin-link-button" onClick={remove}>
                    Delete
                  </button>
                ) : null}
              </div>
            ) : (
              <p className="admin-muted">Only owners and managers can change products.</p>
            )}
            {note ? <p className="admin-success">{note}</p> : null}
          </form>
        )}
        {error ? <p className="account-error">{error}</p> : null}
      </div>
      ) : null}
    </div>
  );
}

export default SellablePanel;
