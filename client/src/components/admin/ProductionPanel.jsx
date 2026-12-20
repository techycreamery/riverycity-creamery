import React, { useCallback, useEffect, useState } from 'react';
import InfoTip from './InfoTip';
import RecipeCard, { cardFormFor } from './RecipeCard';

// "2026-12-18T12:00" -> "Fri, Dec 18 · 12 PM", plus how soon that is.
function when(value) {
  if (!value) return { text: 'No date', soon: '' };
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { text: value, soon: '' };
  const text = `${date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} · ${date
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    .replace(':00', '')}`;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const days = Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()) - start) / 86400000);
  const soon = days < 0 ? 'late' : days === 0 ? 'today' : days === 1 ? 'tomorrow' : days <= 3 ? `in ${days} days` : '';
  return { text, soon };
}

function When({ value }) {
  const { text, soon } = when(value);
  return (
    <span className="production-when">
      {text}
      {soon ? <span className={`production-soon production-soon-${soon === 'late' ? 'late' : 'near'}`}>{soon}</span> : null}
    </span>
  );
}

// "Made 8": adds them to stock and takes off what went into them.
function MadeButton({ row, onMade }) {
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState('');
  const [busy, setBusy] = useState(false);
  if (!row.productId) return null;
  if (!open) {
    return (
      <button type="button" className="admin-link-button production-made" onClick={() => { setCount(String(row.toMake || '')); setOpen(true); }}>
        Made
      </button>
    );
  }
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    const ok = await onMade(row, count);
    setBusy(false);
    if (ok) setOpen(false);
  };
  return (
    <form className="production-made-form" onSubmit={submit}>
      <input type="number" min="1" step="1" value={count} onChange={(event) => setCount(event.target.value)} aria-label={`How many ${row.label} were made`} autoFocus />
      <button type="submit" className="button button-primary" disabled={busy || !(Number(count) > 0)}>
        {busy ? '…' : 'Add'}
      </button>
      <button type="button" className="admin-link-button" onClick={() => setOpen(false)}>
        Cancel
      </button>
    </form>
  );
}

function OnHandInput({ row, onSave }) {
  const [value, setValue] = useState(String(row.onHand));
  const [state, setState] = useState('');
  useEffect(() => setValue(String(row.onHand)), [row.onHand]);
  const commit = async () => {
    if (value === String(row.onHand)) return;
    setState('saving');
    const ok = await onSave(row.key, value);
    setState(ok ? 'saved' : 'error');
    // The saved tick is a brief confirmation, not a lasting mark.
    if (ok) setTimeout(() => setState((current) => (current === 'saved' ? '' : current)), 2000);
    if (!ok) setValue(String(row.onHand));
  };
  return (
    <span className="production-onhand">
      <input
        type="number"
        min="0"
        step="1"
        inputMode="numeric"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
        aria-label={`${row.label} on hand`}
      />
      {state === 'saving' ? <span className="admin-muted">…</span> : state === 'saved' ? <span className="production-saved">✓</span> : null}
    </span>
  );
}

