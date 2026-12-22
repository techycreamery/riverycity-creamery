import ItemPicker from './ItemPicker';
import PaneDivider from './PaneDivider';
import InfoTip from './InfoTip';
import { useUnsavedChanges } from './UnsavedChanges';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { amountForSave, formatAmount } from './amounts';
import MediaManager from './MediaManager';
import SellingSettings from './SellingSettings';
import SitePhotosPicker from './SitePhotosPicker';
import { AllergenSummary } from './Allergens';
import { UnitSelect } from './CatalogPanel';
import PurchaseLines, { defaultPurchaseLines, linesForForm, linesForSave } from './PurchaseLines';
import { showcaseProducts } from '../OrderSection';
import { useTakeHomeSizeNames } from '../../lib/takeHomeSizes';

// What the shop sells, in categories staff manage (Ice cream, Drinks,
// Merchandise...), each made here or bought in, plus free tags (Sorbet, Pet
// treats). Stored as catalog items of type "sellable".

const money = (value, digits = 2) =>
  value == null ? '—' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
const unitMoney = (value) => (value == null ? '—' : money(value, value > 0 && value < 1 ? 4 : 2));
const percent = (value) => (value == null ? '' : `${Math.round(value * 100)}%`);

// A category's products are made here (a recipe, sold in sizes) or bought in
// (what one costs, one price). Their kind follows: 'ice-cream' or 'other'.
const MODE_LABEL = { made: 'Made here', bought: 'Bought in' };
const kindFor = (category) => (category?.mode === 'made' ? 'ice-cream' : 'other');
const PLACEHOLDER = { 'ice-cream': 'Chocolate', other: 'Root Beer, 12 oz can' };
const tagKey = (name) => String(name || '').trim().toLowerCase();

const blank = (category) => ({
  type: 'sellable',
  kind: kindFor(category),
  categoryId: category?._id || '',
  pricingCategoryId: '',
  options: [],
  tags: [],
  name: '',
  sku: '',
  price: '',
  cost: '',
  supplierId: '',
  supplier: '',
  onHand: '',
  reorderAt: '',
  fillTo: '',
  components: [],
  notes: '',
  media: [],
  onlineSale: true,
  inStoreSale: true,
  available: true,
  unavailableReasonId: '',
  sitePhotos: [],
  photoStyle: 'hover',
  siteFlavor: '',
  recipeId: '',
  lines: kindFor(category) === 'ice-cream' ? defaultPurchaseLines() : []
});
// The flavors on the website, for "Sells on the website as".
const SITE_FLAVORS = showcaseProducts.filter((product) => product.kind === 'take-home').map((product) => product.title);

// A product's row: where it sells, and whether it can be bought now.
function saleBadges(item, reasons) {
  const online = item.onlineSale === undefined ? item.active !== false : item.onlineSale;
  const inStore = item.inStoreSale === undefined ? item.active !== false : item.inStoreSale;
  const badges = [];
  if (!online && !inStore) badges.push(['Not selling', 'recipe-stage-archived']);
  else if (!online) badges.push(['In store only', 'recipe-stage-testing']);
  else if (!inStore) badges.push(['Online only', 'recipe-stage-testing']);
  if (item.available === false) badges.push([reasons.find((reason) => reason._id === item.unavailableReasonId)?.name || 'Unavailable', 'recipe-stage-unavailable']);
  return badges.map(([text, tone]) => (
    <span key={text} className={`recipe-stage ${tone}`}>
      {text}
    </span>
  ));
}

