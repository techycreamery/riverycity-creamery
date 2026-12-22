import React from 'react';
import { UNITS, convert, dimensionOf } from '../../lib/recipeSteps';
import { parseAmount } from './amounts';
import './RecipeSteps.css';

// While editing a recipe: which ingredients a step uses, and how much of each.
// Left empty, the recipe card works it out from the step's words (`guess`).
// A blank amount means all that's left of that ingredient.
function StepUses({ uses = [], guess = [], lines, itemOf, onChange, stepNumber }) {
  const lineById = new Map(lines.map((line) => [line.id, line]));
  const nameOf = (line) => itemOf(line)?.name || 'Missing item';
  const rows = uses.filter((use) => lineById.has(use.lineId));
  const free = lines.filter((line) => line.itemId && !rows.some((use) => use.lineId === line.id));
  const set = (index, changes) => onChange(rows.map((use, i) => (i === index ? { ...use, ...changes } : use)));
  const guessed = guess.filter((use) => use.inferred && lineById.has(use.lineId));
  // The guesses as amounts to edit. Adding an ingredient keeps them.
  const fromWords = () => guessed.map((use) => {
    const line = lineById.get(use.lineId);
    const whole = use.quantity == null || Math.abs(use.quantity - parseAmount(line.quantity)) < 0.001;
    return { lineId: line.id, quantity: whole ? '' : String(Math.round(use.quantity * 100) / 100), unit: line.unit };
  });
  const add = (line) => onChange([...(rows.length ? rows : fromWords().filter((use) => use.lineId !== line.id)), { lineId: line.id, quantity: '', unit: line.unit }]);
  return (
    <div className="step-uses">
      {rows.map((use, index) => {
        const line = lineById.get(use.lineId);
        const units = Object.keys(UNITS).filter((unit) => convert(1, line.unit, unit, itemOf(line)) != null);
        return (
          <div key={use.lineId} className="step-uses-row">
            <span className="step-uses-name">{nameOf(line)}</span>
            <input type="text" inputMode="decimal" value={use.quantity ?? ''} placeholder="All that’s left" onChange={(event) => set(index, { quantity: event.target.value, unit: use.unit || line.unit })} aria-label={`How much ${nameOf(line)} step ${stepNumber} uses`} />
            <select value={use.unit || line.unit} onChange={(event) => set(index, { unit: event.target.value })} aria-label={`Unit for ${nameOf(line)}`}>
              {units.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
            </select>
            <button type="button" className="admin-link-button" onClick={() => onChange(rows.filter((_, i) => i !== index))} aria-label={`Step ${stepNumber} doesn't use ${nameOf(line)}`}>✕</button>
          </div>
        );
      })}
      {!rows.length && guessed.length ? (
        <p className="admin-muted">
          Uses, from its words: {guessed.map((use) => nameOf(lineById.get(use.lineId))).join(', ')}.{' '}
          <button type="button" className="admin-link-button" onClick={() => onChange(fromWords())}>
            Set amounts
          </button>
        </p>
      ) : null}
      {free.length ? (
        <select className="step-uses-add" value="" onChange={(event) => add(lineById.get(event.target.value))} aria-label={`Add an ingredient step ${stepNumber} uses`}>
          <option value="">+ Ingredient this step uses</option>
          {free.map((line) => <option key={line.id} value={line.id}>{nameOf(line)} ({line.quantity} {line.unit})</option>)}
        </select>
      ) : null}
    </div>
  );
}

// "1 tbsp of sugar weighs __ g", asked for on the card when there's no factor yet.
export function FactorForm({ item, unit, onSave, onCancel }) {
  const [grams, setGrams] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const volume = dimensionOf(unit) === 'volume' ? unit : 'cup';
  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSave({ amount: grams, unit: 'g', equals: '1', equalsUnit: volume });
    } catch (saveError) {
      setError(saveError.message);
      setBusy(false);
    }
  };
  return (
    <form className="recipe-factor" onSubmit={save}>
      <label>
        1 {volume} of {item.name} weighs
        <input type="text" inputMode="decimal" value={grams} onChange={(event) => setGrams(event.target.value)} autoFocus required aria-label={`Grams in 1 ${volume} of ${item.name}`} />
        g
      </label>
      <button type="submit" className="admin-button admin-button-primary" disabled={busy || !grams.trim()}>{busy ? 'Saving…' : 'Save'}</button>
      <button type="button" className="admin-button" onClick={onCancel} disabled={busy}>Cancel</button>
      <small>Saved on {item.name}, for every recipe that uses it.</small>
      {error ? <span className="account-error">{error}</span> : null}
    </form>
  );
}

export default StepUses;
