import { allergenLine, groupAllergenNotes } from './Allergens';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { parseAmount, formatAmount, amountForSave } from './amounts';
import StepUses, { FactorForm } from './StepUses';
import { UNITS, convert, dimensionOf as unitKind, lineProgress, newLineId, overused, spoonUnit, stepUses, withLineIds } from '../../lib/recipeSteps';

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
  components: withLineIds(form.components || []).map((line) => ({ id: line.id, itemId: line.itemId, unit: line.unit, quantity: String(line.quantity ?? ''), divided: Boolean(line.divided) })),
  steps: (form.steps || []).map((step) => ({ ...step, text: step.text || '', uses: (step.uses || []).map((use) => ({ ...use, quantity: String(use.quantity ?? '') })) })),
  notes: form.notes || ''
});
const versionForSave = (version) => ({
  ...version,
  yieldQuantity: amountForSave(version.yieldQuantity),
  components: (version.components || []).map((line) => ({ ...line, quantity: amountForSave(line.quantity) })),
  steps: (version.steps || []).map((step) => ({ ...step, uses: (step.uses || []).map((use) => ({ ...use, quantity: amountForSave(use.quantity ?? '') })) }))
});

// Steps checked off on this device, so closing the card mid-batch doesn't lose
// your place. Kept 3 days, and dropped if the recipe changes.
const PROGRESS_KEY = 'sb_recipe_progress';
const PROGRESS_MS = 3 * 24 * 3600 * 1000;
function readProgress() {
  try {
    const all = JSON.parse(localStorage.getItem(PROGRESS_KEY) || '{}');
    return Object.fromEntries(Object.entries(all).filter(([, entry]) => Date.now() - entry.at < PROGRESS_MS));
  } catch {
    return {};
  }
}
function writeProgress(key, entry) {
  try {
    const all = readProgress();
    if (entry) all[key] = { ...entry, at: Date.now() };
    else delete all[key];
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(all));
  } catch {
    // private mode: progress lasts while the card is open
  }
}
const signatureOf = (form) => JSON.stringify([withLineIds(form.components || []).map((line) => [line.id, line.itemId, String(line.quantity), line.unit]), (form.steps || []).map((step) => [step.text, step.uses || []])]);
const progressKey = (form, itemId) => (itemId ? `${itemId}:${form.versions?.[form.vi]?.id || ''}` : '');
const NO_PROGRESS = { done: [], checked: {} };

