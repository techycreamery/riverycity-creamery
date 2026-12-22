import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AllergenPicker } from './Allergens';
import { OnHandCell } from './InventoryViews';
import { useUnsavedChanges } from './UnsavedChanges';
import { amountForSave } from './amounts';
import { STARTER_SUPPLIES, SUPPLY_CATEGORIES } from './suppliesStarter';
import './SuppliesView.css';

// Stock > Supplies: what the shop uses up that isn't an ingredient or a product
// (containers, lids, labels, spoons, napkins, soda). They're saved as
// ingredients marked "supply", so counts per store, Low at tasks and supplier
// orders work the same way.
const BLANK = { name: '', category: '', brand: '', supplierId: '', supplier: '', cost: '', quantity: '1', unit: 'each', onHand: '', reorderAt: '', fillTo: '', notes: '', allergens: [], allergenNote: '' };
const text = (value) => (value == null ? '' : String(value));
const toForm = (item) => ({ ...Object.fromEntries(Object.keys(BLANK).map((key) => [key, text(item[key])])), allergens: item.allergens || [] });
const money = (value) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: value > 0 && value < 1 ? 4 : 2 }).format(value);
const isLow = (item) => item.onHand != null && (item.reorderAt != null ? item.onHand <= item.reorderAt : item.onHand <= 0);

