import React, { useCallback, useEffect, useRef, useState } from 'react';
import PaneDivider from './PaneDivider';
import { currency, shortDate } from './adminApi';
import { uploadFile } from './MediaManager';

// Reports → A/B tests: show visitors different versions of one thing on the
// website and see which leads to more orders. Each visitor keeps seeing the same
// version. Ending a test can keep the winning version for everyone.

const STATUS = { draft: ['Not started', 'admin-pill'], running: ['Running', 'admin-pill admin-pill-completed'], paused: ['Paused', 'admin-pill admin-pill-ready'], ended: ['Ended', 'admin-pill admin-pill-cancelled'] };

const blankValue = (slot) => (slot?.type === 'offer' ? { text: '', code: '' } : { value: slot?.type === 'choice' ? 'popular' : '' });
function blankTest(slots, slotKey = 'home.headline') {
  const slot = slots[slotKey];
  return {
    name: '', slot: slotKey, goal: 'purchase', note: '',
    variants: [{ id: 'a', name: 'Original', weight: 50, value: null }, { id: 'b', name: 'Version B', weight: 50, value: blankValue(slot) }]
  };
}
const toForm = (test) => ({
  ...test,
  variants: test.variants.map((variant, index) => ({
    ...variant,
    value: index === 0 ? null : (variant.value && typeof variant.value === 'object' ? variant.value : { value: variant.value ?? '' })
  }))
});

function VariantValue({ slot, value, onChange, authHeaders, filters }) {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState('');
  if (slot.type === 'offer') {
    return (
      <div className="experiments-offer">
        <label>
          Banner words
          <input value={value.text} onChange={(event) => onChange({ ...value, text: event.target.value })} placeholder="Free delivery on orders over $40 this week!" />
        </label>
        <label>
          Discount code (optional; make it under Discounts)
          <input value={value.code} onChange={(event) => onChange({ ...value, code: event.target.value.toUpperCase() })} placeholder="SUMMER10" />
        </label>
      </div>
    );
  }
  if (slot.type === 'choice') {
    return (
      <select value={value.value} onChange={(event) => onChange({ value: event.target.value })}>
        {Object.entries(slot.choices).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    );
  }
  if (slot.type === 'filter') {
    return (
      <select value={value.value} onChange={(event) => onChange({ value: event.target.value })}>
        {['All', ...filters].map((name) => <option key={name} value={name}>{name}</option>)}
      </select>
    );
  }
  if (slot.type === 'image') {
    const pick = async (event) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      setBusy('Uploading…');
      try {
        const media = await uploadFile(file, authHeaders);
        onChange({ value: media.url });
        setBusy('');
      } catch (uploadError) {
        setBusy(uploadError.message);
      }
    };
    return (
      <div className="experiments-image">
        {value.value ? <img src={value.value} alt="" /> : null}
        <div className="messages-html-tools">
          <button type="button" className="admin-button" onClick={() => fileRef.current?.click()}>{value.value ? 'Change picture…' : 'Choose a picture…'}</button>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={pick} />
          {busy ? <span className="admin-muted">{busy}</span> : null}
        </div>
      </div>
    );
  }
  return slot.label === 'Headline' || slot.label === 'Main button' || slot.label.startsWith('Small')
    ? <input value={value.value} onChange={(event) => onChange({ value: event.target.value })} />
    : <textarea rows={3} value={value.value} onChange={(event) => onChange({ value: event.target.value })} />;
}

