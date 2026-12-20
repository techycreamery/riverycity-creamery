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
    icon: line.icon || '',
    values: line.values || null,
    sku: line.sku || '',
    cost: line.cost == null ? '' : String(line.cost),
    onHand: line.onHand == null ? '' : String(line.onHand),
    reorderAt: line.reorderAt == null ? '' : String(line.reorderAt),
    fillTo: line.fillTo == null ? '' : String(line.fillTo),
    active: line.active !== false
  }));

export const linesForSave = (lines = []) =>
  lines.map(({ key: _key, ...line }) => ({ ...line, quantity: amountForSave(line.quantity) }));

// Every combination of the options' values: [{ Size: 'S', Color: 'Black' }, ...].
export function combinations(options) {
  return options.reduce((list, option) => list.flatMap((partial) => option.values.map((value) => ({ ...partial, [option.name]: value }))), [{}]);
}
const sameText = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const labelOf = (options, values) => options.map((option) => values?.[option.name] || '?').join(' / ');

// Variants for these options. Ones you already have (same values, or for a single
// option the same name) keep their id, price, SKU, cost and count.
export function makeVariants(options, lines, { made, fallbackPrice }) {
  const usable = options.filter((option) => option.name.trim() && option.values.length);
  const template = lines[0] || {};
  return combinations(usable).map((values) => {
    const label = labelOf(usable, values);
    const existing =
      lines.find((line) => line.values && usable.every((option) => sameText(line.values[option.name], values[option.name]))) ||
      lines.find((line) => sameText(line.name, label));
    if (existing) return { ...existing, values, name: label };
    return {
      key: key(),
      name: label,
      short: '',
      price: template.price ?? fallbackPrice ?? '',
      quantity: made ? template.quantity || '1' : '1',
      unit: made ? template.unit || 'pint' : 'each',
      icon: '',
      values,
      sku: '',
      cost: '',
      onHand: '',
      reorderAt: '',
      fillTo: '',
      active: true
    };
  });
}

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

// One option (Size, Color…): its name and its values, typed with commas.
function OptionRow({ option, onChange, onRemove, canEdit, index }) {
  const [text, setText] = useState(option.values.join(', '));
  useEffect(() => {
    setText((current) => (current.split(',').map((value) => value.trim()).filter(Boolean).join('|') === option.values.join('|') ? current : option.values.join(', ')));
  }, [option.values]);
  return (
    <div className="variant-option">
      <input value={option.name} onChange={(event) => onChange({ ...option, name: event.target.value })} placeholder={index === 0 ? 'Size' : index === 1 ? 'Color' : 'Style'} maxLength={30} aria-label={`Option ${index + 1} name`} disabled={!canEdit} />
      <input
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          const seen = new Set();
          onChange({ ...option, values: event.target.value.split(',').map((value) => value.trim()).filter((value) => value && !seen.has(value.toLowerCase()) && seen.add(value.toLowerCase())) });
        }}
        placeholder={index === 0 ? 'Small, Medium, Large' : 'Black, White'}
        aria-label={`${option.name || 'Option'} choices, separated by commas`}
        disabled={!canEdit}
      />
      {canEdit ? (
        <button type="button" className="admin-link-button" onClick={onRemove}>
          Remove
        </button>
      ) : null}
    </div>
  );
}