function SuppliesView({ request, canEdit, canStock }) {
  const [data, setData] = useState(null);
  const [suppliers, setSuppliers] = useState([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const [show, setShow] = useState('all');
  const [editing, setEditing] = useState(''); // '' | 'new' | 'starter' | item id
  const [form, setForm] = useState(BLANK);
  const [baseline, setBaseline] = useState('');
  const [extra, setExtra] = useState(null); // media and conversion the form doesn't show
  const [picked, setPicked] = useState(() => new Set());
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [catalog, supplierList] = await Promise.all([request('/catalog'), request('/suppliers')]);
      setData(catalog);
      setSuppliers(supplierList.suppliers || []);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);
  useEffect(() => {
    load();
  }, [load]);

  const supplies = useMemo(() => (data?.items || []).filter((item) => item.supply), [data]);
  const takenNames = useMemo(() => new Set((data?.items || []).filter((item) => item.type !== 'sellable').map((item) => item.name.toLowerCase())), [data]);
  const categories = useMemo(() => [...new Set([...SUPPLY_CATEGORIES, ...supplies.map((item) => item.category).filter(Boolean)])], [supplies]);
  const lowCount = supplies.filter(isLow).length;
  const groups = useMemo(() => {
    const words = search.trim().toLowerCase();
    const visible = supplies.filter((item) => (show === 'all' || isLow(item)) && (!words || [item.name, item.category, item.brand, item.supplier].join(' ').toLowerCase().includes(words)));
    return [...categories, '']
      .map((category) => ({ category, items: visible.filter((item) => (item.category || '') === category).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })) }))
      .filter((group) => group.items.length);
  }, [supplies, categories, search, show]);

  const dirty = canEdit && editing && editing !== 'starter' && JSON.stringify(form) !== baseline;
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const open = (id, next, keep = null) => {
    setEditing(id);
    setForm(next);
    setBaseline(JSON.stringify(id === 'new' ? BLANK : next));
    setExtra(keep);
    setError('');
    setNote('');
  };
  const close = () => {
    setEditing('');
    setForm(BLANK);
    setBaseline(JSON.stringify(BLANK));
  };

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const body = { ...extra, ...form, quantity: amountForSave(form.quantity), type: 'ingredient', supply: true };
      await request(editing === 'new' ? '/catalog' : `/catalog/${editing}`, { method: editing === 'new' ? 'POST' : 'PATCH', body });
      setNote(`${form.name.trim()} saved.`);
      close();
      await load();
      return true;
    } catch (saveError) {
      setError(saveError.message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const { guard, dialog } = useUnsavedChanges({ isDirty: Boolean(dirty), onSave: save, name: form.name || 'this supply' });

  const remove = async () => {
    if (!window.confirm(`Delete ${form.name}? Its count and levels go too.`)) return;
    setBusy(true);
    setError('');
    try {
      await request(`/catalog/${editing}`, { method: 'DELETE' });
      setNote(`${form.name} deleted.`);
      close();
      await load();
    } catch (removeError) {
      setError(removeError.message);
    } finally {
      setBusy(false);
    }
  };

  const addStarter = async () => {
    setBusy(true);
    setError('');
    let added = 0;
    try {
      for (const [category, names] of STARTER_SUPPLIES) {
        for (const name of names) {
          if (!picked.has(name) || takenNames.has(name.toLowerCase())) continue;
          await request('/catalog', { method: 'POST', body: { ...BLANK, name, category, type: 'ingredient', supply: true } });
          added += 1;
        }
      }
      setNote(`${added} ${added === 1 ? 'supply' : 'supplies'} added. Next, type how many you have and set when each one is low.`);
      close();
    } catch (addError) {
      setError(`${added} added, then: ${addError.message}`);
    } finally {
      setPicked(new Set());
      await load();
      setBusy(false);
    }
  };

  const saveCount = async (item, value) => {
    const result = await request(`/catalog/${item._id}/stock`, { method: 'PATCH', body: { onHand: value } });
    setData((current) => ({ ...current, items: current.items.map((entry) => (entry._id === item._id ? { ...entry, ...result.item } : entry)) }));
    return result;
  };

  if (!data) return error ? <p className="account-error">{error}</p> : <p className="admin-muted">Loading supplies…</p>;

  const unitCost = Number(form.cost) >= 0 && form.cost !== '' && amountForSave(form.quantity) > 0 ? Number(form.cost) / amountForSave(form.quantity) : null;
  const freeStarter = STARTER_SUPPLIES.map(([category, names]) => [category, names.filter((name) => !takenNames.has(name.toLowerCase()))]).filter(([, names]) => names.length);
  const input = (key, label, props = {}) => (
    <label>
      {label}
      <input value={form[key]} onChange={(event) => set(key, event.target.value)} {...props} />
    </label>
  );

  return (
    <div className="supplies">
      {dialog}
      <div className="admin-panel-head">
        <div>
          <h2>Supplies</h2>
          <p className="admin-muted">Containers, lids, labels, spoons, napkins and anything else the shop uses up. Type a new count and press Enter. Set &ldquo;Low at&rdquo; to get a task, and a line on the supplier&rsquo;s draft order, when it runs low.</p>
        </div>
        {canEdit ? (
          <div className="admin-actions admin-actions-tight">
            {freeStarter.length ? (
              <button type="button" className="admin-button" onClick={() => guard(() => { setPicked(new Set()); open('starter', BLANK); })}>
                Add from the usual list
              </button>
            ) : null}
            <button type="button" className="admin-button admin-button-primary" onClick={() => guard(() => open('new', BLANK))}>
              + Supply
            </button>
          </div>
        ) : null}
      </div>
      {note ? <p className="admin-success">{note}</p> : null}
      {error ? <p className="account-error">{error}</p> : null}

      {editing === 'starter' ? (
        <section className="supplies-editor">
          <h3>What an ice cream shop usually keeps</h3>
          <p className="admin-muted">Tick what you use. You can rename, change or delete any of them afterwards.</p>
          <div className="supplies-starter">
            {freeStarter.map(([category, names]) => {
              const all = names.every((name) => picked.has(name));
              const change = (list, on) => setPicked((current) => {
                const next = new Set(current);
                list.forEach((name) => (on ? next.add(name) : next.delete(name)));
                return next;
              });
              return (
                <fieldset key={category}>
                  <legend>{category}</legend>
                  {names.map((name) => (
                    <label key={name}>
                      <input type="checkbox" checked={picked.has(name)} onChange={(event) => change([name], event.target.checked)} />
                      {name}
                    </label>
                  ))}
                  <button type="button" className="admin-link-button inventory-add-supplier" onClick={() => change(names, !all)} aria-label={`${all ? 'Clear' : 'Tick'} all ${category}`}>
                    {all ? 'Clear all' : 'Tick all'}
                  </button>
                </fieldset>
              );
            })}
          </div>
          <div className="admin-actions">
            <button type="button" className="admin-button admin-button-primary" onClick={addStarter} disabled={busy || !picked.size}>
              {busy ? 'Adding…' : picked.size ? `Add ${picked.size}` : 'Add'}
            </button>
            <button type="button" className="admin-button" onClick={close} disabled={busy}>Cancel</button>
          </div>
        </section>
      ) : editing ? (
        <form className="supplies-editor" onSubmit={(event) => { event.preventDefault(); save(); }}>
          <h3>{editing === 'new' ? 'New supply' : form.name}</h3>
          <div className="supplies-fields">
            {input('name', 'Name and size', { required: true, maxLength: 120, placeholder: 'Pint container' })}
            {input('category', 'Category', { maxLength: 60, list: 'supply-categories', placeholder: 'Containers' })}
            <datalist id="supply-categories">{categories.map((category) => <option key={category} value={category} />)}</datalist>
            {input('brand', 'Brand or item number', { maxLength: 120 })}
            <label>
              Supplier
              <select value={form.supplierId} onChange={(event) => set('supplierId', event.target.value)}>
                <option value="">{form.supplier && !form.supplierId ? `${form.supplier} (not in list)` : 'None'}</option>
                {suppliers.map((supplier) => <option key={supplier._id} value={supplier._id}>{supplier.name}</option>)}
              </select>
            </label>
          </div>
          <div className="supplies-fields">
            {input('cost', 'Cost of a case or pack', { type: 'number', min: 0, step: 'any', placeholder: 'Not known yet' })}
            {input('quantity', 'How many in it', { required: true, inputMode: 'decimal' })}
            <label>
              Counted by
              <select value={form.unit} onChange={(event) => set('unit', event.target.value)}>
                {(data.units || []).map((unit) => <option key={unit.id} value={unit.id}>{unit.label}</option>)}
              </select>
            </label>
          </div>
          <p className="admin-muted">{unitCost == null ? 'Add the cost to see what one costs.' : `${money(unitCost)} per ${form.unit === 'each' ? 'piece' : form.unit}.`}</p>
          <div className="supplies-fields">
            {input('onHand', 'On hand', { type: 'number', min: 0, step: 'any', placeholder: 'Not counted' })}
            {input('reorderAt', 'Low at', { type: 'number', min: 0, step: 'any', placeholder: 'No alert' })}
            {input('fillTo', 'Fill to', { type: 'number', min: 0, step: 'any', placeholder: 'Twice Low at' })}
          </div>
          <label>
            Notes
            <textarea rows={2} value={form.notes} maxLength={2000} onChange={(event) => set('notes', event.target.value)} />
          </label>
          <details open={form.allergens.length > 0 || undefined}>
            <summary>Allergens (for cones, drinks and other food)</summary>
            <AllergenPicker value={form.allergens} note={form.allergenNote} onChange={(next) => set('allergens', next)} onNoteChange={(next) => set('allergenNote', next)} canEdit />
          </details>
          <div className="admin-actions">
            <button type="submit" className="admin-button admin-button-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" className="admin-button" onClick={() => guard(close)} disabled={busy}>Cancel</button>
            {editing !== 'new' ? (
              <>
                <button type="button" className="admin-button" onClick={() => guard(() => { const item = supplies.find((entry) => entry._id === editing); open('new', { ...toForm(item), name: `${item.name} copy`, onHand: '' }); })} disabled={busy}>
                  Copy for another size
                </button>
                <button type="button" className="admin-button admin-button-danger" onClick={remove} disabled={busy}>Delete</button>
              </>
            ) : null}
          </div>
        </form>
      ) : null}

      {supplies.length ? (
        <>
          <div className="inventory-toolbar">
            <div className="admin-segmented" role="group" aria-label="Show">
              {[['all', `All (${supplies.length})`], ['low', `Low (${lowCount})`]].map(([id, label]) => (
                <button key={id} type="button" className={show === id ? 'is-active' : ''} aria-pressed={show === id} onClick={() => setShow(id)}>{label}</button>
              ))}
            </div>
            <input className="admin-search" type="search" placeholder="Search supplies" aria-label="Search supplies" value={search} onChange={(event) => setSearch(event.target.value)} />
          </div>
          <div className="inventory-table-wrap">
            <table className="inventory-table supplies-table">
              <thead>
                <tr><th>Name</th><th>On hand</th><th>Low at</th><th>Fill to</th><th>Cost per</th><th>Supplier</th></tr>
              </thead>
              {groups.map((group) => (
                <tbody key={group.category || 'none'}>
                  <tr className="supplies-category"><th colSpan={6} scope="rowgroup">{group.category || 'No category'}</th></tr>
                  {group.items.map((item) => (
                    <tr key={item._id} className={item.onHand === 0 ? 'is-out' : ''}>
                      <td>
                        {canEdit ? (
                          <button type="button" className="admin-link-button inventory-name" onClick={() => guard(() => open(item._id, toForm(item), { media: item.media || [], conversion: item.conversion || null }))}>{item.name}</button>
                        ) : <strong>{item.name}</strong>}
                        {item.onHand === 0 ? <span className="inventory-out">Out</span> : isLow(item) ? <span className="supplies-low">Low</span> : null}
                      </td>
                      <td>{canStock ? <OnHandCell item={item} onSave={saveCount} /> : item.onHand ?? '—'}</td>
                      <td>{item.reorderAt ?? '—'}</td>
                      <td>{item.fillTo ?? '—'}</td>
                      <td>{item.unitCost == null ? '—' : `${money(item.unitCost)} / ${item.unit}`}</td>
                      <td>{item.supplier || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
            {!groups.length ? <p className="admin-muted">Nothing matches.</p> : null}
          </div>
        </>
      ) : editing ? null : (
        <p className="admin-muted">No supplies yet.{canEdit ? ' “Add from the usual list” has the common ones, by size, ready to tick.' : ''}</p>
      )}
    </div>
  );
}

export default SuppliesView;
