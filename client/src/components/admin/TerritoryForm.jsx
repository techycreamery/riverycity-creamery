import React, { useState } from 'react';

// Settings → Stores & territories: add or change a territory (a group of stores),
// what it sits inside, and which stores are in it. A store is always in one, so
// stores are moved in here, and moved out from their own page.
function TerritoryForm({ territory, territories, stores, canEdit, request, onSaved, onClose }) {
  const [form, setForm] = useState({ name: territory.name || '', level: territory.level || 'Territory', parentId: territory.parentId || '', storeIds: territory.storeIds || [] });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const byId = (id) => territories.find((entry) => entry._id === id);
  // It can sit inside any group except itself and the ones inside it.
  const isInside = (id) => {
    for (let at = byId(id), guard = 0; at && guard < 20; at = byId(at.parentId), guard += 1) if (at._id === territory._id) return true;
    return false;
  };
  const parents = territories.filter((entry) => !territory._id || !isInside(entry._id));
  const parent = byId(territory.parentId);

  const run = async (action, text) => {
    setBusy(true);
    setError('');
    try {
      await action();
      onSaved(text);
    } catch (runError) {
      setError(runError.message);
      setBusy(false);
    }
  };
  const save = (event) => {
    event.preventDefault();
    run(() => request(`/territories${territory._id ? `/${territory._id}` : ''}`, { method: territory._id ? 'PATCH' : 'POST', body: form }), `Saved ${form.name}.`);
  };
  const remove = () => {
    const moves = parent ? ` Its stores and people move to ${parent.name}.` : '';
    if (window.confirm(`Delete ${territory.name}?${moves} Prices set for the whole territory are removed.`)) run(() => request(`/territories/${territory._id}`, { method: 'DELETE' }), `Deleted ${territory.name}.`);
  };
  const toggle = (id) => setForm((current) => ({ ...current, storeIds: current.storeIds.includes(id) ? current.storeIds.filter((entry) => entry !== id) : [...current.storeIds, id] }));

  return (
    <form className="admin-card admin-form-card" onSubmit={save}>
      <h2>{territory._id ? territory.name : 'New territory'}</h2>
      <p className="admin-muted">Reports add up its stores, and someone given a role here in Users works at all of them.</p>
      {error ? <p className="admin-error" role="alert">{error}</p> : null}
      <fieldset disabled={!canEdit} className="store-form">
        <label>
          Name
          <input value={form.name} maxLength={60} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Western Montana" required />
        </label>
        <div className="admin-field-row">
          <label>
            Kind of group
            <input value={form.level} maxLength={30} list="place-levels" onChange={(event) => setForm({ ...form, level: event.target.value })} placeholder="Territory" />
            <datalist id="place-levels">
              {['Territory', 'Region', 'District', 'Franchise'].map((level) => <option key={level} value={level} />)}
            </datalist>
          </label>
          <label>
            Inside
            <select value={form.parentId} onChange={(event) => setForm({ ...form, parentId: event.target.value })}>
              <option value="">All of Steel Barrel</option>
              {parents.map((entry) => <option key={entry._id} value={entry._id}>{entry.name} ({entry.level})</option>)}
            </select>
          </label>
        </div>
        <h3>Stores in it</h3>
        <div className="territory-stores">
          {stores.map((store) => {
            const here = Boolean(territory._id) && store.territoryId === territory._id;
            const other = here ? null : byId(store.territoryId);
            return (
              <label key={store._id} className="admin-inline-check">
                <input type="checkbox" checked={form.storeIds.includes(store._id)} disabled={here} onChange={() => toggle(store._id)} />
                <span>{store.name}{other ? <span className="admin-muted"> · {form.storeIds.includes(store._id) ? 'moves from' : 'in'} {other.name}</span> : null}</span>
              </label>
            );
          })}
        </div>
        <p className="admin-muted">Every store is in a territory. To move one out, open the store and choose another.</p>
      </fieldset>
      {territory.people?.length ? <p className="admin-muted">Works here: {territory.people.join(', ')}. Change that in Users.</p> : null}
      <div className="admin-actions">
        {canEdit ? <button type="submit" className="button button-primary" disabled={busy}>{territory._id ? 'Save territory' : 'Add territory'}</button> : null}
        <button type="button" className="admin-button" onClick={onClose}>{canEdit ? 'Cancel' : 'Close'}</button>
        {canEdit && territory._id ? <button type="button" className="admin-button" onClick={remove} disabled={busy}>Delete territory</button> : null}
      </div>
    </form>
  );
}

export default TerritoryForm;
