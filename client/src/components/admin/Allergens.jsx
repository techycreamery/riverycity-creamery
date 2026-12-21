import React from 'react';

// The major food allergens, as the server lists them (lib/catalog.js ALLERGENS).
export const ALLERGENS = ['Milk', 'Eggs', 'Fish', 'Shellfish', 'Tree nuts', 'Peanuts', 'Wheat', 'Soy', 'Sesame'];

// Ingredients: tick what it contains, plus an optional note (cross-contact,
// "may contain", a brand's own warning).
export function AllergenPicker({ value = [], note = '', onChange, onNoteChange, canEdit }) {
  const toggle = (name) => onChange(value.includes(name) ? value.filter((entry) => entry !== name) : ALLERGENS.filter((entry) => entry === name || value.includes(entry)));
  return (
    <fieldset className="admin-allergens">
      <legend>Allergens</legend>
      <p className="admin-muted">What it contains. Recipes and products made with it show these too.</p>
      <div className="admin-allergen-choices">
        {ALLERGENS.map((name) => (
          <label key={name} className={`admin-allergen-chip${value.includes(name) ? ' is-on' : ''}`}>
            <input type="checkbox" checked={value.includes(name)} onChange={() => toggle(name)} disabled={!canEdit} />
            {name}
          </label>
        ))}
      </div>
      <label>
        Allergen note (optional)
        <input value={note} maxLength={300} onChange={(event) => onNoteChange(event.target.value)} disabled={!canEdit} placeholder="May contain peanuts. Made on shared equipment with tree nuts." />
      </label>
    </fieldset>
  );
}

// Recipes and products: what their ingredients contain, and where it comes from.
export function AllergenSummary({ allergens, notes = [], title = 'Allergens', empty = 'None of its ingredients list an allergen.' }) {
  if (!allergens) return null;
  return (
    <div className="admin-allergen-summary">
      <h3>{title}</h3>
      {allergens.length ? (
        <ul>
          {allergens.map((entry) => (
            <li key={entry.name}>
              <strong>{entry.name}</strong>
              <span className="admin-muted"> from {entry.from.join(', ')}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="admin-muted">{empty}</p>
      )}
      {notes.length ? (
        <ul className="admin-allergen-notes">
          {groupAllergenNotes(notes).map((entry) => (
            <li key={entry.note}>
              <span className="admin-muted">{entry.from.join(', ')}:</span> {entry.note}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

// One line for a recipe card: "Contains Milk, Wheat."
export function allergenLine(allergens = []) {
  return allergens.length ? `Contains ${allergens.map((entry) => entry.name).join(', ')}.` : '';
}

// The same note from several ingredients, once: [{ note, from: [names] }].
export function groupAllergenNotes(notes = []) {
  const byNote = new Map();
  for (const entry of notes) {
    const key = String(entry.note || '').trim();
    if (!key) continue;
    if (!byNote.has(key)) byNote.set(key, { note: key, from: [] });
    byNote.get(key).from.push(entry.from);
  }
  return [...byNote.values()];
}
