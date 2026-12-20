import React, { useCallback, useEffect, useState } from 'react';
import DependenciesSection from './DependenciesSection';

const STATUS = {
  ready: { label: 'Set up', className: 'is-ready' },
  warning: { label: 'Needs attention', className: 'is-warning' },
  todo: { label: 'To do', className: 'is-todo' },
  off: { label: 'Off', className: 'is-off' },
  info: { label: 'Check', className: 'is-info' }
};
const FILTERS = [
  ['all', 'Everything'],
  ['open', 'What needs doing'],
  ['ready', 'Set up']
];

// Settings > Site Setup: every service the site runs on and what's left to do.
function SiteSetupPanel({ request }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [checking, setChecking] = useState(false);
  const [dbResult, setDbResult] = useState(null);

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await request('/site-setup'));
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);

  useEffect(() => {
    load();
  }, [load]);

  const checkDatabase = async () => {
    setChecking(true);
    setDbResult(null);
    try {
      setDbResult(await request('/site-setup/check-database', { method: 'POST' }));
    } catch (checkError) {
      setDbResult({ ok: false, message: checkError.message });
    } finally {
      setChecking(false);
    }
  };

  if (!data) return <div className="admin-card">{error ? <p className="order-message order-message-error">{error}</p> : <p>Checking everything…</p>}</div>;

  const open = data.items.filter((entry) => entry.todo.length && entry.status !== 'ready');
  const shown = data.items.filter((entry) => (filter === 'all' ? true : filter === 'ready' ? entry.status === 'ready' : entry.todo.length && entry.status !== 'ready'));
  const groups = [...new Set(shown.map((entry) => entry.group))];

  return (
    <div className="setup-page">
      <section className="admin-card setup-summary">
        <div>
          <h2>Site setup</h2>
          <p className="notif-sub">
            Everything this site runs on, and what's left before launch. Only shows whether settings exist, never their values.
          </p>
        </div>
        <div className="setup-counts">
          <span className="setup-count is-ready"><strong>{data.counts.ready || 0}</strong> set up</span>
          <span className="setup-count is-todo"><strong>{open.length}</strong> need work</span>
          <button type="button" className="button" onClick={load}>Check again</button>
        </div>
      </section>

      <div className="setup-filters" role="tablist" aria-label="Show">
        {FILTERS.map(([value, label]) => (
          <button key={value} type="button" role="tab" aria-selected={filter === value} className={`notif-day${filter === value ? ' is-on' : ''}`} onClick={() => setFilter(value)}>
            {label}
          </button>
        ))}
      </div>

      {groups.map((group) => (
        <section key={group} className="setup-group">
          <h3>{group}</h3>
          {shown.filter((entry) => entry.group === group).map((entry) => (
            <article key={entry.id} className="admin-card setup-item">
              <header>
                <strong>{entry.name}</strong>
                <span className={`setup-badge ${STATUS[entry.status]?.className || ''}`}>{STATUS[entry.status]?.label || entry.status}</span>
              </header>
              <ul className="setup-details">
                {entry.details.map((line) => <li key={line}>{line}</li>)}
              </ul>
              {entry.todo.length ? (
                <div className="setup-todo">
                  <span>{entry.status === 'ready' ? 'Optional' : 'To do'}</span>
                  <ol>
                    {entry.todo.map((step) => <li key={step}>{step}</li>)}
                  </ol>
                </div>
              ) : null}
              <div className="notif-actions">
                {entry.check === 'mongodb' ? (
                  <button type="button" className="button" disabled={checking} onClick={checkDatabase}>{checking ? 'Checking…' : 'Check database'}</button>
                ) : null}
                {entry.links.map((link) => (
                  <a key={link.url} className="admin-link-button" href={link.url} target="_blank" rel="noreferrer">{link.label} ↗</a>
                ))}
              </div>
              {entry.check === 'mongodb' && dbResult ? (
                <p className={`order-message ${dbResult.ok ? 'order-message-success' : 'order-message-error'}`}>{dbResult.message}</p>
              ) : null}
            </article>
          ))}
        </section>
      ))}
      {!shown.length ? <p className="empty-state">Nothing here.</p> : null}
      <p className="notif-sub">Checked {new Date(data.checkedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.</p>
      <DependenciesSection request={request} />
    </div>
  );
}

export default SiteSetupPanel;