function Results({ results }) {
  if (!results) return null;
  const best = Math.max(...results.variants.map((variant) => variant.rate));
  return (
    <div className="experiments-results">
      <h3>Results</h3>
      <p className="experiments-verdict">{results.verdict}</p>
      <table className="sales-table">
        <thead>
          <tr><th>Version</th><th>Visitors</th><th>Reached the goal</th><th>Rate</th><th>Sales per visitor</th><th>Chance it beats the original</th></tr>
        </thead>
        <tbody>
          {results.variants.map((variant) => (
            <tr key={variant.id} className={variant.rate === best && best > 0 ? 'is-best' : ''}>
              <td>{variant.name}</td>
              <td>{variant.visitors}</td>
              <td>{variant.converted}</td>
              <td>{variant.rate}%</td>
              <td>{currency(variant.perVisitor || 0)}</td>
              <td>{variant.chance === null || variant.chance === undefined ? '—' : `${variant.chance}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="admin-muted">
        {results.days ? `Running ${results.days} day${results.days === 1 ? '' : 's'}. ` : ''}
        Wait for a few hundred visitors per version, and at least a week (weekends differ), before choosing. 95% or more is a clear winner.
      </p>
    </div>
  );
}

function ExperimentsPanel({ request, authHeaders, can = () => true }) {
  const [tests, setTests] = useState([]);
  const [slots, setSlots] = useState(null);
  const [goals, setGoals] = useState({});
  const [filters, setFilters] = useState([]);
  const [form, setForm] = useState(null);
  const [selectedId, setSelectedId] = useState('');
  const [results, setResults] = useState(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const canEdit = can('experiments.manage');

  const load = useCallback(async () => {
    try {
      const payload = await request('/experiments');
      setTests(payload.experiments || []);
      setSlots(payload.slots);
      setGoals(payload.goals);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);
  useEffect(() => {
    load();
    fetch('/api/menu/order-layout').then((response) => (response.ok ? response.json() : null)).then((payload) => {
      const list = payload?.layout?.filters || payload?.filters || [];
      setFilters(list.filter((filter) => filter.visible !== false).map((filter) => filter.name));
    }).catch(() => {});
  }, [load]);

  const open = async (test) => {
    setNote('');
    setError('');
    setResults(null);
    setSelectedId(test?._id || '');
    setForm(test ? toForm(test) : blankTest(slots));
    if (test?._id) {
      try {
        setResults(await request(`/experiments/${test._id}/results`));
      } catch {
        setResults(null);
      }
    }
  };
  const close = () => {
    setForm(null);
    setSelectedId('');
    setResults(null);
  };

  if (!slots) return error ? <p className="account-error">{error}</p> : <p className="admin-muted">Loading…</p>;
  const slot = form ? slots[form.slot] : null;
  const locked = form && ['running', 'paused', 'ended'].includes(form.status);
  const set = (name, value) => setForm((current) => ({ ...current, [name]: value }));
  const setVariant = (index, changes) => setForm((current) => ({ ...current, variants: current.variants.map((variant, at) => (at === index ? { ...variant, ...changes } : variant)) }));

  const body = () => ({
    ...form,
    variants: form.variants.map((variant, index) => ({
      id: variant.id, name: variant.name, weight: Number(variant.weight),
      value: index === 0 ? null : slot.type === 'offer' ? variant.value : { value: variant.value?.value ?? '' }
    }))
  });

  const save = async (event) => {
    event?.preventDefault();
    setError('');
    setNote('');
    try {
      const payload = selectedId
        ? await request(`/experiments/${selectedId}`, { method: 'PUT', body: body() })
        : await request('/experiments', { method: 'POST', body: body() });
      setSelectedId(payload.experiment._id);
      setForm(toForm(payload.experiment));
      setNote('Saved.');
      load();
      return payload.experiment;
    } catch (saveError) {
      setError(saveError.message);
      return null;
    }
  };
  const act = async (action, winner = '') => {
    setError('');
    setNote('');
    try {
      const saved = action === 'start' && form.status !== 'running' ? await save() : { _id: selectedId };
      if (!saved) return;
      const payload = await request(`/experiments/${saved._id}/${action}`, { method: 'POST', body: { winner } });
      setForm(toForm(payload.experiment));
      setNote(action === 'start' ? 'Running. Visitors are now split between the versions.' : action === 'pause' ? 'Paused. Everyone sees the original.' : winner && winner !== 'a' ? 'Ended. Everyone now sees the winning version.' : 'Ended. Everyone sees the original.');
      load();
      setResults(await request(`/experiments/${saved._id}/results`));
    } catch (actionError) {
      setError(actionError.message);
    }
  };
  const end = () => {
    const names = form.variants.map((variant) => `${variant.id.toUpperCase()}: ${variant.name}`).join('\n');
    const answer = window.prompt(`End this test. Which version should everyone see from now on? Type its letter (A keeps the original):\n${names}`, 'A');
    if (answer === null) return;
    const winner = String(answer).trim().toLowerCase();
    if (!form.variants.some((variant) => variant.id === winner)) {
      setError('Type one of the letters shown.');
      return;
    }
    act('end', winner);
  };
  const remove = async () => {
    if (!window.confirm(`Remove "${form.name}" and its results?`)) return;
    try {
      await request(`/experiments/${selectedId}`, { method: 'DELETE' });
      close();
      load();
    } catch (removeError) {
      setError(removeError.message);
    }
  };

  const slotGroups = Object.entries(slots).reduce((out, [key, value]) => {
    (out[value.area] = out[value.area] || []).push([key, value]);
    return out;
  }, {});

  return (
    <div className={`admin-split${form ? '' : ' is-single'}`}>
      <div className="admin-card admin-split-list">
        <div className="admin-panel-head">
          <h2>A/B tests</h2>
          {canEdit ? <button type="button" className="admin-button admin-button-primary" onClick={() => open(null)}>+ New test</button> : null}
        </div>
        <p className="admin-muted">Show visitors two (or more) versions of one thing on the website, and see which leads to more orders. Each visitor keeps seeing the same version.</p>
        {!tests.length ? <p className="admin-muted">No tests yet.</p> : null}
        <div className="admin-rows">
          {tests.map((test) => {
            const [label, pill] = STATUS[test.status] || STATUS.draft;
            return (
              <button key={test._id} type="button" className={`admin-row${test._id === selectedId ? ' is-selected' : ''}`} onClick={() => open(test)}>
                <span className="admin-row-main">
                  <strong>{test.name}</strong>
                  <span>{slots[test.slot]?.area}: {slots[test.slot]?.label}</span>
                  <span>{test.variants.length} versions · goal: {(goals[test.goal] || '').toLowerCase()}{test.startedAt ? ` · since ${shortDate(test.startedAt)}` : ''}</span>
                </span>
                <span className="admin-row-side"><span className={pill}>{label}</span></span>
              </button>
            );
          })}
        </div>
      </div>

      {form ? (
        <form className="admin-card admin-split-detail admin-form-card messages-editor" onSubmit={save}>
          <PaneDivider name="experiments" />
          <div className="admin-panel-head">
            <h2>{form.name || 'New test'}</h2>
            <button type="button" className="admin-button" onClick={close}>Close</button>
          </div>
          {form.status ? <p><span className={(STATUS[form.status] || STATUS.draft)[1]}>{(STATUS[form.status] || STATUS.draft)[0]}</span>{form.winner ? ` · Everyone now sees ${form.variants.find((variant) => variant.id === form.winner)?.name}` : ''}</p> : null}
          <label>
            Name
            <input value={form.name} onChange={(event) => set('name', event.target.value)} placeholder="Home headline: local vs. fun" disabled={!canEdit} />
          </label>
          <div className="admin-field-row">
            <label>
              What changes
              <select value={form.slot} disabled={locked || !canEdit} onChange={(event) => {
                const key = event.target.value;
                setForm((current) => ({ ...current, slot: key, variants: current.variants.map((variant, index) => (index ? { ...variant, value: blankValue(slots[key]) } : variant)) }));
              }}>
                {Object.entries(slotGroups).map(([area, entries]) => (
                  <optgroup key={area} label={area}>
                    {entries.map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            <label>
              Goal
              <select value={form.goal} onChange={(event) => set('goal', event.target.value)} disabled={!canEdit}>
                {Object.entries(goals).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
          </div>
          {slot.original ? <p className="admin-muted">Original: “{slot.original}”{form.slot.startsWith('home.') ? ' (during the holidays, the holiday wording is the original)' : ''}</p> : null}
          {slot.type === 'offer' ? <p className="admin-muted">The original shows no banner. Versions show a banner across the site (not on checkout), with an optional code customers can save for checkout.</p> : null}

          {form.variants.map((variant, index) => (
            <fieldset key={variant.id} className="messages-channel">
              <legend>{variant.id.toUpperCase()}</legend>
              <div className="admin-field-row">
                <label>
                  Name
                  <input value={variant.name} onChange={(event) => setVariant(index, { name: event.target.value })} disabled={!canEdit} />
                </label>
                <label>
                  Share of visitors
                  <input type="number" min="0" max="100" value={variant.weight} onChange={(event) => setVariant(index, { weight: event.target.value })} disabled={!canEdit} />
                </label>
              </div>
              {index === 0
                ? <p className="admin-muted">The website as it is now.</p>
                : <VariantValue slot={slot} value={variant.value || blankValue(slot)} onChange={(value) => setVariant(index, { value })} authHeaders={authHeaders} filters={filters} />}
              {index > 0 && !locked && canEdit && form.variants.length > 2 ? (
                <button type="button" className="admin-button" onClick={() => setForm((current) => ({ ...current, variants: current.variants.filter((_, at) => at !== index) }))}>Remove this version</button>
              ) : null}
            </fieldset>
          ))}
          {!locked && canEdit && form.variants.length < 4 ? (
            <button type="button" className="admin-button" onClick={() => setForm((current) => {
              const id = 'bcd'.split('').find((letter) => !current.variants.some((variant) => variant.id === letter));
              return { ...current, variants: [...current.variants, { id, name: `Version ${id.toUpperCase()}`, weight: 50, value: blankValue(slot) }] };
            })}>+ Add a version</button>
          ) : null}

          <Results results={results} />

          {canEdit ? (
            <div className="admin-actions">
              {form.status !== 'ended' ? <button type="submit" className="admin-button">Save</button> : null}
              {!form.status || form.status === 'draft' || form.status === 'paused' ? <button type="button" className="admin-button admin-button-primary" onClick={() => act('start')}>{form.status === 'paused' ? 'Resume' : 'Start test'}</button> : null}
              {form.status === 'running' ? <button type="button" className="admin-button" onClick={() => act('pause')}>Pause</button> : null}
              {form.status === 'running' || form.status === 'paused' ? <button type="button" className="admin-button admin-button-primary" onClick={end}>End and choose</button> : null}
              {selectedId && form.status !== 'running' ? <button type="button" className="admin-button admin-button-danger" onClick={remove}>Remove</button> : null}
            </div>
          ) : null}
          {note ? <p className="admin-success">{note}</p> : null}
          {error ? <p className="account-error">{error}</p> : null}
        </form>
      ) : null}
    </div>
  );
}

export default ExperimentsPanel;
