import React, { useState } from 'react';

// Where a product sells and whether it can be bought now (Products form):
// For sale online (and, for a flavor, the website card it sells as), For sale in
// store, and Available, with the reason the website shows when it isn't.
// Owners and managers keep the list of reasons here too.
// localStore / local / onLocal: with several stores, "Available at <store>" for the
// store being counted at (saved at once; the product's own Available is everywhere).
function SellingSettings({ form, set, canEdit, canManageReasons, siteFlavors, siteFlavorOwner, isFlavor, categoryName, reasons, onReasons, request, setError, localStore = null, local = null, onLocal }) {
  const [editingReasons, setEditingReasons] = useState(false);
  const [edits, setEdits] = useState({});
  const [newReason, setNewReason] = useState('');

  const call = async (path, options) => {
    setError('');
    try {
      const payload = await request(path, options);
      if (payload.unavailableReasons) onReasons(payload.unavailableReasons);
      return payload;
    } catch (reasonError) {
      setError(reasonError.message);
      return null;
    }
  };
  const addReason = async (event) => {
    event.preventDefault();
    const name = newReason.trim();
    if (!name) return;
    const payload = await call('/unavailable-reasons', { method: 'POST', body: { name } });
    if (payload) {
      setNewReason('');
      if (!form.available && !form.unavailableReasonId) set('unavailableReasonId', payload.reason._id);
    }
  };
  const renameReason = async (reason) => {
    const name = (edits[reason._id] ?? reason.name).trim();
    if (!name || name === reason.name) return;
    if (await call(`/unavailable-reasons/${reason._id}`, { method: 'PATCH', body: { name } })) setEdits((current) => ({ ...current, [reason._id]: undefined }));
  };
  const moveReason = (index, to) => {
    if (to < 0 || to >= reasons.length) return;
    const ids = reasons.map((reason) => reason._id);
    const [id] = ids.splice(index, 1);
    ids.splice(to, 0, id);
    call('/unavailable-reasons/order', { method: 'PUT', body: { ids } });
  };
  const deleteReason = async (reason) => {
    if (!window.confirm(`Delete the reason "${reason.name}"?`)) return;
    if ((await call(`/unavailable-reasons/${reason._id}`, { method: 'DELETE' })) && form.unavailableReasonId === reason._id) set('unavailableReasonId', '');
  };

  const noCard = form.onlineSale && isFlavor && !form.siteFlavor;
  const reasonName = reasons.find((reason) => reason._id === form.unavailableReasonId)?.name;

  return (
    <fieldset className="selling-settings">
      <legend>Selling</legend>
      <div className="selling-settings-row">
        <label className="admin-inline-check">
          <input type="checkbox" checked={form.onlineSale} onChange={(event) => set('onlineSale', event.target.checked)} disabled={!canEdit} />
          For sale online
        </label>
        <label className="admin-inline-check">
          <input type="checkbox" checked={form.inStoreSale} onChange={(event) => set('inStoreSale', event.target.checked)} disabled={!canEdit} />
          For sale in store
        </label>
      </div>
      {form.onlineSale && isFlavor ? (
        <label className="selling-settings-card">
          On the website as
          <select value={form.siteFlavor} onChange={(event) => set('siteFlavor', event.target.value)} disabled={!canEdit}>
            <option value="">Choose its flavor card…</option>
            {form.siteFlavor && !siteFlavors.includes(form.siteFlavor) ? <option value={form.siteFlavor}>{form.siteFlavor} (no card on the site)</option> : null}
            {siteFlavors.map((flavor) => {
              const taken = siteFlavorOwner(flavor);
              return (
                <option key={flavor} value={flavor} disabled={Boolean(taken)}>
                  {flavor}
                  {taken ? ` (${taken})` : ''}
                </option>
              );
            })}
          </select>
          {noCard ? <small className="selling-settings-warning">Not on the website yet: choose the flavor card it sells as.</small> : null}
        </label>
      ) : null}
      {form.onlineSale && !isFlavor ? (
        <p className="admin-muted">The website doesn&rsquo;t sell {categoryName || 'this category'} yet, so this is saved for when it does.</p>
      ) : null}
      {!form.onlineSale && !form.inStoreSale ? <p className="admin-muted">Not for sale anywhere: it stays here for costing and records.</p> : null}

      <div className="selling-settings-row">
        <label className="admin-inline-check">
          <input
            type="checkbox"
            checked={form.available}
            onChange={(event) => {
              set('available', event.target.checked);
              if (!event.target.checked && !form.unavailableReasonId && reasons[0]) set('unavailableReasonId', reasons[0]._id);
            }}
            disabled={!canEdit}
          />
          Available
        </label>
        {!form.available ? (
          <label className="selling-settings-reason">
            <span className="sr-only">Why it&rsquo;s unavailable</span>
            <select value={form.unavailableReasonId} onChange={(event) => set('unavailableReasonId', event.target.value)} disabled={!canEdit} required>
              <option value="">Why is it unavailable?</option>
              {reasons.map((reason) => (
                <option key={reason._id} value={reason._id}>
                  {reason.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {canManageReasons ? (
          <button type="button" className="admin-link-button" onClick={() => setEditingReasons((open) => !open)} aria-expanded={editingReasons}>
            {editingReasons ? 'Done' : 'Edit reasons'}
          </button>
        ) : null}
      </div>
      {localStore && local && form.available ? (
        <div className="selling-settings-row">
          <label className="admin-inline-check">
            <input
              type="checkbox"
              checked={local.available}
              onChange={(event) => onLocal(event.target.checked ? { available: true } : { available: false, reasonId: local.reasonId || reasons[0]?._id || '' })}
            />
            Available at {localStore.name}
          </label>
          {!local.available ? (
            <label className="selling-settings-reason">
              <span className="sr-only">Why it&rsquo;s unavailable at {localStore.name}</span>
              <select value={local.reasonId} onChange={(event) => onLocal({ available: false, reasonId: event.target.value })}>
                {reasons.map((reason) => (
                  <option key={reason._id} value={reason._id}>
                    {reason.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <span className="admin-muted">Just this store; saved straight away.</span>
        </div>
      ) : null}
      {!form.available ? (
        <p className="admin-muted">
          {form.onlineSale ? (
            <>
              The website shows it with <span className="selling-settings-badge">{reasonName || 'its reason'}</span> and it can&rsquo;t be added to a cart. Carts that have it
              can&rsquo;t check out until it&rsquo;s removed.
            </>
          ) : (
            'It can’t be ordered until it’s available again.'
          )}
        </p>
      ) : null}
      {editingReasons && canManageReasons ? (
        <div className="sellable-category-manager">
          <p className="admin-muted">The reasons staff can pick when a product is unavailable. A reason can be deleted once no unavailable product uses it.</p>
          <ul>
            {reasons.map((reason, index) => {
              const value = edits[reason._id] ?? reason.name;
              return (
                <li key={reason._id} className="sellable-category-edit">
                  <input
                    value={value}
                    maxLength={40}
                    onChange={(event) => setEdits((current) => ({ ...current, [reason._id]: event.target.value }))}
                    onKeyDown={(event) => event.key === 'Enter' && (event.preventDefault(), renameReason(reason))}
                    onBlur={() => renameReason(reason)}
                    aria-label={`Rename ${reason.name}`}
                  />
                  <span className="order-page-layout-arrows">
                    <button type="button" onClick={() => moveReason(index, index - 1)} disabled={index === 0} aria-label={`Move ${reason.name} up`}>
                      ↑
                    </button>
                    <button type="button" onClick={() => moveReason(index, index + 1)} disabled={index === reasons.length - 1} aria-label={`Move ${reason.name} down`}>
                      ↓
                    </button>
                  </span>
                  <button type="button" className="admin-link-button" onClick={() => deleteReason(reason)}>
                    Delete
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="sellable-category-add">
            <input
              value={newReason}
              maxLength={40}
              placeholder="New reason, like Back Friday"
              onChange={(event) => setNewReason(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && addReason(event)}
              aria-label="New reason"
            />
            <button type="button" className="admin-button" disabled={!newReason.trim()} onClick={addReason}>
              Add reason
            </button>
          </div>
        </div>
      ) : null}
    </fieldset>
  );
}

export default SellingSettings;
