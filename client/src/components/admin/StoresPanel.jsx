import React, { useEffect, useState } from 'react';

const DAYS = [
  ['mon', 'Monday'],
  ['tue', 'Tuesday'],
  ['wed', 'Wednesday'],
  ['thu', 'Thursday'],
  ['fri', 'Friday'],
  ['sat', 'Saturday'],
  ['sun', 'Sunday']
];

const defaultHours = () => Object.fromEntries(DAYS.map(([day]) => [day, { closed: false, open: '12:00', close: '22:00' }]));

const blank = () => ({
  name: '',
  address: { street: '', city: 'Missoula', state: 'MT', zip: '' },
  phone: '',
  email: '',
  owner: { name: '', email: '', phone: '' },
  hours: defaultHours(),
  closedDates: [],
  pickup: true,
  active: true,
  notes: '',
  deliveryZips: '',
  deliveryFee: ''
});

function timeText(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h < 12 ? 'AM' : 'PM';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return m ? `${hour}:${String(m).padStart(2, '0')} ${suffix}` : `${hour} ${suffix}`;
}

// "Mon–Wed 12 PM–10 PM · Thu 2 PM–8 PM · Sun closed": days with the same hours grouped.
function hoursLine(hours = {}) {
  const text = (day) => (hours[day]?.closed ? 'closed' : `${timeText(hours[day]?.open || '12:00')}–${timeText(hours[day]?.close || '22:00')}`);
  const groups = [];
  for (const [day, name] of DAYS) {
    const last = groups[groups.length - 1];
    if (last && last.text === text(day)) last.names.push(name.slice(0, 3));
    else groups.push({ text: text(day), names: [name.slice(0, 3)] });
  }
  if (groups.length === 1) return `Daily ${groups[0].text}`;
  return groups.map((group) => `${group.names.length > 1 ? `${group.names[0]}–${group.names.at(-1)}` : group.names[0]} ${group.text}`).join(' · ');
}