// Products > a product: what customers can buy. Optional options (Size, Color)
// make variants; each variant (or size) has its own price, SKU, cost and count.
//   made     filled from a recipe (ice cream): each holds an amount of it, which
//            works out its cost, and has a website icon.
//   bought   bought in (a T-shirt): its cost is typed per variant.
function PurchaseLines({ lines, onChange, options = [], onOptions, made = true, units, dimensions, recipe, costs, canEdit, authHeaders, onWebsite, applyAll, fallbackPrice }) {
  const setLine = (index, changes) => onChange(lines.map((line, i) => (i === index ? { ...line, ...changes } : line)));
  const remove = (index) => onChange(lines.filter((_, i) => i !== index));
  const moveLine = (index, to) => {
    if (to < 0 || to >= lines.length) return;
    const next = [...lines];
    const [line] = next.splice(index, 1);
    next.splice(to, 0, line);
    onChange(next);
  };
  const add = () => onChange([...lines, { key: key(), name: '', short: '', price: '', quantity: '1', unit: !made ? 'each' : recipe?.yieldUnit && units.find((unit) => unit.id === recipe.yieldUnit)?.dimension === 'volume' ? 'pint' : recipe?.yieldUnit || 'pint', icon: '', sku: '', cost: '', onHand: '', reorderAt: '', fillTo: '', active: true }]);
  const dimension = recipe ? (recipe.lineDimensions?.length ? recipe.lineDimensions : units.find((unit) => unit.id === recipe.yieldUnit)?.dimension) : undefined;
  const hasOptions = options.length > 0;
  const usable = options.filter((option) => option.name.trim() && option.values.length);
  const wanted = usable.length ? combinations(usable).length : 0;
  // Are the variants out of step with the options (a value added or removed)?
  const outOfStep = hasOptions && (wanted !== lines.length || lines.some((line) => !line.values || labelOf(usable, line.values) !== line.name || usable.some((option) => !option.values.some((value) => sameText(value, line.values[option.name])))));
  const setOption = (index, next) => onOptions(options.map((option, i) => (i === index ? next : option)));
  const makeAll = () => onChange(makeVariants(options, lines, { made, fallbackPrice }));
  const allPrice = (price) => onChange(lines.map((line) => ({ ...line, price })));
  const what = hasOptions ? 'variant' : made ? 'size' : 'variant';

  return (
    <div className={`admin-recipe purchase-lines${made ? '' : ' is-bought'}`}>
      <h3>{made ? 'Sizes customers can buy' : 'Options and variants'}</h3>
      <p className="admin-muted">
        {made
          ? onWebsite
            ? 'These are the sizes, prices and icons the website and app show for this flavor, and what checkout charges.'
            : 'Choose the website flavor above to sell these sizes on the website and app.'
          : 'Like Size and Color. Each combination is a variant with its own price, SKU, cost and count.'}{' '}
        {made ? <>&ldquo;Holds&rdquo; is how much of the recipe goes in one, which works out its cost.</> : null}
      </p>

      {onOptions && (hasOptions || canEdit) ? (
        <div className="variant-options">
          {options.map((option, index) => (
            <OptionRow key={index} index={index} option={option} canEdit={canEdit} onChange={(next) => setOption(index, next)} onRemove={() => onOptions(options.filter((_, i) => i !== index))} />
          ))}
          {canEdit ? (
            <div className="variant-option-buttons">
              {options.length < 3 ? (
                <button type="button" className="admin-button" onClick={() => onOptions([...options, { name: options.length ? (options.length === 1 ? 'Color' : 'Style') : made ? 'Size' : 'Size', values: options.length === 0 && made && lines.length ? lines.map((line) => line.name).filter(Boolean) : [] }])}>
                  + Add option{options.length ? '' : ' (size, color…)'}
                </button>
              ) : null}
              {hasOptions ? (
                <button type="button" className={outOfStep ? 'button button-primary' : 'admin-link-button'} onClick={makeAll} disabled={!usable.length}>
                  {lines.length ? `Update variants (${wanted})` : `Make ${wanted} variant${wanted === 1 ? '' : 's'}`}
                </button>
              ) : null}
              {outOfStep && lines.length ? <span className="admin-muted">The options changed: update the variants to match. Ones you already have keep their price, SKU and count.</span> : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {lines.length ? (
        <div className="purchase-lines-table" role="table" aria-label={made ? 'Sizes' : 'Variants'}>
          <div className="purchase-lines-row purchase-lines-head" role="row">
            {made ? <span role="columnheader">Icon</span> : null}
            <span role="columnheader">{hasOptions ? 'Variant' : made ? 'Size' : 'Variant'}</span>
            <span role="columnheader">Price</span>
            {made ? <span role="columnheader">Holds</span> : <span role="columnheader">Costs you</span>}
            <span role="columnheader">{made ? 'Cost' : 'Margin'}</span>
            <span role="columnheader">SKU</span>
            <span role="columnheader">On hand</span>
            <span role="columnheader" title="At or under Low at, a task asks to order or make more, up to Fill to">Low at · Fill to</span>
            <span role="columnheader">Sold</span>
            <span role="columnheader" aria-label="Actions" />
          </div>
          {lines.map((line, index) => {
            const cost = costs[index];
            const label = line.name || `this ${what}`;
            return (
              <div className={`purchase-lines-row${line.active === false ? ' is-off' : ''}`} role="row" key={line.key}>
                {made ? <IconPicker value={line.icon} onChange={(icon) => setLine(index, { icon })} authHeaders={authHeaders} canEdit={canEdit} label={line.name} /> : null}
                <span className="purchase-lines-name">
                  {hasOptions ? (
                    <strong className="variant-name">{line.name}</strong>
                  ) : (
                    <input value={line.name} onChange={(event) => setLine(index, { name: event.target.value })} placeholder={made ? 'Pint' : 'One size'} maxLength={40} aria-label={`${what} name`} disabled={!canEdit} />
                  )}
                  {made ? <input value={line.short} onChange={(event) => setLine(index, { short: event.target.value })} placeholder="Short name" maxLength={12} aria-label="Short name (optional)" title="Optional shorter name for small buttons, like ½ Gal" disabled={!canEdit} /> : null}
                </span>
                <span className="purchase-lines-price" data-label="Price">
                  <span aria-hidden="true">$</span>
                  <input type="number" min="0" step="0.01" value={line.price} onChange={(event) => setLine(index, { price: event.target.value })} placeholder="7.95" aria-label={`${label} price`} disabled={!canEdit} />
                </span>
                {made ? (
                  <span className="purchase-lines-holds" data-label="Holds">
                    <input type="text" inputMode="decimal" value={line.quantity} onChange={(event) => setLine(index, { quantity: event.target.value })} placeholder="1" aria-label={`How much ${label} holds`} disabled={!canEdit} />
                    <UnitSelect units={units} dimensions={dimensions} value={line.unit} onChange={(unit) => setLine(index, { unit })} dimension={dimension} ariaLabel={`${label} unit`} />
                  </span>
                ) : (
                  <span className="purchase-lines-price" data-label="Costs you">
                    <span aria-hidden="true">$</span>
                    <input type="number" min="0" step="0.01" value={line.cost} onChange={(event) => setLine(index, { cost: event.target.value })} placeholder={cost?.cost != null ? String(cost.cost) : '6.50'} aria-label={`What ${label} costs you`} title="Blank uses the product's cost" disabled={!canEdit} />
                  </span>
                )}
                <span className="purchase-lines-cost" data-label={made ? "Cost" : "Margin"}>
                  {cost?.cost != null ? (
                    <>
                      {made ? money(cost.cost) : null}
                      {cost.margin != null ? <small>{percent(cost.margin)}{made ? ' margin' : ''}</small> : null}
                    </>
                  ) : (
                    <small className="admin-muted">{made ? (recipe ? '—' : 'No recipe') : '—'}</small>
                  )}
                </span>
                <span className="purchase-lines-sku" data-label="SKU">
                  <input value={line.sku || ''} onChange={(event) => setLine(index, { sku: event.target.value })} placeholder="SKU" maxLength={60} aria-label={`${label} SKU`} disabled={!canEdit} />
                </span>
                <span className="purchase-lines-onhand" data-label="On hand">
                  <input type="number" min="0" step="any" value={line.onHand ?? ''} onChange={(event) => setLine(index, { onHand: event.target.value })} placeholder="Count" title="Blank: not counted" aria-label={`${label} on hand`} disabled={!canEdit} />
                </span>
                <span className="purchase-lines-levels" data-label="Low at · Fill to">
                  <input type="number" min="0" step="any" value={line.reorderAt ?? ''} onChange={(event) => setLine(index, { reorderAt: event.target.value })} placeholder="Low" title="At or under this, a task asks to make or order more" aria-label={`${label} low at`} disabled={!canEdit} />
                  <input type="number" min="0" step="any" value={line.fillTo ?? ''} onChange={(event) => setLine(index, { fillTo: event.target.value })} placeholder="Fill" title="How many to have after making or ordering more (blank: twice Low at)" aria-label={`${label} fill to`} disabled={!canEdit} />
                </span>
                <span className="purchase-lines-sold" data-label="Sold">
                  <input type="checkbox" checked={line.active !== false} onChange={(event) => setLine(index, { active: event.target.checked })} aria-label={`Sell ${label} now`} title="Untick to stop selling it for now" disabled={!canEdit} />
                </span>
                {canEdit ? (
                  <span className="purchase-lines-actions">
                    <button type="button" onClick={() => moveLine(index, index - 1)} disabled={index === 0} aria-label={`Move ${label} up`}>
                      ↑
                    </button>
                    <button type="button" onClick={() => moveLine(index, index + 1)} disabled={index === lines.length - 1} aria-label={`Move ${label} down`}>
                      ↓
                    </button>
                    {!hasOptions ? (
                      <button type="button" onClick={() => remove(index)} aria-label={`Remove ${label}`}>
                        ×
                      </button>
                    ) : null}
                  </span>
                ) : (
                  <span />
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="admin-muted">
          {hasOptions ? 'Fill in the choices, then make the variants.' : made ? `No sizes yet.${onWebsite ? ' Until you add one, the website uses its usual Pint, Quart and Half Gallon.' : ''}` : ''}
        </p>
      )}
      {canEdit ? (
        <div className="purchase-lines-buttons">
          {!hasOptions && (made || lines.length) ? (
            <button type="button" className="admin-button" onClick={add}>
              + Add {made ? 'size' : 'variant'}
            </button>
          ) : null}
          {lines.length > 1 ? (
            <button
              type="button"
              className="admin-link-button"
              onClick={() => {
                const price = window.prompt(`Price for every ${what}:`, lines[0]?.price || '');
                if (price != null && price !== '') allPrice(price);
              }}
            >
              Same price for all
            </button>
          ) : null}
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
