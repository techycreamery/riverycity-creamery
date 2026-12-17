import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';

const STAGE = { published: 'Published', testing: 'Testing', archived: 'Archived' };

// A recipe laid out like a recipe card: ingredients up top, numbered steps below.
// Shows the version open in the editor (unsaved changes included) and can be printed.
function RecipeCard({ form, items, onClose }) {
  useEffect(() => {
    document.body.classList.add('recipe-card-open');
    const onKey = (event) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('recipe-card-open');
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const byId = new Map(items.map((item) => [item._id, item]));
  const version = form.versions?.[form.vi];
  const ingredients = (form.components || []).filter((line) => line.itemId);
  const tools = (form.equipment || []).filter((line) => line.itemId);
  const steps = (form.steps || []).filter((step) => String(step.text || '').trim() || (step.media || []).length);

  return createPortal(
    <div className="admin-dialog-backdrop recipe-card-backdrop" role="presentation" onClick={onClose}>
      <article className="recipe-card" role="dialog" aria-modal="true" aria-label={`${form.name} recipe`} onClick={(event) => event.stopPropagation()}>
        <header className="recipe-card-head">
          <div>
            <p className="recipe-card-kicker">
              {form.category || 'Recipe'}
              {version ? ` · ${version.label}${version.stage && version.stage !== 'published' ? ` (${STAGE[version.stage] || version.stage})` : ''}` : ''}
            </p>
            <h2>{form.name || 'Untitled recipe'}</h2>
            <p className="recipe-card-yield">
              Makes {form.yieldQuantity || 1} {form.yieldUnit || 'each'}
            </p>
          </div>
          <div className="recipe-card-actions">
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
                    <span className="recipe-card-amount">
                      {line.quantity} {line.unit}
                    </span>
                    <span>
                      {item?.name || 'Missing item'}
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
                  <p>{step.text}</p>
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
