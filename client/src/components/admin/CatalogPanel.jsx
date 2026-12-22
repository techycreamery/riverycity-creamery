import ItemPicker from './ItemPicker';
import PaneDivider from './PaneDivider';
import { amountForSave, formatAmount } from './amounts';
import { AllergenPicker, AllergenSummary } from './Allergens';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MediaManager from './MediaManager';
import RecipeCard from './RecipeCard';
import StepUses from './StepUses';
import { newLineId, stepUses, withLineIds } from '../../lib/recipeSteps';
import InfoTip from './InfoTip';
import { useUnsavedChanges } from './UnsavedChanges';
import { StockTable, SuppliersView } from './InventoryViews';
import { takeHomeFlavorNames } from '../flavorCatalog';

// Matches the server's flavor links: case, accents and punctuation don't matter.
const plainName = (text) => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
const siteFlavorList = (value) => (Array.isArray(value) ? value : String(value || '').split(',')).map((name) => String(name).trim()).filter(Boolean);

const money = (value, digits = 2) =>
  value == null ? '—' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
// Small per-unit costs (a teaspoon of vanilla) need more than 2 decimals.
const unitMoney = (value) => (value == null ? '—' : money(value, value > 0 && value < 1 ? 4 : 2));

const blankConversion = { convAmount: '', convUnit: 'g', convEquals: '', convEqualsUnit: 'ml' };
const blankIngredient = { type: 'ingredient', name: '', category: '', brand: '', supplier: '', cost: '', quantity: '1', unit: 'gallon', notes: '', media: [], supplierId: '', onHand: '', allergens: [], allergenNote: '', ...blankConversion };
const STAGE_LABEL = { published: 'Published', testing: 'Testing', archived: 'Archived' };
const RECIPE_FIELDS = ['yieldQuantity', 'yieldUnit', 'components', 'equipment', 'steps', 'notes'];
// The fields of one version, as the form edits them (numbers as text).
const versionToForm = (version) => ({
  yieldQuantity: formatAmount(version.yieldQuantity ?? 1, version.yieldUnit || 'each'),
  yieldUnit: version.yieldUnit || 'each',
  components: withLineIds(version.components || []).map((component) => ({ ...component, quantity: formatAmount(component.quantity, component.unit) })),
  equipment: (version.equipment || []).map((line) => ({ ...line })),
  steps: (version.steps || []).map((step) => (step.uses ? { ...step, uses: step.uses.map((use) => ({ ...use, quantity: formatAmount(use.quantity, use.unit) })) } : step)),
  notes: version.notes || ''
});
// Writes the version being edited back into the list of versions.
const syncVersions = (form) => form.versions.map((version, index) => (index === form.vi ? { ...version, ...Object.fromEntries(RECIPE_FIELDS.map((key) => [key, form[key]])) } : version));
// Fractions typed in the form ("1/8") become numbers before they go to the server.
const recipeForSave = (recipe) => ({
  ...recipe,
  yieldQuantity: amountForSave(recipe.yieldQuantity),
  components: (recipe.components || []).map((line) => ({ ...line, quantity: amountForSave(line.quantity) })),
  steps: (recipe.steps || []).map((step) => (step.uses ? { ...step, uses: step.uses.map((use) => ({ ...use, quantity: amountForSave(use.quantity ?? '') })) } : step))
});
const blankProduct = { type: 'product', name: '', category: '', siteFlavors: '', versions: [{ id: '', label: 'Version 1', stage: 'published' }], vi: 0, yieldQuantity: '1', yieldUnit: 'each', components: [], equipment: [], notes: '', media: [], steps: [], onHand: '', ...blankConversion };
const conversionToForm = (conversion) =>
  conversion
    ? { convAmount: conversion.amountText || String(conversion.amount), convUnit: conversion.unit, convEquals: conversion.equalsText || String(conversion.equals), convEqualsUnit: conversion.equalsUnit }
    : blankConversion;
// A saved recipe, as the form edits it.
const productToForm = (item) => {
  const versions = item.versions?.length ? item.versions : [{ id: '', label: 'Version 1', stage: 'published', ...item }];
  const vi = Math.max(0, versions.findIndex((version) => version.id && version.id === item.publishedVersionId));
  return {
    type: 'product',
    name: item.name,
    category: item.category || '',
    media: item.media || [],
    onHand: item.onHand == null ? '' : String(item.onHand),
    reorderAt: item.reorderAt == null ? '' : String(item.reorderAt),
    fillTo: item.fillTo == null ? '' : String(item.fillTo),
    siteFlavors: (item.siteFlavors || []).join(', '),
    ...conversionToForm(item.conversion),
    versions,
    vi,
    ...versionToForm(versions[vi])
  };
};
// What one store has of a piece of equipment, as the form edits it.
const EQUIPMENT_STATUS = { working: 'Working', 'needs-repair': 'Needs repair', 'out-of-service': 'Out of service' };
const blankHere = { has: true, count: '1', location: '', status: 'working', note: '' };
const hereToForm = (here) => (here ? { has: here.has, count: String(here.count || 1), location: here.location || '', status: here.status || 'working', note: here.note || '' } : { ...blankHere });
// "2 · Needs repair · Back wall", or "Not here".
const hereLine = (here, notHere = 'Not here') =>
  !here ? '' : !here.has ? notHere : [here.count > 1 ? `${here.count}` : '', here.status !== 'working' ? EQUIPMENT_STATUS[here.status] : '', here.location].filter(Boolean).join(' · ');
const blankEquipment = { type: 'equipment', name: '', category: '', location: '', model: '', supplierId: '', supplier: '', notes: '', media: [], steps: [], here: { ...blankHere } };
const TYPE_LABEL = { ingredient: 'Ingredient', product: 'Recipe', equipment: 'Equipment' };

