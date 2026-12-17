import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { parseAmount, formatAmount } from './amounts';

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

function RecipeCard({ form, items, onClose, startFull = false, startFactor = 1 }) {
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
  const tools = (form.equipment || []).filter((line) => line.itemId);
  const steps = (form.steps || []).filter((step) => String(step.text || '').trim() || (step.media || []).length);

  return createPortal(
    <div className="admin-dialog-backdrop recipe-card-backdrop" role="presentation" onClick={(event) => event.target === event.currentTarget && onClose()}>
      {sub ? <RecipeCard form={cardFormFor(sub)} items={items} onClose={closeSub} startFull={full} startFactor={factor} /> : null}
      <article className={`recipe-card${full ? ' is-full' : ''}${sub ? ' is-behind' : ''}`} role="dialog" aria-modal="true" aria-label={`${form.name} recipe`} onClick={(event) => event.stopPropagation()}>
        <header className="recipe-card-head">
          <div>
            <p className="recipe-card-kicker">
              {form.category || 'Recipe'}
              {version ? ` · ${version.label}${version.stage && version.stage !== 'published' ? ` (${STAGE[version.stage] || version.stage})` : ''}` : ''}
              {factor !== 1 ? ` · Scaled ×${scaledText(factor)}` : ''}
            </p>
            <h2>{form.name || 'Untitled recipe'}</h2>
            <p className="recipe-card-yield">
              Makes {scale(form.yieldQuantity || 1, form.yieldUnit)} {form.yieldUnit || 'each'}
            </p>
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
          </div>
          <div className="recipe-card-actions">
            <button type="button" className="admin-button recipe-card-size" onClick={() => setFull((value) => !value)} aria-pressed={full} title={full ? 'Back to the normal size' : 'Fill the screen'}>
              {full ? '⤡ Smaller' : '⤢ Full screen'}
            </button>
            <button type="button" className="admin-button" onClick={() => window.print()}>
              Print
            </button>
            <button type="button" className="admin-button admin-button-primary" onClick={onClose}>
              Close
            </button>
          </div>
        </header>

        <section className="recipe-card-section">
          <h3>Ingredients</h3>
          {ingredients.length ? (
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
          {steps.length ? (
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

        {String(form.notes || '').trim() ? (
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
