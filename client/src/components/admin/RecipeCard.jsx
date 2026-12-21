import { allergenLine, groupAllergenNotes } from './Allergens';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { parseAmount, formatAmount, amountForSave } from './amounts';

const STAGE = { published: 'Published', testing: 'Testing', archived: 'Archived' };
const PRESETS = [0.5, 1, 2, 3, 4];
const FRACTIONS = [[1, 8], [1, 4], [1, 3], [3, 8], [1, 2], [5, 8], [2, 3], [3, 4], [7, 8]];
// Kitchen units read best as fractions (1 1/2 cups); weights and the like as decimals.
const SPOON = /^(tsp|teaspoons?|tbsp|tablespoons?|cups?|fl oz|oz|ounces?|lbs?|pounds?|pints?|pt|quarts?|qt|half gallons?|gallons?|each|dozen|eggs?|yolks?|whites?)$/i;

function scaledText(value, unit) {
  if (!Number.isFinite(value)) return '';
  if (SPOON.test(String(unit || '').trim())) {
    const whole = Math.floor(value + 0.02);
    const rest = value - whole;
    if (rest < 0.02) return String(whole);
    const [top, bottom] = FRACTIONS.reduce((best, f) => (Math.abs(rest - f[0] / f[1]) < Math.abs(rest - best[0] / best[1]) ? f : best));
    if (Math.abs(rest - top / bottom) < 0.04) return `${whole ? `${whole} ` : ''}${top}/${bottom}`;
  }
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return String(Number(value.toFixed(digits)));
}

// "200 g", "1/8 tsp", "1 1/2 cups" in a step: the number is scaled, the rest kept.
const STEP_AMOUNT = /(\d+[ -]\d+\/\d+|\d+\/\d+|\d*\.\d+|\d+)(\s?)(kg|g|grams?|mg|ml|mL|l|L|liters?|litres?|tsp|teaspoons?|tbsp|tablespoons?|cups?|fl oz|oz|ounces?|lbs?|pounds?|pints?|pt|quarts?|qt|half gallons?|gallons?|eggs?|yolks?|whites?)\b/g;
function scaleStep(text, factor) {
  if (factor === 1) return text;
  const parts = [];
  let last = 0;
  String(text || '').replace(STEP_AMOUNT, (match, number, space, unit, offset) => {
    const value = parseAmount(number);
    if (!Number.isFinite(value)) return match;
    parts.push(text.slice(last, offset), <strong key={offset} className="recipe-card-scaled">{scaledText(value * factor, unit)}{space}{unit}</strong>);
    last = offset + match.length;
    return match;
  });
  parts.push(String(text || '').slice(last));
  return parts;
}

// A recipe laid out like a recipe card: ingredients up top, numbered steps below.
// Shows the version open in the editor (unsaved changes included) and can be printed.
// A saved recipe, shaped like the editor's form, showing its published version.
export function cardFormFor(item) {
  const versions = item.versions?.length ? item.versions : [{ id: '', label: 'Version 1', stage: 'published', ...item }];
  const vi = Math.max(0, versions.findIndex((version) => version.id && version.id === item.publishedVersionId));
  const version = versions[vi];
  return {
    ...item,
    versions,
    vi,
    yieldQuantity: formatAmount(version.yieldQuantity ?? 1, version.yieldUnit || 'each'),
    yieldUnit: version.yieldUnit || 'each',
    components: (version.components || []).map((line) => ({ ...line, quantity: formatAmount(line.quantity, line.unit) })),
    equipment: version.equipment || [],
    steps: version.steps || [],
    notes: version.notes || ''
  };
}

// The recipe fields one version holds, for editing on the card.
const draftFrom = (form) => ({
  yieldQuantity: String(form.yieldQuantity ?? '1'),
  yieldUnit: form.yieldUnit || 'each',
  components: (form.components || []).map((line) => ({ itemId: line.itemId, unit: line.unit, quantity: String(line.quantity ?? '') })),
  steps: (form.steps || []).map((step) => ({ ...step, text: step.text || '' })),
  notes: form.notes || ''
});
const versionForSave = (version) => ({
  ...version,
  yieldQuantity: amountForSave(version.yieldQuantity),
  components: (version.components || []).map((line) => ({ ...line, quantity: amountForSave(line.quantity) }))
});