// dimension: one unit type ('weight'), several (['weight', 'volume']) or any (blank).
export function UnitSelect({ units, dimensions, value, onChange, dimension, ariaLabel }) {
  const allowed = [].concat(dimension || []);
  const groups = Object.keys(dimensions).filter((key) => !allowed.length || allowed.includes(key));
  return (
    <select value={value} onChange={(event) => onChange(event.target.value)} aria-label={ariaLabel}>
      {groups.map((group) => (
        <optgroup key={group} label={dimensions[group]}>
          {units
            .filter((unit) => unit.dimension === group)
            .map((unit) => (
              <option key={unit.id} value={unit.id}>
                {unit.label}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  );
}

// The cost line under a recipe. A missing price is normal while a recipe is
// being set up, so it reads as a note, not an error: saving still works.
function costNote(error) {
  const parts = String(error).split(': ');
  if (parts[parts.length - 1] === 'No cost yet' && parts.length > 1) {
    const missing = parts[parts.length - 2];
    const via = parts.slice(0, -2);
    return `No batch cost yet: ${missing} has no price${via.length ? ` (used in ${via.join(' → ')})` : ''}. Add it on the ingredient to see the cost. You can still save.`;
  }
  return `No batch cost yet: ${error}. You can still save.`;
}

function CatalogPanel({ request, canEdit, canStock = canEdit, authHeaders, mode = 'recipes' }) {
  const equipmentMode = mode === 'equipment';
  const [items, setItems] = useState([]);
  const [units, setUnits] = useState([]);
  const [dimensions, setDimensions] = useState({});
  const [filter, setFilter] = useState('all');
  const [stageFilter, setStageFilter] = useState('all');
  const [view, setView] = useState('list');
  const [supplierList, setSupplierList] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [form, setForm] = useState(null);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [showCard, setShowCard] = useState(false);
  const [usedFilter, setUsedFilter] = useState('all');
  const [sortBy, setSortBy] = useState('name');
  // The "Counting at" store: equipment shows what it has there.
  const [atStore, setAtStore] = useState(null);
  const [storeCount, setStoreCount] = useState(0);
  const [equipmentFilter, setEquipmentFilter] = useState('all');
  const previewTimer = useRef(null);

  const load = useCallback(async () => {
    try {
      const payload = await request('/catalog');
      setItems(payload.items || []);
      setUnits(payload.units || []);
      setDimensions(payload.dimensions || {});
      setAtStore(payload.stockStore || null);
      setStoreCount((payload.stockStores || []).length);
      const supplierPayload = await request('/suppliers');
      setSupplierList(supplierPayload.suppliers || []);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);

  useEffect(() => {
    load();
  }, [load]);

  const unitById = useMemo(() => Object.fromEntries(units.map((unit) => [unit.id, unit])), [units]);
  // Website flavors no recipe is linked to (by name or "Sold on the website as").
  const unlinkedFlavors = useMemo(() => {
    const linked = new Set();
    items.filter((item) => item.type === 'product').forEach((item) => [item.name, ...(item.siteFlavors || [])].forEach((name) => linked.add(plainName(name))));
    return items.length ? takeHomeFlavorNames.filter((flavor) => !linked.has(plainName(flavor))) : [];
  }, [items]);
  const itemById = useMemo(() => Object.fromEntries(items.map((item) => [item._id, item])), [items]);
  const selected = items.find((item) => item._id === selectedId) || null;

  const typeById = new Map(items.map((item) => [item._id, item.type]));
  const visible = items.filter((item) => {
    // The Equipment section lists only equipment; Recipes lists recipes and ingredients.
    // Products for sale have their own sections.
    if (item.type === 'sellable') return false;
    // Shop supplies (containers, napkins) are under Stock > Supplies.
    if (item.supply) return false;
    if (equipmentMode !== (item.type === 'equipment')) return false;
    if (!equipmentMode && filter !== 'all' && item.type !== filter) return false;
    if (!equipmentMode && filter === 'product' && stageFilter !== 'all' && !(item.versions || []).some((version) => version.stage === stageFilter)) return false;
    if (!equipmentMode && usedFilter !== 'all') {
      const users = (item.usedIn || []).map((use) => typeById.get(use._id));
      if (usedFilter === 'products' && !users.includes('sellable')) return false;
      if (usedFilter === 'recipes' && !users.includes('product')) return false;
      if (usedFilter === 'unused' && users.length) return false;
    }
    if (equipmentMode && equipmentFilter === 'here' && !item.here?.has) return false;
    if (equipmentMode && equipmentFilter === 'attention' && !(item.here?.has && item.here.status !== 'working')) return false;
    const query = search.trim().toLowerCase();
    return !query || [item.name, item.category, item.supplier, item.brand, item.model, item.here?.location].join(' ').toLowerCase().includes(query);
  });
  if (!equipmentMode) {
    const byName = (a, b) => a.name.localeCompare(b.name);
    const sorters = {
      name: byName,
      nameDesc: (a, b) => b.name.localeCompare(a.name),
      category: (a, b) => String(a.category || '~').localeCompare(String(b.category || '~')) || byName(a, b),
      mostUsed: (a, b) => (b.usedIn?.length || 0) - (a.usedIn?.length || 0) || byName(a, b),
      costHigh: (a, b) => (b.unitCost ?? -1) - (a.unitCost ?? -1) || byName(a, b),
      updated: (a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) || byName(a, b)
    };
    visible.sort(sorters[sortBy] || byName);
  }

  // What the form holds, for spotting unsaved changes. Every recipe version is
  // read the same way, so switching version tabs alone isn't a change.
  const dirtyKey = (value) => {
    if (!value) return '';
    if (value.type !== 'product') return JSON.stringify(value);
    const versions = syncVersions(value).map((version) => ({ ...version, ...versionToForm(version) }));
    const { vi: _vi, ...rest } = value;
    RECIPE_FIELDS.forEach((field) => delete rest[field]);
    return JSON.stringify({ ...rest, versions });
  };
  const [baseline, setBaseline] = useState('');
  const openForm = (next) => {
    setForm(next);
    setBaseline(dirtyKey(next));
  };
  const isDirty = Boolean(form) && (canEdit || (canStock && form.type === 'equipment')) && dirtyKey(form) !== baseline;

  const startNew = (type) => {
    setSelectedId('');
    openForm(type === 'product' ? { ...blankProduct } : type === 'equipment' ? { ...blankEquipment } : { ...blankIngredient });
    setPreview(null);
    setError('');
    setNote('');
  };

  const startEdit = (item) => {
    setSelectedId(item._id);
    setError('');
    setNote('');
    setPreview(null);
    if (item.type === 'equipment') {
      openForm({
        type: 'equipment',
        name: item.name,
        category: item.category || '',
        location: item.location || '',
        model: item.model || '',
        here: hereToForm(item.here),
        supplierId: item.supplierId || '',
        supplier: item.supplier || '',
        notes: item.notes || '',
        media: item.media || [],
        steps: item.steps || []
      });
      return;
    }
    openForm(
      item.type === 'product'
        ? productToForm(item)
        : {
            type: 'ingredient',
            name: item.name,
            category: item.category || '',
            supplier: item.supplier || '',
            cost: item.cost == null ? '' : String(item.cost),
            quantity: formatAmount(item.quantity, item.unit),
            unit: item.unit,
            notes: item.notes || '',
            media: item.media || [],
            supplierId: item.supplierId || '',
            brand: item.brand || '',
            allergens: item.allergens || [],
            allergenNote: item.allergenNote || '',
            onHand: item.onHand == null ? '' : String(item.onHand),
            reorderAt: item.reorderAt == null ? '' : String(item.reorderAt),
            fillTo: item.fillTo == null ? '' : String(item.fillTo),
            ...(item.conversion
              ? {
                  convAmount: item.conversion.amountText || String(item.conversion.amount),
                  convUnit: item.conversion.unit,
                  convEquals: item.conversion.equalsText || String(item.conversion.equals),
                  convEqualsUnit: item.conversion.equalsUnit
                }
              : blankConversion)
          }
    );
  };

  // Live cost while editing a product's recipe (only recipe fields trigger it).
  const recipeKey = form && form.type === 'product'
    ? JSON.stringify([form.name, form.yieldQuantity, form.yieldUnit, form.components])
    : '';
  // Live cost while editing a product's recipe.
  useEffect(() => {
    if (!form || form.type !== 'product') return undefined;
    clearTimeout(previewTimer.current);
    previewTimer.current = setTimeout(async () => {
      try {
        // Costs the version being edited.
        const { media: _media, steps: _steps, versions: _versions, vi: _vi, ...recipe } = form;
        const payload = await request('/catalog/preview', { method: 'POST', body: { ...recipeForSave(recipe), stage: 'published', id: selectedId || '__draft__' } });
        setPreview(payload.item ? payload.item : { previewError: payload.error });
      } catch {
        setPreview(null);
      }
    }, 300);
    return () => clearTimeout(previewTimer.current);
  }, [recipeKey, selectedId, request]);

  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const setLine = (index, changes) =>
    setForm((current) => ({ ...current, components: current.components.map((line, i) => (i === index ? { ...line, ...changes } : line)) }));
  const removeLine = (index) => setForm((current) => ({ ...current, components: current.components.filter((_, i) => i !== index) }));
  const setStep = (index, changes) =>
    setForm((current) => ({ ...current, steps: current.steps.map((step, i) => (i === index ? { ...step, ...changes } : step)) }));
  const addStep = () => setForm((current) => ({ ...current, steps: [...(current.steps || []), { text: '', media: [] }] }));
  const removeStep = (index) => setForm((current) => ({ ...current, steps: current.steps.filter((_, i) => i !== index) }));
  const moveStep = (index, offset) =>
    setForm((current) => {
      const steps = [...current.steps];
      const target = index + offset;
      if (target < 0 || target >= steps.length) return current;
      [steps[index], steps[target]] = [steps[target], steps[index]];
      return { ...current, steps };
    });
  const setTool = (index, changes) =>
    setForm((current) => ({ ...current, equipment: current.equipment.map((line, i) => (i === index ? { ...line, ...changes } : line)) }));
  const addTool = () => setForm((current) => ({ ...current, equipment: [...(current.equipment || []), { itemId: '', required: true, note: '' }] }));
  const removeTool = (index) => setForm((current) => ({ ...current, equipment: current.equipment.filter((_, i) => i !== index) }));
  const addLine = () => setForm((current) => ({ ...current, components: [...current.components, { id: newLineId(), itemId: '', quantity: '1', unit: '', divided: false }] }));

  // Versions of a recipe: switch, copy into a new test version, publish, archive, delete.
  const switchVersion = (index) =>
    setForm((current) => {
      const versions = syncVersions(current);
      return { ...current, versions, vi: index, ...versionToForm(versions[index]) };
    });
  // A label no other version has: "Version 3", "B copy", "B copy 2"...
  const freeLabel = (versions, base) => {
    const taken = new Set(versions.map((version) => String(version.label || '').trim().toLowerCase()));
    if (!taken.has(base.toLowerCase())) return base;
    for (let n = 2; ; n += 1) if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
  };
  // A new, empty version (keeps how much the recipe makes).
  const newVersion = () =>
    setForm((current) => {
      const versions = syncVersions(current);
      const { yieldQuantity, yieldUnit } = versions[current.vi];
      const blank = { id: '', createdAt: '', label: freeLabel(versions, `Version ${versions.length + 1}`), stage: 'testing', yieldQuantity, yieldUnit, components: [], equipment: [], steps: [], notes: '' };
      return { ...current, versions: [...versions, blank], vi: versions.length, ...versionToForm(blank) };
    });
  // A copy of the version being edited, to try changes on.
  const copyVersion = () =>
    setForm((current) => {
      const versions = syncVersions(current);
      const source = versions[current.vi];
      const copy = {
        ...source,
        id: '',
        createdAt: '',
        label: freeLabel(versions, `${String(source.label || 'Version').trim().slice(0, 34)} copy`),
        stage: 'testing',
        components: (source.components || []).map((line) => ({ ...line })),
        equipment: (source.equipment || []).map((line) => ({ ...line })),
        steps: (source.steps || []).map((step) => ({ ...step, media: [...(step.media || [])] }))
      };
      return { ...current, versions: [...versions, copy], vi: versions.length, ...versionToForm(copy) };
    });
  const setVersion = (changes) => setForm((current) => ({ ...current, versions: current.versions.map((version, index) => (index === current.vi ? { ...version, ...changes } : version)) }));
  const publishVersion = () =>
    setForm((current) => ({
      ...current,
      versions: current.versions.map((version, index) =>
        index === current.vi ? { ...version, stage: 'published' } : version.stage === 'published' ? { ...version, stage: 'archived' } : version
      )
    }));
  const deleteVersion = () => {
    if (!window.confirm(`Delete ${form.versions[form.vi].label}? This can't be undone once you save.`)) return;
    setForm((current) => {
      const versions = syncVersions(current).filter((_, index) => index !== current.vi);
      return { ...current, versions, vi: 0, ...versionToForm(versions[0]) };
    });
  };

  const pickLineItem = (index, itemId) => {
    const used = itemById[itemId];
    const unit = used ? (used.type === 'product' ? used.yieldUnit : used.unit) : '';
    setLine(index, { itemId, unit });
  };

  const save = (event) => {
    event.preventDefault();
    saveForm();
  };
  const saveForm = async () => {
    setError('');
    setNote('');
    try {
      const body =
        form.type === 'product'
          ? { ...recipeForSave(form), versions: syncVersions(form).map(recipeForSave), conversion: { amount: form.convAmount, unit: form.convUnit, equals: form.convEquals, equalsUnit: form.convEqualsUnit } }
          : form.type === 'ingredient'
            ? {
                ...form,
                quantity: amountForSave(form.quantity),
                conversion: { amount: form.convAmount, unit: form.convUnit, equals: form.convEquals, equalsUnit: form.convEqualsUnit }
              }
            : (({ here: _here, ...rest }) => rest)(form);
      const payload = selectedId
        ? await request(`/catalog/${selectedId}`, { method: 'PATCH', body })
        : await request('/catalog', { method: 'POST', body });
      // Equipment: what this store has of it is saved for the store.
      if (form.type === 'equipment' && canStock && form.here) {
        await request(`/catalog/${payload.item._id}/store-equipment`, { method: 'PUT', body: form.here });
      }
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
  // For someone who can count stock but not change equipment: saves only this store's part.
  const saveHere = async () => {
    setError('');
    setNote('');
    try {
      await request(`/catalog/${selectedId}/store-equipment`, { method: 'PUT', body: form.here });
      await load();
      setBaseline(dirtyKey(form));
      setNote(`Saved for ${atStore?.name || 'this store'}.`);
    } catch (saveError) {
      setError(saveError.message);
    }
  };
  const setHere = (changes) => setForm((current) => ({ ...current, here: { ...current.here, ...changes } }));
  const { guard, dialog: unsavedDialog } = useUnsavedChanges({ isDirty, onSave: saveForm, name: form?.name });
  const closeForm = () =>
    guard(() => {
      setForm(null);
      setSelectedId('');
      setBaseline('');
    });

  // Opens a new, unsaved recipe with everything this one has: every version,
  // pictures and steps. Website names and stock counts stay with the original.
  // Copies the recipe as saved, after any unsaved changes are saved or dropped.
  const copyRecipe = () => {
    const sourceId = selectedId;
    guard(async () => {
      setError('');
      try {
        const payload = await request('/catalog');
        const all = payload.items || [];
        const source = all.find((item) => item._id === sourceId);
        if (!source) throw new Error('That recipe is gone. Reload and try again.');
        const taken = new Set(all.map((item) => String(item.name || '').trim().toLowerCase()));
        let name = `${source.name} (copy)`;
        for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${source.name} (copy ${n})`;
        const saved = productToForm(source);
        const versions = saved.versions.map((version) => ({ ...version, id: '', createdAt: '' }));
        const next = { ...saved, name, siteFlavors: '', onHand: '', reorderAt: '', fillTo: '', versions, ...versionToForm(versions[saved.vi]) };
        setItems(all);
        setSelectedId('');
        setPreview(null);
        openForm({ ...next, name: '' });
        // Marked as changed, so leaving asks before dropping the copy.
        setForm(next);
        setNote(`Copied from ${source.name}. Click Add to save the copy.`);
      } catch (copyError) {
        setError(copyError.message);
      }
    });
  };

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

  // Items a recipe line can use: everything except this recipe itself and products for sale.
  const choices = items.filter((item) => item._id !== selectedId && item.type !== 'sellable');
  // Products that already use this one somewhere in their recipe (directly or
  // through other sub-products). Adding any of them here would make a loop.
  const loopsBack = useMemo(() => {
    const blocked = new Set();
    if (!selectedId) return blocked;
    const uses = (id, seen = new Set()) => {
      if (seen.has(id)) return false;
      seen.add(id);
      const item = itemById[id];
      return Boolean(item && (item.components || []).some((line) => line.itemId === selectedId || uses(line.itemId, seen)));
    };
    items.forEach((item) => {
      if (item.type === 'product' && item._id !== selectedId && uses(item._id)) blocked.add(item._id);
    });
    return blocked;
  }, [items, itemById, selectedId]);
  // Recipes first (bases and mix-ins are what people look for), then ingredients.
  const pickerGroups = [
      {
        label: 'Recipes',
        items: choices
          .filter((item) => item.type === 'product')
          .map((item) => ({ _id: item._id, name: item.name, disabled: loopsBack.has(item._id), note: loopsBack.has(item._id) ? `(uses ${form?.name || 'this recipe'})` : '' }))
      },
      { label: 'Ingredients', items: choices.filter((item) => item.type === 'ingredient' && !item.supply).map((item) => ({ _id: item._id, name: item.name })) },
      { label: 'Supplies', items: choices.filter((item) => item.supply).map((item) => ({ _id: item._id, name: item.name })) }
  ];
  // "1 cup weighs about 227 g": a check that the conversion makes sense.
  const conversionHint = () => {
    const first = unitById[form.convUnit];
    const second = unitById[form.convEqualsUnit];
    const a = amountForSave(form.convAmount);
    const b = amountForSave(form.convEquals);
    if (!first || !second || !(a > 0) || !(b > 0)) return '';
    if (first.dimension === second.dimension) return 'Use one weight and one volume, like 60 g = 56 ml.';
    const grams = first.dimension === 'weight' ? a * first.toBase : b * second.toBase;
    const ml = first.dimension === 'volume' ? a * first.toBase : b * second.toBase;
    const perCup = (grams / ml) * unitById.cup.toBase;
    const perTbsp = (grams / ml) * unitById.tbsp.toBase;
    const round = (value) => (value >= 100 ? Math.round(value) : Math.round(value * 10) / 10);
    return `That's about ${round(perCup)} g per cup, or ${round(perTbsp)} g per tablespoon.`;
  };

  // What a weight of it measures by volume (ingredients, and recipes used in others).
  const conversionFields = (ownUnit) =>
    unitById[ownUnit]?.dimension !== 'count' ? (
                  <fieldset className="admin-conversion">
                    <legend>Weight and volume</legend>
                    <p className="admin-muted">
                      What a weight of it measures by volume, so recipes can use either. For example 60 g = 56 ml, or 1/3 cup = 250 g. Leave blank if recipes only use {unitById[ownUnit]?.dimension === 'weight' ? 'weight' : 'volume'}.
                    </p>
                    <div className="admin-conversion-row">
                      <input type="text" inputMode="decimal" value={form.convAmount} placeholder="60" onChange={(event) => set('convAmount', event.target.value)} aria-label="Conversion amount" disabled={!canEdit} />
                      <UnitSelect units={units} dimensions={dimensions} value={form.convUnit} onChange={(value) => set('convUnit', value)} dimension={['weight', 'volume']} ariaLabel="Conversion unit" />
                      <span className="admin-conversion-equals">=</span>
                      <input type="text" inputMode="decimal" value={form.convEquals} placeholder="56" onChange={(event) => set('convEquals', event.target.value)} aria-label="Converts to amount" disabled={!canEdit} />
                      <UnitSelect units={units} dimensions={dimensions} value={form.convEqualsUnit} onChange={(value) => set('convEqualsUnit', value)} dimension={['weight', 'volume']} ariaLabel="Converts to unit" />
                      {canEdit && (form.convAmount || form.convEquals) ? (
                        <button type="button" className="admin-link-button" onClick={() => setForm((current) => ({ ...current, ...blankConversion }))}>
                          Clear
                        </button>
                      ) : null}
                    </div>
                    {conversionHint() ? <p className="admin-conversion-hint">{conversionHint()}</p> : null}
                  </fieldset>
                ) : null;

  const ingredientCostLabel = () => {
    const cost = Number(form.cost);
    const quantity = Number(form.quantity);
    if (!(cost >= 0) || !(quantity > 0) || form.cost === '') return '';
    return `${unitMoney(cost / quantity)} per ${form.unit}`;
  };

  const saveStock = async (item, value) => {
    const payload = await request(`/catalog/${item._id}/stock`, { method: 'PATCH', body: { onHand: value } });
    setItems((current) => current.map((entry) => (entry._id === item._id ? payload.item : entry)));
    return payload;
  };

  const usableLines = form?.type === 'product' ? form.components.filter((line) => line.itemId) : [];
  const formUses = form?.type === 'product' ? stepUses(usableLines, form.steps || [], (line) => itemById[line.itemId]) : [];

  const viewSwitch = (
    <div className="admin-segmented inventory-views" role="tablist" aria-label="Recipes view">
      {[
        ['list', 'Recipes & details'],
        ['table', 'Stock table'],
        ['suppliers', 'Suppliers']
      ].map(([id, label]) => (
        <button key={id} type="button" role="tab" aria-selected={view === id} className={view === id ? 'is-active' : ''} onClick={() => guard(() => { setView(id); if (id !== 'suppliers') load(); })}>
          {label}
        </button>
      ))}
    </div>
  );

  if (view === 'table' && !equipmentMode) {
    return (
      <div className="inventory-page">
        {unsavedDialog}
        {viewSwitch}
        <StockTable
          items={items.filter((item) => item.type !== 'equipment' && item.type !== 'sellable' && !item.supply)}
          onSaveStock={saveStock}
          onOpen={(item) => {
            setView('list');
            startEdit(item);
          }}
        />
      </div>
    );
  }

  if (view === 'suppliers') {
    return (
      <div className="inventory-page">
        {unsavedDialog}
        {equipmentMode ? (
          <button type="button" className="admin-link-button" onClick={() => { setView('list'); load(); }}>
            ← Back to equipment
          </button>
        ) : (
          viewSwitch
        )}
        <SuppliersView request={request} canEdit={canEdit} onChanged={load} />
      </div>
    );
  }

  return (
    <div className="inventory-page">
      {unsavedDialog}
    {equipmentMode ? null : viewSwitch}
    <div className={`admin-split${form || error ? '' : ' is-single'}`}>
      <div className="admin-card admin-split-list">
        <div className="admin-panel-head">
          <div className="info-tip-heading">
            <h2>{equipmentMode ? 'Equipment' : 'Recipes'}</h2>
            {equipmentMode ? (
              <InfoTip label="About equipment" title="Equipment">
                <span>
                  Add each piece of equipment with where it is, its make and model, and photos or videos. Under <strong>Training</strong>, write step-by-step instructions for using, cleaning and caring for it; each step can have its own photos and videos.
                </span>
                <span>Then list it on the recipes that need it (in Recipes), marked Required or optional.</span>
              </InfoTip>
            ) : (
              <InfoTip label="About recipes and ingredients" title="Recipes and ingredients">
                  <span>
                    <strong>Ingredients</strong> are what you buy: enter what you paid and how much it bought (for example $14.00 for 1 gallon of cream), and it works out the cost per unit.
                  </span>
                  <span>
                    <strong>Recipes</strong> are what you make. Build one from ingredients and other recipes (for example a cake uses a batch of vanilla ice cream, which is itself a recipe), say how much it makes, and it works out the cost.
                  </span>
                  <span>
                    <strong>Products</strong> (what you sell) and <strong>Merchandise</strong> have their own sections in the menu, and can use these recipes. <strong>Equipment</strong> has its own section too. Once it's added there, list it on each recipe that needs it.
                  </span>
              </InfoTip>
            )}
          </div>
          {canEdit ? (
            equipmentMode ? (
              <button type="button" className="admin-button admin-button-primary" onClick={() => guard(() => startNew('equipment'))}>
                + Equipment
              </button>
            ) : (
              <div className="admin-actions admin-actions-tight">
                <button type="button" className="admin-button" onClick={() => guard(() => startNew('ingredient'))}>
                  + Ingredient
                </button>
                <button type="button" className="admin-button admin-button-primary" onClick={() => guard(() => startNew('product'))}>
                  + Recipe
                </button>
              </div>
            )
          ) : null}
        </div>
        {equipmentMode ? null : (
          <div className="admin-segmented" role="group" aria-label="Show">
            {[
              ['all', 'All'],
              ['ingredient', 'Ingredients'],
              ['product', 'Recipes']
            ].map(([id, label]) => (
              <button key={id} type="button" className={filter === id ? 'is-active' : ''} onClick={() => setFilter(id)}>
                {label}
              </button>
            ))}
          </div>
        )}
        {!equipmentMode && unlinkedFlavors.length ? (
          <details className="catalog-unlinked">
            <summary>
              {unlinkedFlavors.length} website flavor{unlinkedFlavors.length === 1 ? ' has' : 's have'} no recipe linked
            </summary>
            <p className="admin-muted">Orders for these won&rsquo;t show a recipe or batches in the Schedule. Add each name to a recipe&rsquo;s <strong>Sold on the website as</strong>, or name a recipe the same.</p>
            <p>{unlinkedFlavors.join(', ')}</p>
          </details>
        ) : null}
        {!equipmentMode && filter === 'product' ? (
          <div className="admin-segmented" role="group" aria-label="Recipe stage">
            {[['all', 'All recipes'], ['published', 'Published'], ['testing', 'Testing'], ['archived', 'Archived']].map(([id, label]) => (
              <button key={id} type="button" className={stageFilter === id ? 'is-active' : ''} onClick={() => setStageFilter(id)}>
                {label}
              </button>
            ))}
          </div>
        ) : null}
        {equipmentMode ? (
          <div className="admin-segmented" role="group" aria-label="Show">
            {[
              ['all', 'All'],
              ['here', storeCount > 1 ? 'Here' : 'We have'],
              ['attention', 'Needs repair']
            ].map(([id, label]) => (
              <button key={id} type="button" className={equipmentFilter === id ? 'is-active' : ''} onClick={() => setEquipmentFilter(id)}>
                {label}
              </button>
            ))}
          </div>
        ) : null}
        {equipmentMode ? (
          <input className="admin-search" type="search" aria-label="Search name, category or location" placeholder="Search name, category or location" value={search} onChange={(event) => setSearch(event.target.value)} />
        ) : (
          <div className="catalog-filter-row">
            <input className="admin-search" type="search" aria-label="Search name, category or supplier" placeholder="Search name, category or supplier" value={search} onChange={(event) => setSearch(event.target.value)} />
            <select value={usedFilter} onChange={(event) => setUsedFilter(event.target.value)} aria-label="Filter by where it's used" className={usedFilter !== 'all' ? 'is-active' : ''}>
              <option value="all">All</option>
              <option value="products">Used in products</option>
              <option value="recipes">Used in other recipes</option>
              <option value="unused">Not used anywhere</option>
            </select>
            <select value={sortBy} onChange={(event) => setSortBy(event.target.value)} aria-label="Sort">
              <option value="name">Name A–Z</option>
              <option value="nameDesc">Name Z–A</option>
              <option value="category">Category</option>
              <option value="mostUsed">Most used</option>
              <option value="costHigh">Highest cost per unit</option>
              <option value="updated">Recently changed</option>
            </select>
          </div>
        )}
        {!equipmentMode && (usedFilter !== 'all' || search) ? (
          <p className="admin-muted catalog-count">
            {visible.length} shown
            {usedFilter !== 'all' ? (
              <>
                {' · '}
                <button type="button" className="admin-link-button" onClick={() => setUsedFilter('all')}>
                  Clear filter
                </button>
              </>
            ) : null}
          </p>
        ) : null}
        {!visible.length && !search ? (
          <p className="admin-muted">
            {equipmentMode
              ? 'No equipment yet. Add your batch freezer, dipping cabinet, scales and other tools, with photos, videos and training on how to use them.'
              : 'Nothing here yet. Add your ingredients first (cream, sugar, cones), then build recipes from them.'}
          </p>
        ) : null}
        <div className="admin-rows">
          {visible.map((item) => (
            <button key={item._id} type="button" className={`admin-row${item._id === selectedId ? ' is-selected' : ''}`} onClick={() => item._id !== selectedId && guard(() => startEdit(item))}>
              {(item.media || []).find((entry) => entry.type === 'image') ? (
                <img className="admin-row-thumb" src={(item.media || []).find((entry) => entry.type === 'image').url} alt="" loading="lazy" />
              ) : null}
              <span className="admin-row-main">
                <strong>
                  {item.name}
                  {item.type === 'product' && item.stage && item.stage !== 'published' ? <span className={`recipe-stage recipe-stage-${item.stage}`}>{STAGE_LABEL[item.stage]}</span> : null}
                </strong>
                <span>
                  {item.type === 'ingredient' ? `Ingredient${item.brand ? ` · ${item.brand}` : ''}` : item.type === 'equipment' ? `Equipment${item.here ? (hereLine(item.here, storeCount > 1 ? `Not at ${atStore?.name || 'this store'}` : 'Not here') ? ` · ${hereLine(item.here, storeCount > 1 ? `Not at ${atStore?.name || 'this store'}` : 'Not here')}` : '') : item.location ? ` · ${item.location}` : ''}` : `Recipe · makes ${item.yieldQuantity} ${item.yieldUnit}${(item.versions || []).length > 1 ? ` · ${item.versions.length} versions` : ''}`}
                  {item.category ? ` · ${item.category}` : ''}
                </span>
              </span>
              <span className="admin-row-side">
                {item.type === 'equipment' && item.here?.has && item.here.status !== 'working' ? (
                  <span className="admin-overdue">{EQUIPMENT_STATUS[item.here.status]}</span>
                ) : item.type === 'equipment' ? (
                  <span>
                    {(item.steps || []).length ? `${item.steps.length} training step${item.steps.length === 1 ? '' : 's'}` : 'No training yet'}
                    {item.usedIn?.length ? ` · ${item.usedIn.length} recipe${item.usedIn.length === 1 ? '' : 's'}` : ''}
                  </span>
                ) : item.costError === 'No cost yet' ? (
                  <span className="admin-muted">No cost yet</span>
                ) : item.costError && item.costError.endsWith('No cost yet') ? (
                  <span className="admin-muted">Needs ingredient costs</span>
                ) : item.costError ? (
                  <span className="admin-overdue">Cost incomplete</span>
                ) : (
                  <span>
                    {unitMoney(item.unitCost)} / {item.type === 'ingredient' ? item.unit : item.yieldUnit}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
      </div>

      {form || error ? (
      <div className="admin-card admin-split-detail">
        <PaneDivider name={mode === 'equipment' ? 'equipment' : 'recipes'} />
        {!form ? null : (
          <form className="admin-form-card" onSubmit={save}>
            <div className="admin-panel-head">
              <h2>{selectedId ? form.name || 'Edit' : `New ${TYPE_LABEL[form.type].toLowerCase()}`}</h2>
              <span className="recipe-head-side">
                {form.type === 'product' ? (
                  <button type="button" className="admin-button" onClick={() => setShowCard(true)}>
                    View recipe
                  </button>
                ) : null}
                <span className="admin-pill">{TYPE_LABEL[form.type]}</span>
                <button type="button" className="admin-close-x" onClick={closeForm} aria-label="Close">
                  ×
                </button>
              </span>
            </div>
            {showCard && form.type === 'product' ? (
              <RecipeCard
                form={form}
                items={items}
                onClose={() => setShowCard(false)}
                itemId={selectedId}
                canEdit={canEdit}
                request={request}
                onItemsChanged={load}
                onSaved={(saved) => {
                  // The card saved this recipe: show the saved version in the editor too.
                  const vi = form.vi || 0;
                  load();
                  startEdit(saved);
                  setForm((current) => (current && current.versions?.[vi] ? { ...current, vi, ...versionToForm(current.versions[vi]) } : current));
                  setNote('Saved from the recipe card.');
                }}
              />
            ) : null}
            <div className="admin-field-row">
              <label>
                Name
                <input value={form.name} onChange={(event) => set('name', event.target.value)} required disabled={!canEdit} placeholder={{ product: 'Vanilla ice cream base', equipment: 'Batch freezer', ingredient: 'Heavy cream' }[form.type]} />
              </label>
              <label>
                Category
                <input value={form.category} onChange={(event) => set('category', event.target.value)} disabled={!canEdit} placeholder={{ product: 'Base, Pint, Cake...', equipment: 'Freezing, Baking, Prep...', ingredient: 'Dairy, Mix-in, Packaging...' }[form.type]} />
              </label>
            </div>
            {form.type === 'product' ? (
              <label className="catalog-site-flavors">
                Sold on the website as
                <input value={form.siteFlavors || ''} onChange={(event) => set('siteFlavors', event.target.value)} disabled={!canEdit} placeholder="Other names orders use, separated by commas" />
                <span className="admin-muted">
                  {(() => {
                    const names = [form.name, ...siteFlavorList(form.siteFlavors)].filter(Boolean);
                    const onSite = names.filter((name) => takeHomeFlavorNames.some((flavor) => plainName(flavor) === plainName(name)));
                    return onSite.length
                      ? `Orders for ${onSite.join(' or ')} count toward this recipe in the Schedule.`
                      : 'No website flavor has this name. Add the name the website uses so its orders count toward this recipe.';
                  })()}
                </span>
              </label>
            ) : null}
            {form.type === 'product' ? (
              <div className="recipe-version-bar">
                <div className="recipe-version-tabs" role="tablist" aria-label="Versions">
                  {form.versions.map((version, index) => (
                    <button key={version.id || index} type="button" role="tab" aria-selected={index === form.vi} className={index === form.vi ? 'is-active' : ''} onClick={() => switchVersion(index)}>
                      {version.label}
                      <span className={`recipe-stage recipe-stage-${version.stage}`}>{STAGE_LABEL[version.stage]}</span>
                    </button>
                  ))}
                  {canEdit ? (
                    <button type="button" className="recipe-version-new" onClick={newVersion}>
                      + New version
                    </button>
                  ) : null}
                </div>
                <div className="admin-field-row recipe-version-controls">
                  <label>
                    Version name
                    <input value={form.versions[form.vi].label} onChange={(event) => setVersion({ label: event.target.value })} disabled={!canEdit} placeholder="A, B, Final..." />
                  </label>
                  <label>
                    Stage
                    <select
                      value={form.versions[form.vi].stage}
                      onChange={(event) => (event.target.value === 'published' ? publishVersion() : setVersion({ stage: event.target.value }))}
                      disabled={!canEdit}
                    >
                      <option value="published">Published (the one we make)</option>
                      <option value="testing">Testing</option>
                      <option value="archived">Archived</option>
                    </select>
                  </label>
                  {canEdit ? (
                    <button type="button" className="admin-link-button" onClick={copyVersion}>
                      Copy this version
                    </button>
                  ) : null}
                  {canEdit && form.versions.length > 1 ? (
                    <button type="button" className="admin-link-button" onClick={deleteVersion}>
                      Delete this version
                    </button>
                  ) : null}
                </div>
                <p className="admin-muted">
                  {form.versions[form.vi].stage === 'published'
                    ? 'Costs, stock and other recipes use the published version.'
                    : form.versions.some((version) => version.stage === 'published')
                      ? 'Publishing this version archives the one published now. Changes save when you click Save.'
                      : 'No version is published yet, so costs use the first testing version.'}
                </p>
              </div>
            ) : null}

            {form.type === 'equipment' ? (
              <>
                <label>
                  Make and model
                  <input value={form.model} onChange={(event) => set('model', event.target.value)} disabled={!canEdit} placeholder="Emery Thompson CB-350" />
                </label>
                <label>
                  Supplier or service company
                  <select value={form.supplierId || ''} onChange={(event) => set('supplierId', event.target.value)} disabled={!canEdit}>
                    <option value="">{form.supplier && !form.supplierId ? `${form.supplier} (not in list)` : 'None'}</option>
                    {supplierList.map((supplier) => (
                      <option key={supplier._id} value={supplier._id}>
                        {supplier.name}
                      </option>
                    ))}
                  </select>
                </label>
                {form.here ? (
                  <fieldset className="equipment-here">
                    <legend>At {atStore?.name || 'this store'}</legend>
                    <label className="admin-inline-check">
                      <input type="checkbox" checked={form.here.has} onChange={(event) => setHere({ has: event.target.checked })} disabled={!canStock} /> {atStore?.name || 'This store'} has this
                    </label>
                    {form.here.has ? (
                      <>
                        <div className="equipment-here-row">
                          <label>
                            How many
                            <input type="number" min="1" max="999" step="1" value={form.here.count} onChange={(event) => setHere({ count: event.target.value })} disabled={!canStock} />
                          </label>
                          <label>
                            Where it is
                            <input value={form.here.location} onChange={(event) => setHere({ location: event.target.value })} disabled={!canStock} placeholder="Kitchen, back wall" />
                          </label>
                        </div>
                        <div className="equipment-here-row">
                          <label>
                            Condition
                            <select value={form.here.status} onChange={(event) => setHere({ status: event.target.value })} disabled={!canStock}>
                              {Object.entries(EQUIPMENT_STATUS).map(([id, label]) => (
                                <option key={id} value={id}>{label}</option>
                              ))}
                            </select>
                          </label>
                          <label>
                            Note for this store
                            <input value={form.here.note} onChange={(event) => setHere({ note: event.target.value })} disabled={!canStock} placeholder={form.here.status === 'working' ? 'Serial number, last serviced...' : 'What’s wrong, who’s fixing it'} />
                          </label>
                        </div>
                      </>
                    ) : null}
                    {!canEdit && canStock && selectedId ? (
                      <button type="button" className="admin-button" onClick={saveHere}>
                        Save for {atStore?.name || 'this store'}
                      </button>
                    ) : null}
                    {storeCount > 1 && selected?.stores?.length ? (
                      <div className="equipment-stores">
                        <span className="admin-muted">At each store</span>
                        <ul>
                          {selected.stores.map((entry) => (
                            <li key={entry.id} className={!entry.has ? 'is-missing' : entry.status !== 'working' ? 'is-broken' : ''}>
                              <strong>{entry.name}</strong> {hereLine(entry) || 'Has it'}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </fieldset>
                ) : null}
              </>
            ) : form.type === 'ingredient' ? (
              <>
                <div className="admin-field-row admin-field-row-3">
                  <label>
                    Cost
                    <input type="number" min="0" step="0.01" value={form.cost} onChange={(event) => set('cost', event.target.value)} disabled={!canEdit} placeholder="Leave blank if not known yet" />
                  </label>
                  <label>
                    Per (amount)
                    <input type="text" inputMode="decimal" value={form.quantity} placeholder="1, 1/2, 2.5" onChange={(event) => set('quantity', event.target.value)} required disabled={!canEdit} />
                  </label>
                  <label>
                    Unit
                    <UnitSelect units={units} dimensions={dimensions} value={form.unit} onChange={(value) => set('unit', value)} ariaLabel="Unit" />
                  </label>
                </div>
                <p className="admin-cost-callout">{ingredientCostLabel() || 'Enter a cost to see the cost per unit.'}</p>
                {conversionFields(form.unit)}
                <AllergenPicker value={form.allergens || []} note={form.allergenNote || ''} onChange={(next) => set('allergens', next)} onNoteChange={(next) => set('allergenNote', next)} canEdit={canEdit} />
                <div className="admin-field-row">
                  <label>
                    Brand
                    <input value={form.brand} onChange={(event) => set('brand', event.target.value)} disabled={!canEdit} placeholder="LorAnn, Guittard, Darigold..." />
                  </label>
                  <label>
                    Supplier
                    <select value={form.supplierId || ''} onChange={(event) => set('supplierId', event.target.value)} disabled={!canEdit}>
                      <option value="">{form.supplier && !form.supplierId ? `${form.supplier} (not in list)` : 'None'}</option>
                      {supplierList.map((supplier) => (
                        <option key={supplier._id} value={supplier._id}>
                          {supplier.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    On hand ({form.unit})
                    <input type="number" min="0" step="any" value={form.onHand} onChange={(event) => set('onHand', event.target.value)} disabled={!canEdit} placeholder="Not tracked" />
                  </label>
                </div>
                <div className="admin-field-row admin-stock-levels-row">
                  <label title="At or under this, a task asks to order or make more">
                    Low at ({form.unit})
                    <input type="number" min="0" step="any" value={form.reorderAt ?? ''} onChange={(event) => set('reorderAt', event.target.value)} disabled={!canEdit} placeholder="No alert" />
                  </label>
                  <label title="How much to have after ordering or making more (blank: twice Low at)">
                    Fill to
                    <input type="number" min="0" step="any" value={form.fillTo ?? ''} onChange={(event) => set('fillTo', event.target.value)} disabled={!canEdit} placeholder="Twice Low at" />
                  </label>
                </div>
                {canEdit ? (
                  <button type="button" className="admin-link-button inventory-add-supplier" onClick={() => setView('suppliers')}>
                    Add or edit suppliers
                  </button>
                ) : null}
              </>
            ) : (
              <>
                <div className="admin-field-row">
                  <label>
                    Makes (amount)
                    <input type="text" inputMode="decimal" value={form.yieldQuantity} onChange={(event) => set('yieldQuantity', event.target.value)} required disabled={!canEdit} />
                  </label>
                  <label>
                    Unit
                    <UnitSelect units={units} dimensions={dimensions} value={form.yieldUnit} onChange={(value) => set('yieldUnit', value)} ariaLabel="Makes unit" />
                  </label>
                </div>

                {conversionFields(form.yieldUnit)}

                <label>
                  On hand ({form.yieldUnit})
                  <input type="number" min="0" step="any" value={form.onHand} onChange={(event) => set('onHand', event.target.value)} disabled={!canEdit} placeholder="Not tracked" />
                </label>
                <div className="admin-field-row admin-stock-levels-row">
                  <label title="At or under this, a task asks to order or make more">
                    Low at ({form.yieldUnit})
                    <input type="number" min="0" step="any" value={form.reorderAt ?? ''} onChange={(event) => set('reorderAt', event.target.value)} disabled={!canEdit} placeholder="No alert" />
                  </label>
                  <label title="How much to have after ordering or making more (blank: twice Low at)">
                    Fill to
                    <input type="number" min="0" step="any" value={form.fillTo ?? ''} onChange={(event) => set('fillTo', event.target.value)} disabled={!canEdit} placeholder="Twice Low at" />
                  </label>
                </div>

                <div className="admin-recipe">
                  <h3>Recipe</h3>
                  {!form.components.length ? <p className="admin-muted">Add the ingredients and other recipes that go into one batch.</p> : null}
                  {form.components.map((line, index) => {
                    const used = itemById[line.itemId];
                    const dimension = used ? (used.lineDimensions?.length ? used.lineDimensions : used.dimension) : '';
                    const lineCost = preview?.lines?.[index]?.cost;
                    return (
                      <div className="admin-recipe-line" key={index}>
                        <ItemPicker
                          value={line.itemId}
                          onChange={(itemId) => pickLineItem(index, itemId)}
                          ariaLabel="Ingredient or recipe"
                          disabled={!canEdit}
                          groups={pickerGroups}
                        />
                        <input type="text" inputMode="decimal" placeholder="1/8" title="Whole numbers, decimals or fractions: 2, 0.5, 1/8, 1 1/2" value={line.quantity} onChange={(event) => setLine(index, { quantity: event.target.value })} aria-label="Amount" disabled={!canEdit} />
                        <UnitSelect units={units} dimensions={dimensions} value={line.unit} onChange={(value) => setLine(index, { unit: value })} dimension={dimension} ariaLabel="Unit" />
                        <span className="admin-recipe-cost">{lineCost == null ? '' : money(lineCost)}</span>
                        <span className="recipe-line-end">
                          <label className="admin-inline-check recipe-line-divided" title="It goes in more than once">
                            <input type="checkbox" checked={Boolean(line.divided)} onChange={(event) => setLine(index, { divided: event.target.checked })} disabled={!canEdit} /> Divided
                          </label>
                          {canEdit ? (
                            <button type="button" className="admin-link-button" onClick={() => removeLine(index)} aria-label="Remove line">
                              Remove
                            </button>
                          ) : null}
                        </span>
                      </div>
                    );
                  })}
                  {canEdit ? (
                    <button type="button" className="admin-button" onClick={addLine} disabled={!items.length}>
                      + Add ingredient or recipe
                    </button>
                  ) : null}
                </div>

                <div className="admin-recipe">
                  <h3>Equipment</h3>
                  {!(form.equipment || []).length ? (
                    <p className="admin-muted">List the equipment this recipe needs. Tick Required for anything it can't be made without.</p>
                  ) : null}
                  {(form.equipment || []).map((line, index) => {
                    const tool = itemById[line.itemId];
                    const taken = new Set(form.equipment.filter((_, i) => i !== index).map((entry) => entry.itemId));
                    return (
                      <div className="admin-recipe-line equipment-line" key={index}>
                        <select value={line.itemId} onChange={(event) => setTool(index, { itemId: event.target.value })} aria-label="Equipment" disabled={!canEdit}>
                          <option value="">Choose...</option>
                          {items
                            .filter((item) => item.type === 'equipment')
                            .map((item) => (
                              <option key={item._id} value={item._id} disabled={taken.has(item._id)}>
                                {item.name}
                              </option>
                            ))}
                        </select>
                        <label className="admin-inline-check equipment-required">
                          <input type="checkbox" checked={line.required !== false} onChange={(event) => setTool(index, { required: event.target.checked })} disabled={!canEdit} /> Required
                        </label>
                        <input value={line.note || ''} onChange={(event) => setTool(index, { note: event.target.value })} placeholder={tool ? `How it's used, e.g. "freeze 10 min"` : 'Note (optional)'} aria-label="Note" disabled={!canEdit} />
                        {tool?.here && !tool.here.has ? (
                          <span className="admin-overdue equipment-flag">not at {atStore?.name || 'this store'}</span>
                        ) : tool?.here && tool.here.status !== 'working' ? (
                          <span className="admin-overdue equipment-flag">{EQUIPMENT_STATUS[tool.here.status].toLowerCase()} at {atStore?.name || 'this store'}</span>
                        ) : tool && !(tool.steps || []).length ? (
                          <span className="admin-muted equipment-flag">no training yet</span>
                        ) : (
                          <span />
                        )}
                        {canEdit ? (
                          <button type="button" className="admin-link-button" onClick={() => removeTool(index)} aria-label="Remove equipment">
                            Remove
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                  {canEdit ? (
                    <button type="button" className="admin-button" onClick={addTool} disabled={!items.some((item) => item.type === 'equipment')}>
                      + Add equipment
                    </button>
                  ) : null}
                  {canEdit && !items.some((item) => item.type === 'equipment') ? <p className="admin-muted">Add equipment first in the Equipment section of the menu.</p> : null}
                </div>

                <div className="admin-cost-callout">
                  {preview?.previewError ? (
                    <span className="admin-muted">{preview.previewError}</span>
                  ) : preview?.costError ? (
                    <span className="admin-muted">{costNote(preview.costError)}</span>
                  ) : preview ? (
                    <>
                      Batch cost <strong>{money(preview.batchCost)}</strong> · <strong>{unitMoney(preview.unitCost)}</strong> per {form.yieldUnit}
                    </>
                  ) : (
                    'Cost appears here as you add the recipe.'
                  )}
                </div>

                <AllergenSummary
                  allergens={(preview?.containsAllergens ? preview : itemById[selectedId])?.containsAllergens || (form.components.length ? null : [])}
                  notes={(preview?.containsAllergens ? preview : itemById[selectedId])?.allergenNotes || []}
                  empty={form.components.length ? 'None of its ingredients list an allergen.' : 'Add ingredients and their allergens show here.'}
                />

              </>
            )}

            <MediaManager media={form.media || []} onChange={(next) => set('media', next)} authHeaders={authHeaders} canEdit={canEdit} />

            {form.type !== 'ingredient' ? (
              <div className="admin-recipe admin-steps">
                <h3>{form.type === 'equipment' ? 'Training: how to use it' : 'Instructions'}</h3>
                {!(form.steps || []).length ? (
                  <p className="admin-muted">
                    {form.type === 'equipment'
                      ? 'Add steps for using, cleaning and caring for it. Each step can have its own photos and videos; they are tagged as training.'
                      : "Add the steps to make it. Each step can have its own photos and videos; they're tagged as training so staff can learn from them."}
                  </p>
                ) : null}
                {(form.steps || []).map((step, index) => (
                  <div className="admin-step" key={index}>
                    <div className="admin-step-head">
                      <span className="admin-step-number">Step {index + 1}</span>
                      {canEdit ? (
                        <span>
                          <button type="button" className="admin-link-button" onClick={() => moveStep(index, -1)} disabled={index === 0} aria-label="Move step up">
                            ↑
                          </button>
                          <button type="button" className="admin-link-button" onClick={() => moveStep(index, 1)} disabled={index === form.steps.length - 1} aria-label="Move step down">
                            ↓
                          </button>
                          <button type="button" className="admin-link-button" onClick={() => removeStep(index)}>
                            Remove step
                          </button>
                        </span>
                      ) : null}
                    </div>
                    <textarea
                      rows={3}
                      value={step.text}
                      onChange={(event) => setStep(index, { text: event.target.value })}
                      disabled={!canEdit}
                      placeholder={form.type === 'equipment' ? 'e.g. Turn the dasher switch on before adding the mix' : 'What to do in this step'}
                      aria-label={`Step ${index + 1}`}
                    />
                    {form.type === 'product' && canEdit ? (
                      <StepUses uses={step.uses} guess={formUses[index]} lines={usableLines} itemOf={(line) => itemById[line.itemId]} stepNumber={index + 1} onChange={(next) => setStep(index, { uses: next })} />
                    ) : null}
                    <MediaManager
                      media={step.media || []}
                      onChange={(next) => setStep(index, { media: next })}
                      authHeaders={authHeaders}
                      canEdit={canEdit}
                      defaultTraining
                      label=""
                    />
                  </div>
                ))}
                {canEdit ? (
                  <button type="button" className="admin-button" onClick={addStep}>
                    + Add step
                  </button>
                ) : null}
              </div>
            ) : null}

            <label>
              Notes
              <textarea rows={3} value={form.notes} onChange={(event) => set('notes', event.target.value)} disabled={!canEdit} />
            </label>

            {selected?.usedIn?.length ? (
              <p className="admin-muted">
                Used in: {selected.usedIn.map((item) => (selected.type === 'equipment' ? `${item.name}${item.required === false ? ' (optional)' : ' (required)'}` : item.name)).join(', ')}
              </p>
            ) : null}

            {canEdit ? (
              <div className="admin-actions">
                <button type="submit" className="admin-button admin-button-primary">
                  {selectedId ? 'Save' : 'Add'}
                </button>
                <button type="button" className="admin-button" onClick={closeForm}>
                  Cancel
                </button>
                {selectedId && form.type === 'product' ? (
                  <button type="button" className="admin-button" onClick={copyRecipe}>
                    Copy recipe
                  </button>
                ) : null}
                {selectedId ? (
                  <button type="button" className="admin-link-button" onClick={remove}>
                    Delete
                  </button>
                ) : null}
              </div>
            ) : (
              <p className="admin-muted">Only owners and managers can change these.</p>
            )}
            {note ? <p className="admin-success">{note}</p> : null}
          </form>
        )}
        {error ? <p className="account-error">{error}</p> : null}
      </div>
      ) : null}
    </div>
    </div>
  );
}

export default CatalogPanel;
