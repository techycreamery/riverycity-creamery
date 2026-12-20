import React, { useEffect, useRef, useState } from 'react';
import { amountForSave, formatAmount } from './amounts';
import { uploadFile } from './MediaManager';
import { UnitSelect } from './CatalogPanel';
import { BUILT_IN_SIZE_ICONS, purchaseLineIcon } from '../../lib/takeHomeSizes';

// Products > an ice cream product: the sizes customers can buy. Each line is a
// name (Pint), a price, how much of the recipe it holds (1 pint), and an icon
// (one of the website's size icons, or an uploaded picture). With the product
// tied to a website flavor, these are the sizes and prices the site and app
// offer for it, and what checkout charges.

const money = (value) =>
  value == null ? '—' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
const percent = (value) => (value == null ? '' : `${Math.round(value * 100)}%`);

let nextKey = 0;
const key = () => `new-${Date.now().toString(36)}-${(nextKey += 1)}`;

// What a new ice cream product starts with: the website's usual sizes.
export const defaultPurchaseLines = () => [
  { key: key(), name: 'Pint', short: '', price: '7.95', quantity: '1', unit: 'pint', icon: 'pint' },
  { key: key(), name: 'Quart', short: '', price: '11.95', quantity: '1', unit: 'quart', icon: 'quart' },
  { key: key(), name: 'Half Gallon', short: '½ Gal', price: '17.95', quantity: '1', unit: 'half gallon', icon: 'half-gallon' }
];

export const linesForForm = (lines = []) =>
  lines.map((line) => ({
    key: line.id || key(),
    id: line.id,
    name: line.name,
    short: line.short || '',
    price: String(line.price),
    quantity: line.quantityText || formatAmount(line.quantity, line.unit),
    unit: line.unit,
    icon: line.icon || ''
  }));

export const linesForSave = (lines = []) =>
  lines.map(({ key: _key, ...line }) => ({ ...line, quantity: amountForSave(line.quantity) }));

function IconPicker({ value, onChange, authHeaders, canEdit, label }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef(null);
  const boxRef = useRef(null);
  const src = purchaseLineIcon(value);

  // Clicking anywhere else (another size's icon included) or pressing Escape
  // closes it, so only one is ever open. Not mid-upload.
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => {
      if (!busy && boxRef.current && !boxRef.current.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, busy]);

  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const saved = await uploadFile(file, authHeaders);
      onChange(saved.url);
      setOpen(false);
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="purchase-line-icon" ref={boxRef}>
      <button type="button" className="purchase-line-icon-button" onClick={() => setOpen((current) => !current)} disabled={!canEdit} aria-label={`Icon for ${label || 'this size'}`} aria-expanded={open}>
        {src ? <img src={src} alt="" /> : <span aria-hidden="true">+</span>}
      </button>
      {open ? (
        <span className="purchase-line-icon-menu" role="dialog" aria-label="Choose an icon">
          {BUILT_IN_SIZE_ICONS.map((icon) => (
            <button key={icon.id} type="button" className={value === icon.id ? 'is-selected' : ''} onClick={() => { onChange(icon.id); setOpen(false); }}>
              <img src={icon.src} alt="" />
              <small>{icon.label}</small>
            </button>
          ))}
          <button type="button" onClick={() => fileRef.current?.click()} disabled={busy}>
            <span className="purchase-line-icon-upload" aria-hidden="true">⇪</span>
            <small>{busy ? 'Uploading…' : 'Upload'}</small>
          </button>
          {value ? (
            <button type="button" onClick={() => { onChange(''); setOpen(false); }}>
              <span className="purchase-line-icon-upload" aria-hidden="true">×</span>
              <small>None</small>
            </button>
          ) : null}
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(event) => { upload(event.target.files?.[0]); event.target.value = ''; }} />
          {error ? <small className="admin-error-text">{error}</small> : null}
        </span>
      ) : null}
    </span>
  );
}

