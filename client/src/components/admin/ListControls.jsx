import React, { useId, useState } from 'react';
import './ListControls.css';

function ListControls({ name, placeholder, sorts, filters, value, onChange, count, total, loading, summary }) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const sort = value.sort || sorts[0][0];
  const active = filters.filter(({ key, initial = '' }) => (value[key] ?? initial) !== initial).length;
  const changed = active > 0 || value.search || sort !== sorts[0][0];
  const resultCount = `${count} of ${total} ${total === 1 ? name.slice(0, -1) : name}`;
  const change = (key) => (event) => onChange({ ...value, [key]: event.target.value });
  const invalidDates = value.from && value.through && value.from > value.through;

  return (
    <div className="admin-list-tools">
      <input className="admin-search" type="search" aria-label={`Search ${name}`} placeholder={placeholder}
        value={value.search || ''} onChange={change('search')} />
      <div className="admin-list-bar">
        <label className="admin-list-sort">
          <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 16V4m-3 3 3-3 3 3m7-3v12m-3-3 3 3 3-3" />
          </svg>
          <select aria-label={`Sort ${name} by`} title={`Sort ${name} by`} value={sort} onChange={change('sort')}>
            {sorts.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <button className="admin-list-toggle" type="button" aria-expanded={expanded}
          aria-controls={panelId} onClick={() => setExpanded(!expanded)}>
          <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            <path d="M2 6h3m4 0h9M2 14h9m4 0h3" /><circle cx="7" cy="6" r="2" /><circle cx="13" cy="14" r="2" />
          </svg>
          Filters{active > 0 && <span>{active}</span>}
        </button>
      </div>
      <div id={panelId} hidden={!expanded} className="admin-list-filters" role="group" aria-label={`Filter ${name}`}>
        {filters.map(({ key, label, options, initial = '' }) => (
          <label key={key}>
            {label}
            {options ? (
              <select value={value[key] ?? initial} onChange={change(key)}>
                {options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
              </select>
            ) : (
              <input type="date" value={value[key] || ''} onChange={change(key)} aria-invalid={!!invalidDates} />
            )}
          </label>
        ))}
        {invalidDates && <span className="admin-list-range-error" role="alert">The end date must be on or after the start date.</span>}
      </div>
      <div className="admin-list-summary">
        <span role="status">{loading ? `Loading ${name}…` : [resultCount, summary].filter(Boolean).join(' · ')}</span>
        {changed && <button type="button" className="admin-link-button" onClick={() => onChange({})}>Reset</button>}
      </div>
    </div>
  );
}

export default ListControls;