function SellablePanel({ request, canEdit, authHeaders }) {
  const sizeNames = useTakeHomeSizeNames();
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [reasons, setReasons] = useState([]);
  const [pricingCategories, setPricingCategories] = useState([]);
  const [units, setUnits] = useState([]);
  const [dimensions, setDimensions] = useState({});
  const [suppliers, setSuppliers] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [tagFilter, setTagFilter] = useState('');
  const [managingCategories, setManagingCategories] = useState(false);
  const [categoryEdits, setCategoryEdits] = useState({});
  const [newCategory, setNewCategory] = useState({ name: '', mode: 'bought' });
  const [managingTags, setManagingTags] = useState(false);
  const [tagEdits, setTagEdits] = useState({});
  const [tagDraft, setTagDraft] = useState('');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [form, setForm] = useState(null);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [sortBy, setSortBy] = useState('name');
  const [orphans, setOrphans] = useState([]);
  // The store counts and "Available here" are for, when there are several.
  const [stockStore, setStockStore] = useState(null);
  const [stockStoreCount, setStockStoreCount] = useState(0);
  const previewTimer = useRef(null);

  const load = useCallback(async () => {
    try {
      const payload = await request('/catalog');
      setItems(payload.items || []);
      setCategories(payload.categories || []);
      setReasons(payload.unavailableReasons || []);
      setPricingCategories(payload.pricingCategories || []);
      setOrphans(payload.orderedWithoutProduct || []);
      setStockStore(payload.stockStore || null);
      setStockStoreCount((payload.stockStores || []).length);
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
  const ingredients = items.filter((item) => item.type === 'ingredient' && !item.supply);
  const supplies = items.filter((item) => item.supply);

  const categoryById = useMemo(() => Object.fromEntries(categories.map((entry) => [entry._id, entry])), [categories]);
  const products = items.filter((item) => item.type === 'sellable');
  const categoryOf = (item) => categoryById[item.categoryId] || null;
  const countIn = (id) => products.filter((item) => (id === 'none' ? !categoryOf(item) : item.categoryId === id)).length;
  const uncategorized = countIn('none');
  const activeCategory = categoryFilter === 'all' || categoryFilter === 'none' || categoryById[categoryFilter] ? categoryFilter : 'all';
  const inCategory = (item) => activeCategory === 'all' || (activeCategory === 'none' ? !categoryOf(item) : item.categoryId === activeCategory);

  // Every tag in use (any case counts as the same one), with how many products
  // have it, overall and in the category shown now.
  const tags = useMemo(() => {
    const byKey = new Map();
    for (const item of products) {
      for (const tag of item.tags || []) {
        const key = tagKey(tag);
        if (!byKey.has(key)) byKey.set(key, { key, name: tag, count: 0, shown: 0 });
        const entry = byKey.get(key);
        entry.count += 1;
        if (inCategory(item)) entry.shown += 1;
      }
    }
    return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [items, activeCategory, categories]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownTags = tags.filter((entry) => entry.shown);
  const activeTag = shownTags.some((entry) => entry.key === tagFilter) ? tagFilter : '';

  const renameTag = async (entry, to) => {
    const next = String(to || '').replace(/\s+/g, ' ').trim();
    if (next === entry.name) return;
    if (!next && !window.confirm(`Remove the "${entry.name}" tag from its ${entry.count} product${entry.count === 1 ? '' : 's'}?`)) return;
    const merging = next && tags.find((other) => other.key === tagKey(next) && other.key !== entry.key);
    if (merging && !window.confirm(`"${merging.name}" already exists. Merge ${entry.count} product${entry.count === 1 ? '' : 's'} tagged "${entry.name}" into it?`)) return;
    setError('');
    try {
      const { updated } = await request('/catalog/tags/rename', { method: 'POST', body: { from: entry.name, to: next } });
      setTagEdits((current) => ({ ...current, [entry.key]: undefined }));
      if (tagFilter === entry.key) setTagFilter(next ? tagKey(next) : '');
      await load();
      setNote(next ? `Renamed on ${updated} product${updated === 1 ? '' : 's'}.` : `Removed from ${updated} product${updated === 1 ? '' : 's'}.`);
    } catch (renameError) {
      setError(renameError.message);
    }
  };

  const categoryRequest = async (path, options, done) => {
    setError('');
    try {
      const payload = await request(path, options);
      if (payload.categories) setCategories(payload.categories);
      if (done) await done(payload);
      return payload;
    } catch (categoryError) {
      setError(categoryError.message);
      return null;
    }
  };
  const addCategory = (event) => {
    event.preventDefault();
    if (!newCategory.name.trim()) return;
    categoryRequest('/product-categories', { method: 'POST', body: newCategory }, () => setNewCategory({ name: '', mode: 'bought' }));
  };
  const saveCategoryName = (category) => {
    const name = (categoryEdits[category._id] ?? category.name).trim();
    if (!name || name === category.name) return;
    categoryRequest(`/product-categories/${category._id}`, { method: 'PATCH', body: { name } }, () => setCategoryEdits((current) => ({ ...current, [category._id]: undefined })));
  };
  const changeCategoryMode = (category, mode) => {
    const count = countIn(category._id);
    if (
      count &&
      !window.confirm(
        mode === 'made'
          ? `Make "${category.name}" made here? Its ${count} product${count === 1 ? '' : 's'} switch to a recipe and sizes.`
          : `Make "${category.name}" bought in? Its ${count} product${count === 1 ? '' : 's'} switch to one price and a cost to buy; their sizes stop showing.`
      )
    )
      return;
    categoryRequest(`/product-categories/${category._id}`, { method: 'PATCH', body: { mode } }, () => load());
  };
  const moveCategory = (index, to) => {
    if (to < 0 || to >= categories.length) return;
    const ids = categories.map((entry) => entry._id);
    const [id] = ids.splice(index, 1);
    ids.splice(to, 0, id);
    categoryRequest('/product-categories/order', { method: 'PUT', body: { ids } });
  };
  const deleteCategory = (category) => {
    if (!window.confirm(`Delete the "${category.name}" category?`)) return;
    categoryRequest(`/product-categories/${category._id}`, { method: 'DELETE' }, () => activeCategory === category._id && setCategoryFilter('all'));
  };

  const visible = products.filter((item) => {
    if (!inCategory(item)) return false;
    if (activeTag && !(item.tags || []).some((tag) => tagKey(tag) === activeTag)) return false;
    const query = search.trim().toLowerCase();
    return !query || [item.name, categoryOf(item)?.name, ...(item.tags || []), item.sku, item.supplier].join(' ').toLowerCase().includes(query);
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

  const startNew = () => {
    setSelectedId('');
    openForm(blank(categoryById[activeCategory] || categories[0] || null));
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
      categoryId: categoryOf(item) ? item.categoryId : '',
      pricingCategoryId: item.pricingCategoryId || '',
      options: (item.options || []).map((option) => ({ name: option.name, values: [...option.values] })),
      tags: item.tags || [],
      name: item.name,
      sku: item.sku || '',
      price: item.price == null ? '' : String(item.price),
      cost: item.cost == null ? '' : String(item.cost),
      supplierId: item.supplierId || '',
      supplier: item.supplier || '',
      onHand: item.onHand == null ? '' : String(item.onHand),
      reorderAt: item.reorderAt == null ? '' : String(item.reorderAt),
      fillTo: item.fillTo == null ? '' : String(item.fillTo),
      components: (item.components || []).map((line) => ({ ...line, quantity: formatAmount(line.quantity, line.unit) })),
      notes: item.notes || '',
      media: item.media || [],
      onlineSale: item.onlineSale === undefined ? item.active !== false : item.onlineSale,
      inStoreSale: item.inStoreSale === undefined ? item.active !== false : item.inStoreSale,
      available: item.available !== false,
      unavailableReasonId: item.unavailableReasonId || '',
      sitePhotos: item.sitePhotos || [],
      photoStyle: item.photoStyle || 'hover',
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
  const costKey = form ? JSON.stringify([form.name, form.cost, form.price, form.components, form.recipeId, form.lines, form.options]) : '';
  useEffect(() => {
    if (!form) return undefined;
    clearTimeout(previewTimer.current);
    previewTimer.current = setTimeout(async () => {
      try {
        const { media: _media, ...draft } = forSave(form);
        const payload = await request('/catalog/preview', { method: 'POST', body: { ...draft, available: true, name: draft.name || 'Draft', id: selectedId || '__draft__' } });
        setPreview(payload.item ? payload.item : { previewError: payload.error });
      } catch {
        setPreview(null);
      }
    }, 300);
    return () => clearTimeout(previewTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [costKey, selectedId, request]);

  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  // Picking a category sets how the product works: made here gets sizes.
  const pickCategory = (id) =>
    setForm((current) => {
      const kind = kindFor(categoryById[id]);
      return { ...current, categoryId: id, kind, lines: kind === 'ice-cream' && !current.lines?.length ? defaultPurchaseLines() : current.lines };
    });
  const addTag = (value) => {
    const tag = String(value || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    setTagDraft('');
    if (!tag) return;
    setForm((current) => (current.tags.some((entry) => tagKey(entry) === tagKey(tag)) ? current : { ...current, tags: [...current.tags, tags.find((entry) => entry.key === tagKey(tag))?.name || tag] }));
  };
  const removeTag = (tag) => setForm((current) => ({ ...current, tags: current.tags.filter((entry) => entry !== tag) }));
  // The other product already selling a website flavor, if any.
  const siteFlavorOwner = (flavor) => items.find((item) => item.type === 'sellable' && item._id !== selectedId && item.siteFlavor === flavor)?.name || '';
  const applyLinesToAll = async () => {
    const count = products.filter((item) => item.kind === 'ice-cream' && item._id !== selectedId).length;
    if (!window.confirm(`Give all ${count} other made-here products these sizes, prices, amounts and icons? Their own sizes are replaced, and the website changes right away.`)) return;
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

  const unitOf = (item) => (item.type === 'product' ? item.yieldUnit : item.unit);

  return (
    <div className={`admin-split${form || error ? '' : ' is-single'}`}>
      {unsavedDialog}
      <div className="admin-card admin-split-list">
        <div className="admin-panel-head">
          <div className="info-tip-heading">
            <h2>Products</h2>
            <InfoTip label="About products" title="Products">
              <span>
                <strong>Products</strong> are what you sell, in <strong>categories</strong> you set up (Edit categories). A <strong>made here</strong>{' '}
                category&rsquo;s products are filled from a <strong>recipe</strong> and sold in sizes like Pint and Quart; a <strong>bought in</strong> one&rsquo;s
                have what one costs you, a supplier and one price.
              </span>
              <span>Tags (Sorbet, Pet treats, Vegan…) are short labels for finding products. A product can have any number.</span>
              <span>The count on each one is how many have been ordered, not counting cancelled orders.</span>
            </InfoTip>
          </div>
          {canEdit ? (
            <button type="button" className="admin-button admin-button-primary" onClick={() => guard(() => startNew())} disabled={!categories.length}>
              + Product
            </button>
          ) : null}
        </div>
        <div className="sellable-category-bar">
          <div className="admin-segmented admin-segmented-wrap" role="group" aria-label="Category">
            <button type="button" className={activeCategory === 'all' ? 'is-active' : ''} onClick={() => setCategoryFilter('all')}>
              All
            </button>
            {categories.map((category) => (
              <button key={category._id} type="button" className={activeCategory === category._id ? 'is-active' : ''} onClick={() => setCategoryFilter(category._id)}>
                {category.name}
              </button>
            ))}
            {uncategorized ? (
              <button type="button" className={activeCategory === 'none' ? 'is-active' : ''} onClick={() => setCategoryFilter('none')}>
                No category ({uncategorized})
              </button>
            ) : null}
          </div>
          {canEdit ? (
            <button type="button" className="admin-link-button" onClick={() => setManagingCategories((open) => !open)} aria-expanded={managingCategories}>
              {managingCategories ? 'Done' : 'Edit categories'}
            </button>
          ) : null}
        </div>
        {!categories.length ? (
          <p className="admin-muted">
            No categories yet. {canEdit ? 'Add them under Edit categories, such as Ice cream (made here) and Drinks (bought in).' : 'An owner or manager can add them.'}
          </p>
        ) : null}
        {managingCategories && canEdit ? (
          <div className="sellable-category-manager">
            <p className="admin-muted">
              <strong>Made here</strong>: filled from a recipe and sold in sizes (pints, quarts). <strong>Bought in</strong>: what one costs you and one price.
              A category can be deleted once nothing is in it.
            </p>
            <ul>
              {categories.map((category, index) => {
                const value = categoryEdits[category._id] ?? category.name;
                const count = countIn(category._id);
                return (
                  <li key={category._id} className="sellable-category-edit">
                    <input
                      value={value}
                      maxLength={40}
                      onChange={(event) => setCategoryEdits((current) => ({ ...current, [category._id]: event.target.value }))}
                      onKeyDown={(event) => event.key === 'Enter' && (event.preventDefault(), saveCategoryName(category))}
                      onBlur={() => saveCategoryName(category)}
                      aria-label={`Name of ${category.name}`}
                    />
                    <select value={category.mode} onChange={(event) => changeCategoryMode(category, event.target.value)} aria-label={`How ${category.name} products work`}>
                      <option value="made">{MODE_LABEL.made}</option>
                      <option value="bought">{MODE_LABEL.bought}</option>
                    </select>
                    <span className="admin-muted">
                      {count} product{count === 1 ? '' : 's'}
                    </span>
                    <span className="order-page-layout-arrows">
                      <button type="button" onClick={() => moveCategory(index, index - 1)} disabled={index === 0} aria-label={`Move ${category.name} up`}>
                        ↑
                      </button>
                      <button type="button" onClick={() => moveCategory(index, index + 1)} disabled={index === categories.length - 1} aria-label={`Move ${category.name} down`}>
                        ↓
                      </button>
                    </span>
                    <button
                      type="button"
                      className="admin-link-button"
                      onClick={() => deleteCategory(category)}
                      disabled={Boolean(count)}
                      title={count ? 'Move its products to another category first' : undefined}
                    >
                      Delete
                    </button>
                  </li>
                );
              })}
            </ul>
            <form className="sellable-category-add" onSubmit={addCategory}>
              <input value={newCategory.name} maxLength={40} placeholder="New category, like Cakes" onChange={(event) => setNewCategory((current) => ({ ...current, name: event.target.value }))} aria-label="New category name" />
              <select value={newCategory.mode} onChange={(event) => setNewCategory((current) => ({ ...current, mode: event.target.value }))} aria-label="How its products work">
                <option value="made">{MODE_LABEL.made}</option>
                <option value="bought">{MODE_LABEL.bought}</option>
              </select>
              <button type="submit" className="admin-button" disabled={!newCategory.name.trim()}>
                Add category
              </button>
            </form>
          </div>
        ) : null}
        {shownTags.length ? (
          <div className="sellable-categories">
            <div className="sellable-category-chips" role="group" aria-label="Tags">
              <span className="admin-muted">Tags</span>
              <button type="button" className={!activeTag ? 'is-active' : ''} onClick={() => setTagFilter('')}>
                Any
              </button>
              {shownTags.map((entry) => (
                <button key={entry.key} type="button" className={activeTag === entry.key ? 'is-active' : ''} onClick={() => setTagFilter(entry.key)}>
                  {entry.name} <small>{entry.shown}</small>
                </button>
              ))}
              {canEdit ? (
                <button type="button" className="admin-link-button" onClick={() => setManagingTags((open) => !open)} aria-expanded={managingTags}>
                  {managingTags ? 'Done' : 'Edit tags'}
                </button>
              ) : null}
            </div>
            {managingTags && canEdit ? (
              <div className="sellable-category-manager">
                <p className="admin-muted">Rename a tag to change it on every product that has it, or remove it. To add one, type it in a product&rsquo;s Tags.</p>
                <ul>
                  {tags.map((entry) => {
                    const value = tagEdits[entry.key] ?? entry.name;
                    return (
                      <li key={entry.key}>
                        <input
                          value={value}
                          maxLength={40}
                          onChange={(event) => setTagEdits((current) => ({ ...current, [entry.key]: event.target.value }))}
                          onKeyDown={(event) => event.key === 'Enter' && value.trim() && renameTag(entry, value)}
                          aria-label={`Rename ${entry.name}`}
                        />
                        <span className="admin-muted">
                          {entry.count} product{entry.count === 1 ? '' : 's'}
                        </span>
                        <button type="button" className="admin-button" disabled={!value.trim() || value.trim() === entry.name} onClick={() => renameTag(entry, value)}>
                          Rename
                        </button>
                        <button type="button" className="admin-link-button" onClick={() => renameTag(entry, '')}>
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
          <input className="admin-search" type="search" aria-label="Search name, category, SKU or supplier" placeholder="Search name, category, SKU or supplier" value={search} onChange={(event) => setSearch(event.target.value)} />
          <select value={sortBy} onChange={(event) => setSortBy(event.target.value)} aria-label="Sort products">
            <option value="name">Name A–Z</option>
            <option value="ordered">Most ordered</option>
          </select>
        </div>
        {!visible.length && !search ? (
          <p className="admin-muted">
            {activeCategory === 'all'
              ? 'Nothing here yet. Add what you sell: pints and cakes (built from your recipes), drinks, merchandise and anything else.'
              : 'Nothing in this category yet.'}
          </p>
        ) : null}
        {orphans.length ? (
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
                    {saleBadges(item, reasons)}
                  </strong>
                  <span>
                    {categoryOf(item)?.name || 'No category'}
                    {item.tags?.length ? ` · ${item.tags.join(', ')}` : ''}
                    {item.sku ? ` · ${item.sku}` : ''}
                    {item.options?.length ? ` · ${item.sizes?.length || 0} variants (${item.options.map((option) => option.name).join(', ')})` : ''}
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
        <PaneDivider name="products" />
        {!form ? null : (
          <form className="admin-form-card" onSubmit={save}>
            <div className="admin-panel-head">
              <h2>{selectedId ? form.name || 'Edit' : 'New product'}</h2>
              <span className="recipe-head-side">
                {categoryById[form.categoryId] ? <span className="admin-pill">{MODE_LABEL[categoryById[form.categoryId].mode]}</span> : null}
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
                <input value={form.name} onChange={(event) => set('name', event.target.value)} required disabled={!canEdit} placeholder={PLACEHOLDER[form.kind] || PLACEHOLDER.other} />
              </label>
              <label>
                Category
                <select value={form.categoryId} onChange={(event) => pickCategory(event.target.value)} disabled={!canEdit} required={categories.length > 0}>
                  {!form.categoryId ? <option value="">Choose a category…</option> : null}
                  {categories.map((category) => (
                    <option key={category._id} value={category._id}>
                      {category.name} ({MODE_LABEL[category.mode].toLowerCase()})
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="admin-field-row">
              <div className="sellable-tags-field">
                <span className="sellable-tags-label">Tags (optional)</span>
                <div className="sellable-tags-input">
                  {form.tags.map((tag) => (
                    <span key={tag} className="sellable-tag">
                      {tag}
                      {canEdit ? (
                        <button type="button" onClick={() => removeTag(tag)} aria-label={`Remove tag ${tag}`}>
                          ×
                        </button>
                      ) : null}
                    </span>
                  ))}
                  {canEdit ? (
                    <input
                      value={tagDraft}
                      list="sellable-tag-list"
                      maxLength={40}
                      placeholder={form.tags.length ? 'Add a tag' : 'Sorbet, Vegan, Pet treats…'}
                      onChange={(event) => {
                        const value = event.target.value;
                        if (value.endsWith(',')) addTag(value.slice(0, -1));
                        else setTagDraft(value);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          addTag(tagDraft);
                        } else if (event.key === 'Backspace' && !tagDraft && form.tags.length) {
                          removeTag(form.tags[form.tags.length - 1]);
                        }
                      }}
                      onBlur={() => tagDraft.trim() && addTag(tagDraft)}
                      aria-label="Add a tag"
                    />
                  ) : null}
                  <datalist id="sellable-tag-list">
                    {tags
                      .filter((entry) => !form.tags.some((tag) => tagKey(tag) === entry.key))
                      .map((entry) => (
                        <option key={entry.key} value={entry.name} />
                      ))}
                  </datalist>
                </div>
              </div>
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
                  options={form.options || []}
                  onOptions={(next) => set('options', next)}
                  made
                  units={units}
                  dimensions={dimensions}
                  recipe={itemById[form.recipeId] || null}
                  costs={preview?.purchaseLines || []}
                  canEdit={canEdit}
                  authHeaders={authHeaders}
                  onWebsite={Boolean(form.siteFlavor)}
                  applyAll={selectedId && !isDirty && canEdit && form.lines.length ? applyLinesToAll : null}
                />
                {!form.lines.length ? (
                  <>
                    <div className="admin-field-row">
                      <label>
                        On hand
                        <input type="number" min="0" step="any" value={form.onHand} onChange={(event) => set('onHand', event.target.value)} disabled={!canEdit} placeholder="Not tracked" />
                      </label>
                      <span />
                    </div>
                <div className="admin-field-row admin-stock-levels-row">
                  <label title="At or under this, a task asks to order or make more">
                    Low at
                    <input type="number" min="0" step="any" value={form.reorderAt ?? ''} onChange={(event) => set('reorderAt', event.target.value)} disabled={!canEdit} placeholder="No alert" />
                  </label>
                  <label title="How much to have after ordering or making more (blank: twice Low at)">
                    Fill to
                    <input type="number" min="0" step="any" value={form.fillTo ?? ''} onChange={(event) => set('fillTo', event.target.value)} disabled={!canEdit} placeholder="Twice Low at" />
                  </label>
                </div>
                  </>
                ) : null}
              </>
            ) : (
              <>
              {!form.lines.length ? (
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
              ) : null}
              {!form.lines.length ? (                <div className="admin-field-row admin-stock-levels-row">
                  <label title="At or under this, a task asks to order or make more">
                    Low at
                    <input type="number" min="0" step="any" value={form.reorderAt ?? ''} onChange={(event) => set('reorderAt', event.target.value)} disabled={!canEdit} placeholder="No alert" />
                  </label>
                  <label title="How much to have after ordering or making more (blank: twice Low at)">
                    Fill to
                    <input type="number" min="0" step="any" value={form.fillTo ?? ''} onChange={(event) => set('fillTo', event.target.value)} disabled={!canEdit} placeholder="Twice Low at" />
                  </label>
                </div>
              ) : null}
              <PurchaseLines
                lines={form.lines}
                onChange={(next) => set('lines', next)}
                options={form.options || []}
                onOptions={(next) => set('options', next)}
                made={false}
                units={units}
                dimensions={dimensions}
                recipe={null}
                costs={preview?.purchaseLines || []}
                canEdit={canEdit}
                authHeaders={authHeaders}
                fallbackPrice={form.price}
              />
  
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
                      <ItemPicker
                        value={line.itemId}
                        onChange={(itemId) => pickLineItem(index, itemId)}
                        ariaLabel="Recipe or ingredient"
                        disabled={!canEdit}
                        groups={[
                          { label: 'Recipes', items: recipes },
                          { label: 'Ingredients', items: ingredients },
                          { label: 'Supplies', items: supplies }
                        ]}
                      />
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
                  {form.lines.length ? 'Costs you to buy (each variant, unless it has its own)' : form.components.length ? 'Extra cost to buy (each, optional)' : 'Costs you to buy (each)'}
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
                  <span className={String(preview.costError).endsWith('No cost yet') || preview.costError === 'No recipe chosen' ? 'admin-muted' : 'admin-overdue'}>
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

            {pricingCategories.length > 1 ? (
              <label className="sellable-priced-by">
                Priced by
                <select value={form.pricingCategoryId || 'by-hand'} onChange={(event) => set('pricingCategoryId', event.target.value === 'by-hand' ? '' : event.target.value)} disabled={!canEdit}>
                  {pricingCategories.map((entry) => (
                    <option key={entry._id} value={entry._id}>
                      {entry.name}
                    </option>
                  ))}
                </select>
                <span className="admin-muted">Prices customers pay are approved under Pricing.</span>
              </label>
            ) : null}

            <SellingSettings
              form={form}
              set={set}
              canEdit={canEdit}
              canManageReasons={canEdit}
              siteFlavors={SITE_FLAVORS}
              siteFlavorOwner={siteFlavorOwner}
              isFlavor={form.kind === 'ice-cream'}
              categoryName={categoryById[form.categoryId]?.name}
              reasons={reasons}
              onReasons={setReasons}
              request={request}
              setError={setError}
              localStore={stockStoreCount > 1 && selected ? stockStore : null}
              local={selected ? { available: selected.localAvailable !== false, reasonId: selected.localReasonId || '' } : null}
              onLocal={async (changes) => {
                try {
                  const saved = await request(`/catalog/${selected._id}/local-availability`, { method: 'PUT', body: changes });
                  setItems((current) => current.map((item) => (item._id === selected._id ? { ...item, ...saved } : item)));
                } catch (localError) {
                  setError(localError.message);
                }
              }}
            />

            <MediaManager media={form.media || []} onChange={(next) => set('media', next)} authHeaders={authHeaders} canEdit={canEdit} />

            {form.kind === 'ice-cream' && form.siteFlavor ? (
              <SitePhotosPicker
                flavor={form.siteFlavor}
                media={form.media || []}
                sitePhotos={form.sitePhotos}
                photoStyle={form.photoStyle}
                onChange={(sitePhotos, photoStyle) => setForm((current) => ({ ...current, sitePhotos, photoStyle }))}
                canEdit={canEdit}
              />
            ) : null}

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