function PurchaseLines({ lines, onChange, units, dimensions, recipe, costs, canEdit, authHeaders, onWebsite, applyAll }) {
  const setLine = (index, changes) => onChange(lines.map((line, i) => (i === index ? { ...line, ...changes } : line)));
  const remove = (index) => onChange(lines.filter((_, i) => i !== index));
  const moveLine = (index, to) => {
    if (to < 0 || to >= lines.length) return;
    const next = [...lines];
    const [line] = next.splice(index, 1);
    next.splice(to, 0, line);
    onChange(next);
  };
  const add = () => onChange([...lines, { key: key(), name: '', short: '', price: '', quantity: '1', unit: recipe?.yieldUnit && units.find((unit) => unit.id === recipe.yieldUnit)?.dimension === 'volume' ? 'pint' : recipe?.yieldUnit || 'pint', icon: '' }]);
  const dimension = recipe ? (recipe.lineDimensions?.length ? recipe.lineDimensions : units.find((unit) => unit.id === recipe.yieldUnit)?.dimension) : undefined;

  return (
    <div className="admin-recipe purchase-lines">
      <h3>Sizes customers can buy</h3>
      <p className="admin-muted">
        {onWebsite
          ? 'These are the sizes, prices and icons the website and app show for this flavor, and what checkout charges.'
          : 'Choose the website flavor above to sell these sizes on the website and app.'}{' '}
        &ldquo;Holds&rdquo; is how much of the recipe goes in one, which works out its cost.
      </p>
      {lines.length ? (
        <div className="purchase-lines-table" role="table" aria-label="Sizes">
          <div className="purchase-lines-row purchase-lines-head" role="row">
            <span role="columnheader">Icon</span>
            <span role="columnheader">Size</span>
            <span role="columnheader">Price</span>
            <span role="columnheader">Holds</span>
            <span role="columnheader">Cost</span>
            <span role="columnheader" aria-label="Actions" />
          </div>
          {lines.map((line, index) => {
            const cost = costs[index];
            return (
              <div className="purchase-lines-row" role="row" key={line.key}>
                <IconPicker value={line.icon} onChange={(icon) => setLine(index, { icon })} authHeaders={authHeaders} canEdit={canEdit} label={line.name} />
                <span className="purchase-lines-name">
                  <input value={line.name} onChange={(event) => setLine(index, { name: event.target.value })} placeholder="Pint" maxLength={40} aria-label="Size name" disabled={!canEdit} />
                  <input value={line.short} onChange={(event) => setLine(index, { short: event.target.value })} placeholder="Short name" maxLength={12} aria-label="Short name (optional)" title="Optional shorter name for small buttons, like ½ Gal" disabled={!canEdit} />
                </span>
                <span className="purchase-lines-price">
                  <span aria-hidden="true">$</span>
                  <input type="number" min="0" step="0.01" value={line.price} onChange={(event) => setLine(index, { price: event.target.value })} placeholder="7.95" aria-label={`${line.name || 'Size'} price`} disabled={!canEdit} />
                </span>
                <span className="purchase-lines-holds">
                  <input type="text" inputMode="decimal" value={line.quantity} onChange={(event) => setLine(index, { quantity: event.target.value })} placeholder="1" aria-label={`How much ${line.name || 'it'} holds`} disabled={!canEdit} />
                  <UnitSelect units={units} dimensions={dimensions} value={line.unit} onChange={(unit) => setLine(index, { unit })} dimension={dimension} ariaLabel={`${line.name || 'Size'} unit`} />
                </span>
                <span className="purchase-lines-cost">
                  {cost?.cost != null ? (
                    <>
                      {money(cost.cost)}
                      {cost.margin != null ? <small>{percent(cost.margin)} margin</small> : null}
                    </>
                  ) : (
                    <small className="admin-muted">{recipe ? '—' : 'No recipe'}</small>
                  )}
                </span>
                {canEdit ? (
                  <span className="purchase-lines-actions">
                    <button type="button" onClick={() => moveLine(index, index - 1)} disabled={index === 0} aria-label={`Move ${line.name || 'size'} up`}>
                      ↑
                    </button>
                    <button type="button" onClick={() => moveLine(index, index + 1)} disabled={index === lines.length - 1} aria-label={`Move ${line.name || 'size'} down`}>
                      ↓
                    </button>
                    <button type="button" onClick={() => remove(index)} aria-label={`Remove ${line.name || 'size'}`}>
                      ×
                    </button>
                  </span>
                ) : (
                  <span />
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="admin-muted">No sizes yet.{onWebsite ? ' Until you add one, the website uses its usual Pint, Quart and Half Gallon.' : ''}</p>
      )}
      {canEdit ? (
        <div className="purchase-lines-buttons">
          <button type="button" className="admin-button" onClick={add}>
            + Add size
          </button>
          {applyAll ? (
            <button type="button" className="admin-link-button" onClick={applyAll}>
              Use these sizes for all ice cream
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export default PurchaseLines;