// Stores: each shop's address, owner, weekly hours and closed days. Pickup times on the
// website come from these hours, and orders are checked against them.
function StoresPanel({ request, canEdit }) {
  const [stores, setStores] = useState([]);
  const [form, setForm] = useState(null);
  const [editingId, setEditingId] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  // Stock levels (Low at / Fill to) a store copies from another store.
  const [levelsFrom, setLevelsFrom] = useState('');
  const [replaceLevels, setReplaceLevels] = useState(false);

  const load = async () => {
    try {
      setStores((await request('/stores')).stores || []);
    } catch (loadError) {
      setError(loadError.message);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const levelsNote = (levels, fromId) => {
    if (!levels) return '';
    const from = stores.find((entry) => entry._id === fromId)?.name || 'the other store';
    if (!levels.copied && !levels.kept) return ` ${from} has no Low at levels to copy.`;
    return ` Copied ${levels.copied} stock level${levels.copied === 1 ? '' : 's'} from ${from}${levels.kept ? `; kept ${levels.kept} already set here` : ''}.`;
  };
  const startNew = () => {
    setEditingId('');
    setForm(blank());
    setLevelsFrom(stores[0]?._id || '');
    setError('');
    setNote('');
  };
  const copyLevels = async () => {
    if (!levelsFrom) return;
    const from = stores.find((entry) => entry._id === levelsFrom)?.name || 'that store';
    if (replaceLevels && !window.confirm(`Replace ${form.name}'s Low at and Fill to levels with ${from}'s? Counts aren't changed.`)) return;
    setBusy(true);
    setError('');
    setNote('');
    try {
      const { levels } = await request(`/stores/${editingId}/copy-levels`, { method: 'POST', body: { fromStoreId: levelsFrom, replace: replaceLevels } });
      setNote(levelsNote(levels, levelsFrom).trim());
    } catch (copyError) {
      setError(copyError.message);
    } finally {
      setBusy(false);
    }
  };

  const edit = (store) => {
    setLevelsFrom(stores.find((entry) => entry._id !== store._id)?._id || '');
    setReplaceLevels(false);
    setEditingId(store._id);
    setForm({ ...blank(), ...store, address: { ...blank().address, ...store.address }, owner: { ...blank().owner, ...store.owner }, hours: { ...defaultHours(), ...store.hours }, closedDates: store.closedDates || [], deliveryZips: (store.deliveryZips || []).join(', '), deliveryFee: store.deliveryFee ?? '' });
    setError('');
    setNote('');
  };

  const setField = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const setNested = (key, field, value) => setForm((current) => ({ ...current, [key]: { ...current[key], [field]: value } }));
  const setDay = (day, field, value) => setForm((current) => ({ ...current, hours: { ...current.hours, [day]: { ...current.hours[day], [field]: value } } }));
  const copyMonday = () => setForm((current) => ({ ...current, hours: Object.fromEntries(DAYS.map(([day]) => [day, { ...current.hours.mon }])) }));

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      let copied = '';
      if (editingId) await request(`/stores/${editingId}`, { method: 'PATCH', body: form });
      else {
        const payload = await request('/stores', { method: 'POST', body: { ...form, copyLevelsFrom: levelsFrom } });
        copied = levelsNote(payload.levels, levelsFrom);
      }
      setNote(`Saved ${form.name}.${copied}`);
      setForm(null);
      setEditingId('');
      await load();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete ${form.name}? Past orders keep its name. This can't be undone.`)) return;
    setError('');
    try {
      await request(`/stores/${editingId}`, { method: 'DELETE' });
      setNote(`Deleted ${form.name}.`);
      setForm(null);
      setEditingId('');
      await load();
    } catch (removeError) {
      setError(removeError.message);
    }
  };

  return (
    <div className="admin-grid-two stores-layout">
      <section className="admin-card">
        <div className="admin-panel-head">
          <h2>Stores</h2>
          {canEdit ? (
            <button type="button" className="admin-button admin-button-primary" onClick={startNew}>
              + Add store
            </button>
          ) : null}
        </div>
        {note ? <p className="admin-note">{note}</p> : null}
        <div className="admin-list">
          {stores.map((store) => (
            <button key={store._id} type="button" className={`admin-row store-row${editingId === store._id ? ' is-selected' : ''}`} onClick={() => edit(store)}>
              <strong>{store.name}</strong>
              {!store.active ? <span className="admin-pill">Off</span> : null}
              {store.active && !store.pickup ? <span className="admin-pill">No pickup</span> : null}
              <span className="admin-muted">
                {[store.address?.street, store.address?.city, store.address?.state].filter(Boolean).join(', ')}
                {store.owner?.name ? ` · Owner: ${store.owner.name}` : ''}
              </span>
              <span className="admin-muted store-hours-line">{hoursLine(store.hours)}</span>
            </button>
          ))}
        </div>
      </section>

      {form ? (
        <form className="admin-card admin-form-card" onSubmit={save}>
          <h2>{editingId ? form.name || 'Store' : 'New store'}</h2>
          {error ? <p className="admin-error">{error}</p> : null}
          <fieldset disabled={!canEdit} className="store-form">
            <label>
              Store name
              <input value={form.name} onChange={(event) => setField('name', event.target.value)} placeholder="Steel Barrel Creamery Missoula" required />
            </label>

            <h3>Address</h3>
            <label>
              Street
              <input value={form.address.street} onChange={(event) => setNested('address', 'street', event.target.value)} placeholder="123 Higgins Ave" />
            </label>
            <div className="admin-field-row">
              <label>
                City
                <input value={form.address.city} onChange={(event) => setNested('address', 'city', event.target.value)} required />
              </label>
              <label>
                State
                <input value={form.address.state} onChange={(event) => setNested('address', 'state', event.target.value)} />
              </label>
              <label>
                ZIP
                <input value={form.address.zip} onChange={(event) => setNested('address', 'zip', event.target.value)} inputMode="numeric" />
              </label>
            </div>
            <div className="admin-field-row">
              <label>
                Store phone
                <input value={form.phone} onChange={(event) => setField('phone', event.target.value)} />
              </label>
              <label>
                Store email
                <input type="email" value={form.email} onChange={(event) => setField('email', event.target.value)} />
              </label>
            </div>

            <h3>Owner</h3>
            <div className="admin-field-row">
              <label>
                Name
                <input value={form.owner.name} onChange={(event) => setNested('owner', 'name', event.target.value)} />
              </label>
              <label>
                Email
                <input type="email" value={form.owner.email} onChange={(event) => setNested('owner', 'email', event.target.value)} />
              </label>
              <label>
                Phone
                <input value={form.owner.phone} onChange={(event) => setNested('owner', 'phone', event.target.value)} />
              </label>
            </div>
            <p className="admin-muted">The owner's details stay in the back office; the website shows only the store's own phone and email.</p>

            <h3>Hours</h3>
            <p className="admin-muted">Pickup times are offered every 30 minutes from opening until 30 minutes before closing. Major holidays are closed automatically.</p>
            <div className="store-hours-grid">
              {DAYS.map(([day, name]) => (
                <div key={day} className="store-hours-row">
                  <span className="store-hours-day">{name}</span>
                  <label className="admin-inline-check">
                    <input type="checkbox" checked={form.hours[day].closed} onChange={(event) => setDay(day, 'closed', event.target.checked)} /> Closed
                  </label>
                  <input type="time" aria-label={`${name} opens`} value={form.hours[day].open} disabled={form.hours[day].closed} onChange={(event) => setDay(day, 'open', event.target.value)} />
                  <span className="admin-muted">to</span>
                  <input type="time" aria-label={`${name} closes`} value={form.hours[day].close} disabled={form.hours[day].closed} onChange={(event) => setDay(day, 'close', event.target.value)} />
                </div>
              ))}
            </div>
            <button type="button" className="admin-button" onClick={copyMonday}>
              Use Monday's hours every day
            </button>

            <h3>Closed days</h3>
            {form.closedDates.map((entry, index) => (
              <div key={index} className="admin-field-row store-closed-row">
                <input type="date" aria-label="Closed date" value={entry.date} onChange={(event) => setField('closedDates', form.closedDates.map((item, i) => (i === index ? { ...item, date: event.target.value } : item)))} />
                <input value={entry.note} placeholder="Reason, e.g. for inventory" onChange={(event) => setField('closedDates', form.closedDates.map((item, i) => (i === index ? { ...item, note: event.target.value } : item)))} />
                <button type="button" className="admin-button" onClick={() => setField('closedDates', form.closedDates.filter((_, i) => i !== index))}>
                  Remove
                </button>
              </div>
            ))}
            <button type="button" className="admin-button" onClick={() => setField('closedDates', [...form.closedDates, { date: '', note: '' }])}>
              + Add a closed day
            </button>

            <h3>Settings</h3>
            <label className="admin-inline-check">
              <input type="checkbox" checked={form.pickup} onChange={(event) => setField('pickup', event.target.checked)} /> Offers pickup orders
            </label>
            <label className="admin-inline-check">
              <input type="checkbox" checked={form.active} onChange={(event) => setField('active', event.target.checked)} /> Active (shown on the website)
            </label>
            <h3>Delivery</h3>
            <label>
              ZIP codes this store delivers to
              <input value={form.deliveryZips} onChange={(event) => setField('deliveryZips', event.target.value)} placeholder="59801, 59802" />
              <span className="admin-muted">A delivery order to one of these ZIPs goes to this store, at its prices. Leave blank for none (the first store keeps delivering to the usual Missoula ZIPs).</span>
            </label>
            <label>
              Delivery fee
              <input type="number" min="0" max="100" step="0.01" value={form.deliveryFee} onChange={(event) => setField('deliveryFee', event.target.value)} placeholder="7.00" />
            </label>
            {canEdit && stores.some((entry) => entry._id !== editingId) ? (
              <>
                <h3>Stock levels</h3>
                <label>
                  {editingId ? 'Copy Low at and Fill to levels from' : 'Start with the Low at and Fill to levels of'}
                  <select value={levelsFrom} onChange={(event) => setLevelsFrom(event.target.value)}>
                    {editingId ? null : <option value="">Don't copy (set them later)</option>}
                    {stores.filter((entry) => entry._id !== editingId).map((entry) => (
                      <option key={entry._id} value={entry._id}>{entry.name}</option>
                    ))}
                  </select>
                  <span className="admin-muted">Only the levels that say when to make or order more are copied, never the counts. Change them per store on the Stock screen.</span>
                </label>
                {editingId ? (
                  <div className="store-levels-copy">
                    <label className="admin-inline-check">
                      <input type="checkbox" checked={replaceLevels} onChange={(event) => setReplaceLevels(event.target.checked)} />
                      Replace levels already set here
                    </label>
                    <button type="button" className="admin-button" onClick={copyLevels} disabled={busy || !levelsFrom}>
                      Copy levels
                    </button>
                  </div>
                ) : null}
              </>
            ) : null}
            <label>
              Staff notes
              <textarea rows={3} value={form.notes} onChange={(event) => setField('notes', event.target.value)} placeholder="Parking, alarm code location, anything staff should know" />
            </label>
          </fieldset>
          {canEdit ? (
            <div className="admin-actions">
              <button type="submit" className="button button-primary" disabled={busy}>
                {editingId ? 'Save store' : 'Add store'}
              </button>
              <button type="button" className="admin-button" onClick={() => { setForm(null); setEditingId(''); setError(''); }}>
                Cancel
              </button>
              {editingId ? (
                <button type="button" className="admin-button" onClick={remove}>
                  Delete store
                </button>
              ) : null}
            </div>
          ) : (
            <p className="admin-muted">Only owners and managers can change stores.</p>
          )}
        </form>
      ) : (
        <section className="admin-card">
          <p className="admin-muted">Pick a store to see or change its address, owner and hours.</p>
        </section>
      )}
    </div>
  );
}

export default StoresPanel;
