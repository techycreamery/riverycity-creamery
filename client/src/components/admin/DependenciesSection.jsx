import React, { useEffect, useState } from 'react';
import { shortDate } from './adminApi';

// Settings → Site Setup → Dependencies: the outside libraries each app is built
// on, whether newer versions exist, and known security problems. A scheduled
// Claude task checks every week, applies safe updates and tests them; major
// upgrades and anything it can't fix safely are listed here for a person.

const UPDATE = { major: ['Major upgrade', 'is-warning'], minor: ['New features', 'is-info'], patch: ['Fixes', 'is-info'], current: ['Up to date', 'is-ready'] };
const SEVERITY = { critical: 'is-critical', high: 'is-warning', moderate: 'is-info', low: 'is-off', info: 'is-off' };

function AppDeps({ app, live }) {
  const [showAll, setShowAll] = useState(false);
  const behind = (app.packages || []).filter((entry) => entry.update !== 'current');
  const shown = showAll ? app.packages || [] : behind;
  const vuln = app.vulnerabilities || {};
  const serious = (vuln.critical || 0) + (vuln.high || 0);
  const liveVersion = (name) => live?.packages?.find((entry) => entry.name === name)?.version;
  return (
    <article className="admin-card setup-item deps-app">
      <div className="deps-app-head">
        <h4>{app.name}</h4>
        <span className={`setup-badge ${serious ? 'is-critical' : vuln.total ? 'is-warning' : behind.length ? 'is-info' : 'is-ready'}`}>
          {serious ? `${serious} serious security notice${serious === 1 ? '' : 's'}` : vuln.total ? `${vuln.total} security notice${vuln.total === 1 ? '' : 's'}` : behind.length ? `${behind.length} to update` : 'All good'}
        </span>
      </div>
      {app.installed === false ? <p className="notif-sub">{app.note || 'Not checked yet.'}</p> : null}
      {app.applied?.length ? <p className="notif-sub">Updated at the last check: {app.applied.map((entry) => `${entry.name} ${entry.from} → ${entry.to}`).join(', ')}</p> : null}
      {app.advisories?.length ? (
        <details className="deps-advisories" open={serious > 0}>
          <summary>Security notices ({app.advisories.length})</summary>
          <ul>
            {app.advisories.map((entry) => (
              <li key={entry.name}>
                <span className={`setup-badge ${SEVERITY[entry.severity] || ''}`}>{entry.severity}</span> <strong>{entry.name}</strong>{entry.direct ? '' : ' (used by another library)'}: {entry.title}. <span className="notif-sub">Fix: {entry.fix}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {(app.packages || []).length ? (
        <>
          <table className="sales-table deps-table">
            <thead><tr><th>Library</th><th>Using</th><th>Newest</th><th /></tr></thead>
            <tbody>
              {shown.map((entry) => (
                <tr key={entry.name}>
                  <td>{entry.name}{entry.dev ? <span className="notif-sub"> (build tool)</span> : null}</td>
                  <td>{entry.current || '—'}{app.id === 'server' && liveVersion(entry.name) && liveVersion(entry.name) !== entry.current ? <span className="notif-sub"> (live server: {liveVersion(entry.name)})</span> : null}</td>
                  <td>{entry.latest || '—'}</td>
                  <td><span className={`setup-badge ${UPDATE[entry.update]?.[1] || ''}`}>{UPDATE[entry.update]?.[0] || entry.update}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!shown.length ? <p className="notif-sub">Everything is on the newest version.</p> : null}
          <button type="button" className="admin-button deps-toggle" onClick={() => setShowAll((value) => !value)}>
            {showAll ? 'Only what needs updating' : `Show all ${app.packages.length} libraries`}
          </button>
        </>
      ) : null}
    </article>
  );
}

function DependenciesSection({ request }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    request('/site-setup/dependencies').then(setData).catch((loadError) => setError(loadError.message));
  }, [request]);
  if (error) return <p className="order-message order-message-error">{error}</p>;
  if (!data) return null;
  const { report, live } = data;
  return (
    <section className="setup-group deps">
      <h3>Dependencies</h3>
      <p className="notif-sub">
        The outside libraries each app is built on (React, Express, Stripe, Expo…). Claude checks them every week: safe updates (fixes and
        new features within the same major version, and security fixes) are applied, tested and published; major upgrades and anything that
        needs care are listed here for review.
        {report ? ` Last checked ${shortDate(report.checkedAt)}${report.updated ? ' (with updates)' : ''}.` : ' Not checked yet.'}
        {' '}This server runs Node {live.node}.
      </p>
      {report?.apps?.map((app) => <AppDeps key={app.id} app={app} live={app.id === 'server' ? live : null} />)}
      {report?.history?.length > 1 ? (
        <details className="deps-history">
          <summary>Earlier checks</summary>
          <ul>
            {report.history.map((entry) => (
              <li key={entry.checkedAt}>{shortDate(entry.checkedAt)}: {entry.applied} updated, {entry.outdated} behind, {entry.vulnerabilities} security notices</li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

export default DependenciesSection;