function RecipeCard({ form: startForm, items: startItems, onClose: close, startFull = false, startFactor = 1, itemId = startForm?._id, canEdit = false, request, onSaved, onItemsChanged }) {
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
        reorderAt: form.reorderAt ?? '',
        fillTo: form.fillTo ?? '',
        // Opened from the editor, its unsaved conversion fields; otherwise the saved one.
        ...(form.convAmount !== undefined ? { conversion: { amount: form.convAmount, unit: form.convUnit, equals: form.convEquals, equalsUnit: form.convEqualsUnit } } : {}),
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

  const saveKey = progressKey(form, itemId);
  const signature = signatureOf(form);
  const [progress, setProgress] = useState(() => {
    const saved = readProgress()[progressKey(startForm, itemId)];
    return saved && (startFactor === 1 || saved.factor === startFactor) ? saved : { ...NO_PROGRESS, signature };
  });
  const [factor, setFactor] = useState(progress.signature === signature && progress.done.length ? progress.factor || startFactor : startFactor);
  const [full, setFull] = useState(startFull);
  // A recipe used in this one, opened on top of this card.
  const [sub, setSub] = useState(null);
  const subOpen = useRef(false);
  subOpen.current = Boolean(sub);
  const closeSub = useCallback(() => setSub(null), []);
  const [custom, setCustom] = useState(PRESETS.includes(factor) ? '' : scaledText(factor));
  const scale = (amount, unit) => {
    const value = parseAmount(amount);
    return Number.isFinite(value) ? scaledText(value * factor, unit) : amount;
  };
  const pickCustom = (text) => {
    setCustom(text);
    const value = parseAmount(text);
    if (Number.isFinite(value) && value > 0) changeFactor(value);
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
  const ingredients = withLineIds(form.components || []).filter((line) => line.itemId);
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

  // ---- Making it: steps checked off, and what's left of each ingredient ----
  const itemOf = (line) => byId.get(line.itemId);
  const { done, checked } = progress.signature === signature ? progress : NO_PROGRESS;
  const doneSteps = new Set(done);
  const uses = stepUses(ingredients, steps, itemOf);
  const left = lineProgress(ingredients, uses, doneSteps);
  const tooMuch = new Set(overused(ingredients, uses).map((line) => line.id));
  const track = (next) => {
    setProgress({ ...next, signature, factor });
    if (saveKey) writeProgress(saveKey, next.done.length || Object.keys(next.checked).length ? { ...next, signature, factor } : null);
  };
  const toggleStep = (index) => {
    // The step's ingredients go back to following the steps.
    const nextChecked = { ...checked };
    uses[index].forEach((use) => delete nextChecked[use.lineId]);
    track({ done: doneSteps.has(index) ? done.filter((step) => step !== index) : [...done, index], checked: nextChecked });
  };
  const isUsed = (line) => checked[line.id] ?? left[line.id].state === 'done';
  const changeFactor = (value) => {
    setFactor(value);
    if (saveKey && (done.length || Object.keys(checked).length)) writeProgress(saveKey, { done, checked, signature, factor: value });
  };

  // ---- Units: as written, all by weight, all by volume, or one line at a time ----
  const [unitView, setUnitView] = useState('written');
  const [lineUnits, setLineUnits] = useState({});
  const [needsFactor, setNeedsFactor] = useState(null); // { lineId, unit }
  const unitFor = (line) => {
    if (lineUnits[line.id]) return lineUnits[line.id];
    if (unitKind(line.unit) === 'count' || unitView === 'written') return line.unit;
    if (unitView === 'weight') return unitKind(line.unit) === 'weight' ? line.unit : 'g';
    return unitKind(line.unit) === 'volume' ? line.unit : spoonUnit(parseAmount(line.quantity) * factor, line.unit, itemOf(line)) || line.unit;
  };
  // An amount of a line (in its own unit), scaled and in the unit it's shown in.
  const shown = (line, value = parseAmount(line.quantity)) => {
    const unit = unitFor(line);
    const converted = convert(value * factor, line.unit, unit, itemOf(line));
    if (converted == null) return { text: Number.isFinite(value) ? scaledText(value * factor, line.unit) : line.quantity, unit: line.unit };
    return { text: scaledText(converted, unit), unit };
  };
  const say = (line, value) => {
    const amount = shown(line, value);
    return `${amount.text} ${amount.unit}`;
  };
  const cannotConvert = unitView === 'written' ? [] : ingredients.filter((line) => !lineUnits[line.id] && unitKind(line.unit) !== 'count' && unitKind(line.unit) !== unitView && convert(1, line.unit, unitView === 'weight' ? 'g' : 'cup', itemOf(line)) == null);
  const pickUnit = (line, unit) => {
    if (convert(1, line.unit, unit, itemOf(line)) == null) return setNeedsFactor({ lineId: line.id, unit });
    setNeedsFactor(null);
    return setLineUnits((current) => ({ ...current, [line.id]: unit }));
  };
  const saveFactor = async (line, unit, conversion) => {
    const payload = await request(`/catalog/${line.itemId}/conversion`, { method: 'PATCH', body: { conversion } });
    setItems((current) => current.map((item) => (item._id === payload.item._id ? payload.item : item)));
    setLineUnits((current) => ({ ...current, [line.id]: unit }));
    setNeedsFactor(null);
    onItemsChanged?.();
  };
  const draftUses = editing ? stepUses(draft.components.filter((line) => line.itemId), draft.steps, itemOf) : [];

  return createPortal(
    <div className="admin-dialog-backdrop recipe-card-backdrop" role="presentation" onClick={(event) => event.target === event.currentTarget && onClose()}>
      {sub ? <RecipeCard form={cardFormFor(sub)} items={items} onClose={closeSub} startFull={full} startFactor={factor} canEdit={canEdit} request={request} onItemsChanged={onItemsChanged} onSaved={(saved) => setItems((current) => current.map((item) => (item._id === saved._id ? saved : item)))} /> : null}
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
                <button key={value} type="button" className={factor === value ? 'is-active' : ''} aria-pressed={factor === value} onClick={() => { changeFactor(value); setCustom(''); }}>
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
          <div className="recipe-card-tools">
            <h3>Ingredients</h3>
            {editing || !ingredients.length ? null : (
              <label>
                Show amounts
                <select value={unitView} onChange={(event) => { setUnitView(event.target.value); setLineUnits({}); setNeedsFactor(null); }}>
                  <option value="written">As written</option>
                  <option value="weight">By weight (g)</option>
                  <option value="volume">By volume (cups, tbsp, tsp)</option>
                </select>
              </label>
            )}
          </div>
          {!editing && cannotConvert.length ? (
            <p className="admin-muted">No conversion yet for {cannotConvert.map((line) => itemOf(line)?.name || 'a missing item').join(', ')}, so {cannotConvert.length === 1 ? 'it stays' : 'they stay'} as written.{canEdit ? ' Change its unit below to add one.' : ''}</p>
          ) : null}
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
                  <label className="admin-inline-check recipe-line-divided" title="It goes in more than once">
                    <input type="checkbox" checked={line.divided} onChange={(event) => setLine(index, { divided: event.target.checked })} /> Divided
                  </label>
                  <button type="button" className="admin-link-button" onClick={() => move('components', index, -1)} aria-label="Move up" disabled={!index}>↑</button>
                  <button type="button" className="admin-link-button" onClick={() => move('components', index, 1)} aria-label="Move down" disabled={index === draft.components.length - 1}>↓</button>
                  <button type="button" className="admin-link-button" onClick={() => setDraft((current) => ({ ...current, components: current.components.filter((_, i) => i !== index) }))} aria-label="Remove this line">✕</button>
                </div>
              ))}
              <button type="button" className="admin-button" onClick={() => setDraft((current) => ({ ...current, components: [...current.components, { id: newLineId(), itemId: '', quantity: '', unit: 'g', divided: false }] }))}>+ Add ingredient</button>
            </div>
          ) : ingredients.length ? (
            <ul className="recipe-card-ingredients">
              {ingredients.map((line, index) => {
                const item = byId.get(line.itemId);
                const used = isUsed(line);
                const amount = shown(line);
                const now = left[line.id];
                const using = uses.flatMap((list, step) => list.filter((use) => use.lineId === line.id && use.quantity !== 0).map((use) => ({ ...use, step })));
                const divided = line.divided || using.length > 1;
                return (
                  <li key={`${line.itemId}-${index}`} className={used ? 'is-done' : ''}>
                    <input type="checkbox" checked={used} onChange={() => track({ done, checked: { ...checked, [line.id]: !used } })} aria-label={`${item?.name || 'Ingredient'} used`} />
                    <span className={`recipe-card-amount${factor !== 1 ? ' recipe-card-scaled' : ''}`}>
                      <span className="recipe-card-value">{amount.text}</span>{' '}
                      {UNITS[line.unit] && unitKind(line.unit) !== 'count' ? (
                        <select value={amount.unit} onChange={(event) => pickUnit(line, event.target.value)} aria-label={`Unit for ${item?.name || 'this ingredient'}`} title="Change the unit">
                          {Object.keys(UNITS).filter((unit) => unitKind(unit) !== 'count').map((unit) => (
                            <option key={unit} value={unit}>{unit}</option>
                          ))}
                        </select>
                      ) : line.unit}
                      {amount.unit !== line.unit ? <span className="recipe-card-as-written">{scale(line.quantity, line.unit)} {line.unit}</span> : null}
                    </span>
                    <span className="recipe-card-name">
                      {item?.type === 'product' ? (
                        <button type="button" className="recipe-card-sublink" onClick={() => setSub(item)} title={`View the ${item.name} recipe`}>
                          {item.name}
                        </button>
                      ) : (
                        item?.name || 'Missing item'
                      )}
                      {item?.type === 'product' ? <em className="recipe-card-sub"> (recipe)</em> : null}
                      {item?.brand ? <em className="recipe-card-sub"> · {item.brand}</em> : null}
                      {divided ? <span className="recipe-card-divided">, divided</span> : null}
                      {divided && using.length > 1 ? (
                        <span className="recipe-card-split">{using.map((use) => `${use.quantity == null ? 'some' : say(line, use.quantity)} in step ${use.step + 1}`).join(', ')}</span>
                      ) : null}
                      {tooMuch.has(line.id) ? <span className="recipe-card-split account-error">The steps use more than this.</span> : null}
                      {!used && now.state === 'some' ? <span className="recipe-card-left">{now.left == null ? 'Some used' : `${say(line, now.left)} left`}</span> : null}
                    </span>
                    {needsFactor?.lineId === line.id && item ? (
                      canEdit && request ? (
                        <FactorForm key={needsFactor.unit} item={item} unit={unitKind(line.unit) === 'volume' ? line.unit : needsFactor.unit} onSave={(conversion) => saveFactor(line, needsFactor.unit, conversion)} onCancel={() => setNeedsFactor(null)} />
                      ) : (
                        <p className="recipe-factor">{item.name} needs a weight and volume conversion first. Ask an owner or manager to add it.</p>
                      )
                    ) : null}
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
          <div className="recipe-card-tools">
            <h3>Instructions</h3>
            {!editing && steps.length && (done.length || Object.keys(checked).length) ? (
              <span className="admin-muted" role="status">
                {done.length} of {steps.length} done ·{' '}
                <button type="button" className="admin-link-button" onClick={() => track(NO_PROGRESS)}>Start over</button>
              </span>
            ) : null}
          </div>
          {editing ? (
            <div className="recipe-card-edit-list">
              {draft.steps.map((step, index) => (
                <div key={index} className="recipe-card-edit-line recipe-card-edit-step">
                  <span className="recipe-card-step-number">{index + 1}.</span>
                  <textarea value={step.text} rows={2} onChange={(event) => setStep(index, event.target.value)} aria-label={`Step ${index + 1}`} />
                  <button type="button" className="admin-link-button" onClick={() => move('steps', index, -1)} aria-label="Move up" disabled={!index}>↑</button>
                  <button type="button" className="admin-link-button" onClick={() => move('steps', index, 1)} aria-label="Move down" disabled={index === draft.steps.length - 1}>↓</button>
                  <button type="button" className="admin-link-button" onClick={() => setDraft((current) => ({ ...current, steps: current.steps.filter((_, i) => i !== index) }))} aria-label="Remove this step">✕</button>
                  <StepUses uses={step.uses} guess={draftUses[index]} lines={draft.components.filter((line) => line.itemId)} itemOf={itemOf} stepNumber={index + 1} onChange={(next) => setDraft((current) => ({ ...current, steps: current.steps.map((entry, i) => (i === index ? { ...entry, uses: next } : entry)) }))} />
                </div>
              ))}
              <button type="button" className="admin-button" onClick={() => setDraft((current) => ({ ...current, steps: [...current.steps, { text: '', media: [] }] }))}>+ Add step</button>
            </div>
          ) : steps.length ? (
            <ol className="recipe-card-steps">
              {steps.map((step, index) => (
                <li key={index} className={doneSteps.has(index) ? 'is-done' : ''}>
                  <label className="recipe-card-check">
                    <input type="checkbox" checked={doneSteps.has(index)} onChange={() => toggleStep(index)} aria-label={`Step ${index + 1} done`} />
                    <p className="recipe-card-step-text">{scaleStep(step.text, factor)}</p>
                  </label>
                  {uses[index].some((use) => use.quantity !== 0) ? (
                    <p className="recipe-card-uses">
                      {uses[index].filter((use) => use.quantity !== 0).map((use, position) => {
                        const line = ingredients.find((entry) => entry.id === use.lineId);
                        return <React.Fragment key={use.lineId}>{position ? ' · ' : 'Uses '}<strong>{use.quantity == null ? 'some' : say(line, use.quantity)}</strong> {itemOf(line)?.name || 'missing item'}</React.Fragment>;
                      })}
                    </p>
                  ) : null}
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