function RecipeCard({ form: startForm, items: startItems, onClose: close, startFull = false, startFactor = 1, itemId = startForm?._id, canEdit = false, request, onSaved }) {
  // What the card shows: the recipe as opened, then as last saved from the card.
  const [form, setForm] = useState(startForm);
  const [items, setItems] = useState(startItems);
  // Editing right on the card (owners and managers): a copy of this version's recipe.
  const [draft, setDraft] = useState(null);
  const [units, setUnits] = useState([]);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const editing = Boolean(draft);
  const dirty = editing && JSON.stringify(draft) !== JSON.stringify(draftFrom(form));
  const editingRef = useRef(false);
  editingRef.current = dirty;
  const onClose = useCallback(() => {
    if (editingRef.current && !window.confirm('Close without saving your changes to this recipe?')) return;
    close();
  }, [close]);
  const startEditing = async () => {
    setEditError('');
    try {
      const payload = await request('/catalog');
      setItems(payload.items || items);
      setUnits(payload.units || []);
      setDraft(draftFrom(form));
    } catch (loadError) {
      setEditError(loadError.message);
    }
  };
  const cancelEditing = () => {
    if (dirty && !window.confirm('Throw away your changes to this recipe?')) return;
    setDraft(null);
    setEditError('');
  };
  const setLine = (index, changes) => setDraft((current) => ({ ...current, components: current.components.map((line, i) => (i === index ? { ...line, ...changes } : line)) }));
  const setStep = (index, text) => setDraft((current) => ({ ...current, steps: current.steps.map((step, i) => (i === index ? { ...step, text } : step)) }));
  const move = (key, index, by) =>
    setDraft((current) => {
      const list = [...current[key]];
      const to = index + by;
      if (to < 0 || to >= list.length) return current;
      [list[index], list[to]] = [list[to], list[index]];
      return { ...current, [key]: list };
    });
  const saveDraft = async () => {
    setSaving(true);
    setEditError('');
    try {
      const vi = form.vi || 0;
      const versions = (form.versions?.length ? form.versions : [{ id: '', label: 'Version 1', stage: 'published' }]).map((version, index) =>
        versionForSave(index === vi ? { ...version, ...draft, equipment: form.equipment || version.equipment || [], components: draft.components.filter((line) => line.itemId) } : version)
      );
      const body = {
        type: 'product',
        name: form.name,
        category: form.category || '',
        media: form.media || [],
        onHand: form.onHand ?? '',
        siteFlavors: form.siteFlavors ?? [],
        versions
      };
      const payload = await request(`/catalog/${itemId}`, { method: 'PATCH', body });
      const saved = payload.item;
      const next = cardFormFor(saved);
      // Keep showing the version that was edited.
      const index = Math.max(0, (saved.versions || []).findIndex((version) => version.id === versions[vi]?.id));
      setForm(saved.versions?.length ? { ...next, vi: index, ...draftFrom({ ...saved.versions[index], components: (saved.versions[index].components || []).map((line) => ({ ...line, quantity: formatAmount(line.quantity, line.unit) })), yieldQuantity: formatAmount(saved.versions[index].yieldQuantity, saved.versions[index].yieldUnit) }), equipment: saved.versions[index].equipment || [] } : next);
      setItems((current) => current.map((item) => (item._id === saved._id ? saved : item)));
      setDraft(null);
      onSaved?.(saved);
    } catch (saveError) {
      setEditError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  const [factor, setFactor] = useState(startFactor);
  const [full, setFull] = useState(startFull);
  // A recipe used in this one, opened on top of this card.
  const [sub, setSub] = useState(null);
  const subOpen = useRef(false);
  subOpen.current = Boolean(sub);
  const closeSub = useCallback(() => setSub(null), []);
  const [custom, setCustom] = useState(PRESETS.includes(startFactor) ? '' : scaledText(startFactor));
  const scale = (amount, unit) => {
    const value = parseAmount(amount);
    return Number.isFinite(value) ? scaledText(value * factor, unit) : amount;
  };
  const pickCustom = (text) => {
    setCustom(text);
    const value = parseAmount(text);
    if (Number.isFinite(value) && value > 0) setFactor(value);
  };
  useEffect(() => {
    document.body.classList.add('recipe-card-open');
    // Esc closes only the card on top.
    const onKey = (event) => event.key === 'Escape' && !subOpen.current && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      if (!document.querySelector('.recipe-card')) document.body.classList.remove('recipe-card-open');
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const byId = new Map(items.map((item) => [item._id, item]));
  const version = form.versions?.[form.vi];
  const ingredients = (form.components || []).filter((line) => line.itemId);
  const unitById = new Map(units.map((unit) => [unit.id, unit]));
  // The unit types a line can use: its own, or weight and volume both for an
  // ingredient with a conversion.
  const dimensionOf = (id) => {
    const used = byId.get(id);
    if (used?.lineDimensions?.length) return used.lineDimensions;
    const own = unitById.get(used?.type === 'product' ? used.yieldUnit : used?.unit)?.dimension;
    return own ? [own] : [];
  };
  const choices = items.filter((item) => (item.type === 'ingredient' || item.type === 'product') && item._id !== itemId).sort((a, b) => a.name.localeCompare(b.name));
  const unitSelect = (value, onChange, dimension, label) => (
    <select value={value} onChange={(event) => onChange(event.target.value)} aria-label={label}>
      {units.filter((unit) => !dimension?.length || dimension.includes(unit.dimension) || unit.id === value).map((unit) => (
        <option key={unit.id} value={unit.id}>{unit.label || unit.id}</option>
      ))}
    </select>
  );
  const tools = (form.equipment || []).filter((line) => line.itemId);
  const steps = (form.steps || []).filter((step) => String(step.text || '').trim() || (step.media || []).length);

  return createPortal(
    <div className="admin-dialog-backdrop recipe-card-backdrop" role="presentation" onClick={(event) => event.target === event.currentTarget && onClose()}>
      {sub ? <RecipeCard form={cardFormFor(sub)} items={items} onClose={closeSub} startFull={full} startFactor={factor} canEdit={canEdit} request={request} onSaved={(saved) => setItems((current) => current.map((item) => (item._id === saved._id ? saved : item)))} /> : null}
      <article className={`recipe-card${full ? ' is-full' : ''}${sub ? ' is-behind' : ''}${editing ? ' is-editing' : ''}`} role="dialog" aria-modal="true" aria-label={`${form.name} recipe`} onClick={(event) => event.stopPropagation()}>
        <header className="recipe-card-head">
          <div>
            <p className="recipe-card-kicker">
              {form.category || 'Recipe'}
              {version ? ` · ${version.label}${version.stage && version.stage !== 'published' ? ` (${STAGE[version.stage] || version.stage})` : ''}` : ''}
              {factor !== 1 ? ` · Scaled ×${scaledText(factor)}` : ''}
            </p>
            <h2>{form.name || 'Untitled recipe'}</h2>
            {editing ? (
              <p className="recipe-card-yield recipe-card-edit-row">
                Makes
                <input type="text" inputMode="decimal" value={draft.yieldQuantity} onChange={(event) => setDraft((current) => ({ ...current, yieldQuantity: event.target.value }))} aria-label="Makes how much" />
                {unitSelect(draft.yieldUnit, (value) => setDraft((current) => ({ ...current, yieldUnit: value })), null, 'Makes unit')}
              </p>
            ) : (
              <p className="recipe-card-yield">
                Makes {scale(form.yieldQuantity || 1, form.yieldUnit)} {form.yieldUnit || 'each'}
              </p>
            )}
            {editing ? null : (
            <div className="recipe-card-scale" role="group" aria-label="Scale the recipe">
              <span>Scale</span>
              {PRESETS.map((value) => (
                <button key={value} type="button" className={factor === value ? 'is-active' : ''} aria-pressed={factor === value} onClick={() => { setFactor(value); setCustom(''); }}>
                  {value === 0.5 ? '½' : value}×
                </button>
              ))}
              <input
                type="text"
                inputMode="decimal"
                value={custom}
                onChange={(event) => pickCustom(event.target.value)}
                placeholder="Other"
                aria-label="Other multiplier, like 1.5 or 1/3"
                className={custom && factor !== 1 && !PRESETS.includes(factor) ? 'is-active' : ''}
              />
            </div>
            )}
          </div>
          <div className="recipe-card-actions">
            {editing ? (
              <>
                <button type="button" className="admin-button" onClick={cancelEditing} disabled={saving}>Cancel</button>
                <button type="button" className="admin-button admin-button-primary" onClick={saveDraft} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
              </>
            ) : canEdit && itemId && request ? (
              <button type="button" className="admin-button" onClick={startEditing} title="Change this recipe right here">✎ Edit</button>
            ) : null}
            <button type="button" className="admin-button recipe-card-size" onClick={() => setFull((value) => !value)} aria-pressed={full} title={full ? 'Back to the normal size' : 'Fill the screen'}>
              {full ? '⤡ Smaller' : '⤢ Full screen'}
            </button>
            {editing ? null : (
              <>
                <button type="button" className="admin-button" onClick={() => window.print()}>
                  Print
                </button>
                <button type="button" className="admin-button admin-button-primary" onClick={onClose}>
                  Close
                </button>
              </>
            )}
          </div>
        </header>
        {editError ? <p className="account-error recipe-card-error">{editError}</p> : null}
        {editing ? (
          <p className="recipe-card-edit-note">Editing {form.versions?.[form.vi || 0]?.label ? `version ${form.versions[form.vi || 0].label}` : 'this recipe'}. Amounts can be fractions like 1/8 or 1 1/2.</p>
        ) : null}

        {!editing && allergenLine(byId.get(itemId)?.containsAllergens) ? (
          <p className="recipe-card-allergens">
            <strong>{allergenLine(byId.get(itemId).containsAllergens)}</strong>
            {groupAllergenNotes(byId.get(itemId).allergenNotes).map((entry) => ` ${entry.note} (${entry.from.join(', ')})`).join('')}
          </p>
        ) : null}

        <section className="recipe-card-section">
          <h3>Ingredients</h3>
          {editing ? (
            <div className="recipe-card-edit-list">
              {draft.components.map((line, index) => (
                <div key={index} className="recipe-card-edit-line">
                  <input type="text" inputMode="decimal" value={line.quantity} onChange={(event) => setLine(index, { quantity: event.target.value })} aria-label="Amount" className="recipe-card-edit-amount" />
                  {unitSelect(line.unit, (value) => setLine(index, { unit: value }), dimensionOf(line.itemId), 'Unit')}
                  <select
                    value={line.itemId}
                    onChange={(event) => {
                      const dimension = dimensionOf(event.target.value);
                      const keep = !dimension.length || dimension.includes(unitById.get(line.unit)?.dimension);
                      const used = byId.get(event.target.value);
                      setLine(index, { itemId: event.target.value, unit: keep ? line.unit : (used?.type === 'product' ? used.yieldUnit : used?.unit) || line.unit });
                    }}
                    aria-label="Ingredient or recipe"
                  >
                    <option value="">Choose…</option>
                    {choices.map((item) => (
                      <option key={item._id} value={item._id}>{item.name}{item.type === 'product' ? ' (recipe)' : ''}</option>
                    ))}
                  </select>
                  <button type="button" className="admin-link-button" onClick={() => move('components', index, -1)} aria-label="Move up" disabled={!index}>↑</button>
                  <button type="button" className="admin-link-button" onClick={() => move('components', index, 1)} aria-label="Move down" disabled={index === draft.components.length - 1}>↓</button>
                  <button type="button" className="admin-link-button" onClick={() => setDraft((current) => ({ ...current, components: current.components.filter((_, i) => i !== index) }))} aria-label="Remove this line">✕</button>
                </div>
              ))}
              <button type="button" className="admin-button" onClick={() => setDraft((current) => ({ ...current, components: [...current.components, { itemId: '', quantity: '', unit: 'g' }] }))}>+ Add ingredient</button>
            </div>
          ) : ingredients.length ? (
            <ul className="recipe-card-ingredients">
              {ingredients.map((line, index) => {
                const item = byId.get(line.itemId);
                return (
                  <li key={`${line.itemId}-${index}`}>
                    <span className={`recipe-card-amount${factor !== 1 ? ' recipe-card-scaled' : ''}`}>
                      {scale(line.quantity, line.unit)} {line.unit}
                    </span>
                    <span>
                      {item?.type === 'product' ? (
                        <button type="button" className="recipe-card-sublink" onClick={() => setSub(item)} title={`View the ${item.name} recipe`}>
                          {item.name}
                        </button>
                      ) : (
                        item?.name || 'Missing item'
                      )}
                      {item?.type === 'product' ? <em className="recipe-card-sub"> (recipe)</em> : null}
                      {item?.brand ? <em className="recipe-card-sub"> · {item.brand}</em> : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="admin-muted">No ingredients listed yet.</p>
          )}
        </section>

        {tools.length ? (
          <section className="recipe-card-section">
            <h3>Equipment</h3>
            <ul className="recipe-card-equipment">
              {tools.map((line, index) => (
                <li key={`${line.itemId}-${index}`}>
                  {byId.get(line.itemId)?.name || 'Missing equipment'}
                  {line.required === false ? <em className="recipe-card-sub"> (optional)</em> : null}
                  {line.note ? <em className="recipe-card-sub"> · {line.note}</em> : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="recipe-card-section">
          <h3>Instructions</h3>
          {editing ? (
            <div className="recipe-card-edit-list">
              {draft.steps.map((step, index) => (
                <div key={index} className="recipe-card-edit-line recipe-card-edit-step">
                  <span className="recipe-card-step-number">{index + 1}.</span>
                  <textarea value={step.text} rows={2} onChange={(event) => setStep(index, event.target.value)} aria-label={`Step ${index + 1}`} />
                  <button type="button" className="admin-link-button" onClick={() => move('steps', index, -1)} aria-label="Move up" disabled={!index}>↑</button>
                  <button type="button" className="admin-link-button" onClick={() => move('steps', index, 1)} aria-label="Move down" disabled={index === draft.steps.length - 1}>↓</button>
                  <button type="button" className="admin-link-button" onClick={() => setDraft((current) => ({ ...current, steps: current.steps.filter((_, i) => i !== index) }))} aria-label="Remove this step">✕</button>
                </div>
              ))}
              <button type="button" className="admin-button" onClick={() => setDraft((current) => ({ ...current, steps: [...current.steps, { text: '', media: [] }] }))}>+ Add step</button>
            </div>
          ) : steps.length ? (
            <ol className="recipe-card-steps">
              {steps.map((step, index) => (
                <li key={index}>
                  <p>{scaleStep(step.text, factor)}</p>
                  {(step.media || []).some((entry) => entry.type === 'image') ? (
                    <div className="recipe-card-photos">
                      {step.media
                        .filter((entry) => entry.type === 'image')
                        .map((entry) => (
                          <img key={entry.url} src={entry.url} alt={entry.caption || `Step ${index + 1}`} loading="lazy" />
                        ))}
                    </div>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : (
            <p className="admin-muted">No steps written yet.</p>
          )}
        </section>

        {editing ? (
          <section className="recipe-card-section">
            <h3>Notes</h3>
            <textarea className="recipe-card-edit-notes" rows={3} value={draft.notes} onChange={(event) => setDraft((current) => ({ ...current, notes: event.target.value }))} aria-label="Notes" />
          </section>
        ) : String(form.notes || '').trim() ? (
          <section className="recipe-card-section">
            <h3>Notes</h3>
            <p className="recipe-card-notes">{form.notes}</p>
          </section>
        ) : null}
      </article>
    </div>,
    document.body
  );
}

export default RecipeCard;