function ProductionPanel({ request, onOpenOrder, canEdit = false }) {
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState({});
  const [showCovered, setShowCovered] = useState(false);
  const [card, setCard] = useState(null);

  // Opens a flavor's recipe card right here, from the saved recipes.
  const openRecipe = async (recipeId) => {
    try {
      const payload = await request('/catalog');
      const items = payload.items || [];
      const recipe = items.find((item) => item._id === recipeId);
      if (recipe) setCard({ form: cardFormFor(recipe), items });
    } catch (loadError) {
      setError(loadError.message);
    }
  };
  const closeCard = useCallback(() => setCard(null), []);

  const load = useCallback(async () => {
    try {
      setPlan(await request('/production'));
      setError('');
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);
  useEffect(() => {
    load();
  }, [load]);

  // Recipes to link a flavor to, when the orders' flavor name matches none.
  const [recipes, setRecipes] = useState(null);
  const needsLink = Boolean(plan?.batches?.some((entry) => !entry.recipeId));
  useEffect(() => {
    if (!canEdit || !needsLink || recipes) return;
    request('/catalog')
      .then((payload) => setRecipes((payload.items || []).filter((item) => item.type === 'product').sort((a, b) => a.name.localeCompare(b.name))))
      .catch(() => setRecipes([]));
  }, [canEdit, needsLink, recipes, request]);
  const linkFlavor = async (flavor, recipeId) => {
    if (!recipeId) return;
    try {
      await request('/production/link', { method: 'PUT', body: { flavor, recipeId } });
      setRecipes(null);
      await load();
    } catch (linkError) {
      setError(linkError.message);
    }
  };

  const saveOnHand = async (key, onHand) => {
    try {
      await request('/production/stock', { method: 'PUT', body: { key, onHand } });
      await load();
      return true;
    } catch (saveError) {
      setError(saveError.message);
      return false;
    }
  };

  const saveMade = async (row, count) => {
    try {
      await request(`/catalog/${row.productId}/made`, { method: 'POST', body: { lineId: row.lineId, count } });
      await load();
      return true;
    } catch (saveError) {
      setError(saveError.message);
      return false;
    }
  };

  const setIncludeUnpaid = async (includeUnpaid) => {
    if (includeUnpaid === plan?.includeUnpaid) return;
    try {
      await request('/production/settings', { method: 'PUT', body: { includeUnpaid } });
      await load();
    } catch (saveError) {
      setError(saveError.message);
    }
  };

  const pickOrder = async (orderId, included) => {
    try {
      await request(`/production/orders/${encodeURIComponent(orderId)}`, { method: 'PUT', body: { included } });
      await load();
    } catch (saveError) {
      setError(saveError.message);
    }
  };

  const rows = plan?.rows || [];
  const toMake = rows.filter((row) => row.toMake > 0);
  const covered = rows.filter((row) => row.toMake === 0);
  const shown = showCovered ? rows : toMake;
  const candidates = plan?.orders || [];
  const orderCount = candidates.filter((entry) => entry.included).length;

  return (
    <div className="production-page">
      {card ? <RecipeCard form={card.form} items={card.items} onClose={closeCard} canEdit={canEdit} request={request} onSaved={() => load()} /> : null}
      <div className="admin-card">
        <div className="admin-panel-head">
          <div className="info-tip-heading">
            <h2>Production</h2>
            <InfoTip label="About production" title="Production">
              <span>Everything the orders in the schedule still need, added up. Choose <strong>Paid orders only</strong> or <strong>Paid and unpaid</strong>, then tick or untick single orders under <strong>Orders</strong>. Orders that are Ready, Out for Delivery, Completed or Cancelled aren&rsquo;t listed.</span>
              <span>
                Type how many of each you already have made in <strong>On hand</strong>. They go to the earliest orders first, so <strong>Make by</strong> is when the first order that isn&rsquo;t covered is due.
              </span>
              <span>
                <strong>To churn</strong> adds up the ice cream left to make by flavor, in half gallons, and in batches of that flavor&rsquo;s recipe.
              </span>
            </InfoTip>
          </div>
          <button type="button" className="admin-button" onClick={load}>
            Refresh
          </button>
        </div>
        {!plan && !error ? <p className="admin-muted">Loading…</p> : null}
        {plan ? (
          <div className="admin-segmented production-mode" role="radiogroup" aria-label="Orders to include">
            {[
              [false, 'Paid orders only'],
              [true, 'Paid and unpaid']
            ].map(([value, label]) => (
              <button key={label} type="button" role="radio" aria-checked={plan.includeUnpaid === value} className={plan.includeUnpaid === value ? 'is-active' : ''} onClick={() => setIncludeUnpaid(value)}>
                {label}
              </button>
            ))}
          </div>
        ) : null}
        {plan ? (
          <div className="production-summary">
            <span>
              <strong>{orderCount}</strong> of {candidates.length} open order{candidates.length === 1 ? '' : 's'} in the schedule
            </span>
            <span>
              <strong>{toMake.length}</strong> item{toMake.length === 1 ? '' : 's'} still to make
            </span>
            <span>
              <strong>{covered.length}</strong> covered by what&rsquo;s on hand
            </span>
          </div>
        ) : null}
        {error ? <p className="account-error">{error}</p> : null}
      </div>

      {candidates.length ? (
        <div className="admin-card">
          <h3 className="production-title">Orders</h3>
          <p className="admin-muted production-note">Tick an order to add it to the schedule, or untick it to leave it out.</p>
          <ul className="production-pick-list">
            {candidates.map((entry) => (
              <li key={entry.orderId} className={entry.included ? 'is-included' : ''}>
                <label className="production-pick">
                  <input type="checkbox" checked={entry.included} onChange={(event) => pickOrder(entry.orderId, event.target.checked)} aria-label={`Include order #${entry.reference} for ${entry.customer} in the schedule`} />
                  <span className="production-pick-body">
                    <span className="production-pick-head">
                      <strong>#{entry.reference}</strong> {entry.customer}
                      {entry.paid ? <span className="production-pay production-pay-paid">Paid</span> : <span className="production-pay production-pay-unpaid">Unpaid · ${entry.amountDue.toFixed(2)} due</span>}
                      <span className="admin-muted">{entry.status}</span>
                    </span>
                    <span className="production-pick-meta">
                      {entry.fulfillment === 'delivery' ? 'Delivery' : 'Pickup'} <When value={entry.due} />
                    </span>
                    <span className="production-pick-items">{entry.items}</span>
                  </span>
                </label>
                <span className="production-pick-side">
                  {entry.byHand ? (
                    <>
                      <span className="admin-muted">{entry.included ? 'Added by hand' : 'Left out by hand'}</span>
                      <button type="button" className="admin-link-button" onClick={() => pickOrder(entry.orderId, null)}>
                        Undo
                      </button>
                    </>
                  ) : null}
                  <button type="button" className="admin-link-button" onClick={() => onOpenOrder?.(entry.orderId)}>
                    Open
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {plan?.batches?.length ? (
        <div className="admin-card">
          <h3 className="production-title">To churn</h3>
          <div className="production-table-wrap">
            <table className="production-table">
              <thead>
                <tr>
                  <th>Flavor</th>
                  <th>Left to make</th>
                  <th className="num">Half gallons</th>
                  <th className="num">Batches</th>
                  <th>Make by</th>
                </tr>
              </thead>
              <tbody>
                {plan.batches.map((entry) => (
                  <tr key={entry.flavor}>
                    <td>
                      {entry.recipeId ? (
                        <button type="button" className="admin-link-button production-recipe-link" onClick={() => openRecipe(entry.recipeId)} title={`View the ${entry.flavor} recipe`}>
                          {entry.flavor}
                        </button>
                      ) : (
                        <strong>{entry.flavor}</strong>
                      )}
                    </td>
                    <td>{entry.sizes}</td>
                    <td className="num">{entry.halfGallons}</td>
                    <td className="num">
                      {entry.batches != null ? (
                        <>
                          <strong>{entry.batches}</strong> <span className="admin-muted">× {entry.recipeYield}</span>
                        </>
                      ) : (
                        entry.recipeId || !canEdit || !recipes?.length ? (
                          <span className="admin-muted">{entry.recipeId ? 'Recipe yield isn’t a volume' : 'No recipe yet'}</span>
                        ) : (
                          <select className="production-link" defaultValue="" onChange={(event) => linkFlavor(entry.flavor, event.target.value)} aria-label={`Link ${entry.flavor} to a recipe`}>
                            <option value="">No recipe · Link one…</option>
                            {recipes.map((recipe) => (
                              <option key={recipe._id} value={recipe._id}>{recipe.name}</option>
                            ))}
                          </select>
                        )
                      )}
                    </td>
                    <td>
                      <When value={entry.makeBy} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {plan ? (
        <div className="admin-card">
          <div className="admin-panel-head">
            <h3 className="production-title">Everything to make</h3>
            {covered.length ? (
              <label className="production-toggle">
                <input type="checkbox" checked={showCovered} onChange={(event) => setShowCovered(event.target.checked)} />
                Show covered ({covered.length})
              </label>
            ) : null}
          </div>
          {!rows.length ? <p className="admin-muted">{candidates.length ? 'No orders are in the schedule. Tick orders above to add them.' : 'No open orders need anything made right now.'}</p> : null}
          {rows.length && !shown.length ? <p className="admin-muted">Everything is covered by what&rsquo;s on hand.</p> : null}
          {shown.length ? (
            <div className="production-table-wrap">
              <table className="production-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th className="num">Ordered</th>
                    <th className="num">On hand</th>
                    <th className="num">To make</th>
                    <th>Make by</th>
                    <th>Orders</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((row) => (
                    <React.Fragment key={row.key}>
                      <tr className={row.toMake ? '' : 'is-covered'}>
                        <td>
                          <strong>{row.label}</strong>
                        </td>
                        <td className="num">{row.needed}</td>
                        <td className="num">
                          <OnHandInput row={row} onSave={saveOnHand} />
                          {row.reorderAt != null ? <small className="admin-muted production-low-at">Low at {row.reorderAt}</small> : null}
                        </td>
                        <td className="num">
                          {row.toMake ? <strong className="production-tomake">{row.toMake}</strong> : <span className="production-covered">Covered</span>}
                          {row.forStock ? <small className="production-for-stock">{row.forOrders ? `${row.forOrders} for orders + ` : ''}{row.forStock} for stock</small> : null}
                          <MadeButton row={row} onMade={saveMade} />
                        </td>
                        <td>{row.toMake ? <When value={row.makeBy} /> : <span className="admin-muted">—</span>}</td>
                        <td>
                          {row.orders.length ? (
                            <button type="button" className="admin-link-button" onClick={() => setOpen((current) => ({ ...current, [row.key]: !current[row.key] }))} aria-expanded={Boolean(open[row.key])}>
                              {row.orders.length} order{row.orders.length === 1 ? '' : 's'} {open[row.key] ? '▴' : '▾'}
                            </button>
                          ) : (
                            <span className="admin-muted">Stock is low</span>
                          )}
                        </td>
                      </tr>
                      {open[row.key] ? (
                        <tr className="production-orders-row">
                          <td colSpan={6}>
                            <ul className="production-orders">
                              {row.orders.map((entry, index) => (
                                <li key={`${entry.orderId}-${index}`}>
                                  <button type="button" className="admin-link-button" onClick={() => onOpenOrder?.(entry.orderId)}>
                                    #{entry.reference}
                                  </button>{' '}
                                  {entry.customer} · {entry.quantity} · {entry.fulfillment === 'delivery' ? 'Delivery' : 'Pickup'} <When value={entry.due} /> <span className="admin-muted">· {entry.status}</span>
                                </li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      ) : null}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export default ProductionPanel;
