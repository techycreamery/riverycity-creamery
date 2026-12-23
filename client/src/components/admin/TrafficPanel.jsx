import React, { useCallback, useEffect, useState } from 'react';
import { currency } from './adminApi';
import { BarList, PRESETS, Tile, niceDay, niceStep, presetRange, roundedTop } from './SalesPanel';

// Reports → Traffic: visitors to the website, where they came from, what they
// looked at, and how many went on to order. Two views: counted by the site itself,
// or Google Analytics' own numbers (read with a service account connected here).
// The Google tag / Tag Manager ID that sends visits to Google is also set here.

const SOURCE_NAMES = { direct: 'Typed in or bookmarked', google: 'Google', bing: 'Bing', facebook: 'Facebook', instagram: 'Instagram', x: 'X (Twitter)', tiktok: 'TikTok', yelp: 'Yelp', pinterest: 'Pinterest', duckduckgo: 'DuckDuckGo', yahoo: 'Yahoo' };
const PAGE_NAMES = { '/': 'Home', '/order': 'Order page', '/checkout': 'Checkout', '/order-complete': 'Order placed', '/scoop-shops': 'Hours & location', '/about': 'About', '/account': 'Account', '/login': 'Sign in', '/rate': 'Rate an order' };

function VisitorsChart({ days }) {
  const [hover, setHover] = useState(null);
  const width = 720;
  const height = 200;
  const left = 44;
  const top = 10;
  const bottom = 26;
  const plotWidth = width - left - 8;
  const plotHeight = height - top - bottom;
  const max = Math.max(1, ...days.map((day) => day.visitors));
  const step = Math.max(1, niceStep(max));
  const ceiling = Math.ceil(max / step) * step;
  const y = (value) => top + plotHeight - (value / ceiling) * plotHeight;
  const slot = plotWidth / days.length;
  const barWidth = Math.max(2, Math.min(28, slot - 2));
  const ticks = [];
  for (let value = 0; value <= ceiling + 0.001; value += step) ticks.push(Math.round(value));
  const every = Math.ceil(days.length / 8);
  const shown = hover !== null ? days[hover] : null;
  return (
    <div className="sales-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Visitors each day" onMouseLeave={() => setHover(null)}>
        {ticks.map((value) => (
          <g key={value}>
            <line x1={left} x2={width - 8} y1={y(value)} y2={y(value)} className="sales-grid" />
            <text x={left - 8} y={y(value) + 4} textAnchor="end" className="sales-axis">{value}</text>
          </g>
        ))}
        {days.map((day, index) => {
          const x = left + slot * index + (slot - barWidth) / 2;
          const barHeight = Math.max(0, top + plotHeight - y(day.visitors));
          return (
            <g key={day.start}>
              {barHeight > 0 ? <path d={roundedTop(x, y(day.visitors), barWidth, barHeight, Math.min(4, barWidth / 2))} className={`sales-bar${hover === index ? ' is-hover' : ''}`} /> : null}
              {index % every === 0 ? <text x={left + slot * index + slot / 2} y={height - 8} textAnchor="middle" className="sales-axis">{niceDay(day.start)}</text> : null}
              <rect x={left + slot * index} y={top} width={slot} height={plotHeight} fill="transparent" onMouseEnter={() => setHover(index)} />
            </g>
          );
        })}
      </svg>
      {shown ? (
        <div className="sales-tooltip" style={{ left: `${((left + slot * hover + slot / 2) / width) * 100}%` }}>
          <strong>{niceDay(shown.start)}</strong>
          <span>{shown.visitors} visitor{shown.visitors === 1 ? '' : 's'} · {shown.views} page views</span>
          {shown.orders !== undefined ? <span>{shown.orders} order{shown.orders === 1 ? '' : 's'}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

function Funnel({ funnel }) {
  const steps = [['Visited', funnel.visitors], ['Added to cart', funnel.cart], ['Started checkout', funnel.checkout], ['Ordered', funnel.purchase]];
  const max = Math.max(1, funnel.visitors);
  return (
    <ol className="traffic-funnel">
      {steps.map(([label, count], index) => (
        <li key={label}>
          <span className="traffic-funnel-label">{label}</span>
          <span className="traffic-funnel-bar"><span style={{ width: `${(count / max) * 100}%` }} /></span>
          <span className="traffic-funnel-count">
            {count.toLocaleString()}
            {index ? <span className="admin-muted"> {steps[index - 1][1] ? Math.round((count / steps[index - 1][1]) * 100) : 0}% of the step before</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

function GoogleSettings({ request, canSet, open, onConnectedChange }) {
  const [settings, setSettings] = useState(null);
  const [gaId, setGaId] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    request('/traffic/settings').then((payload) => {
      setSettings(payload.settings);
      setGaId(payload.settings.gaId || '');
    }).catch(() => {});
  }, [request]);
  if (!settings) return null;
  const save = async (event) => {
    event.preventDefault();
    setError('');
    setNote('');
    try {
      const payload = await request('/traffic/settings', { method: 'PUT', body: { ...settings, gaId } });
      setSettings(payload.settings);
      setGaId(payload.settings.gaId);
      setNote(!payload.settings.gaId ? 'Saved. Google is off.' : /^GTM-/.test(payload.settings.gaId) ? 'Saved. The website now loads your Tag Manager container (within a minute or so). Add a Google Analytics tag inside the container to see visits there.' : 'Saved. The website now sends visits to Google Analytics too (within a minute or so).');
    } catch (saveError) {
      setError(saveError.message);
    }
  };
  return (
    <details className="admin-card traffic-google" open={open || !settings.gaId} id="traffic-google-settings">
      <summary><strong>Google Analytics / Tag Manager</strong> <span className="admin-muted">{settings.gaId ? `On (${settings.gaId})` : 'Not set up'}</span></summary>
      <form onSubmit={save} className="traffic-google-form">
        <p className="admin-muted">
          The numbers on this page are counted by the website itself. To also see them in Google Analytics (with its maps, ages and longer history),
          make a free Google Analytics property, add a Web data stream for steelbarrelcreamery.com, and paste its Measurement ID (G-…) here. Or paste a Google Tag Manager container ID (GTM-…), or Google's whole install code, and the ID is picked out of it.
          Visitors whose browser asks not to be tracked aren't sent to Google.
        </p>
        <div className="sales-filter-row">
          <input value={gaId} onChange={(event) => setGaId(event.target.value)} placeholder="G-XXXXXXXXXX or GTM-XXXXXXX" aria-label="Google Analytics or Tag Manager ID" disabled={!canSet} />
          {canSet ? <button type="submit" className="admin-button admin-button-primary">Save</button> : <span className="admin-muted">Only people who can change Site setup can set this.</span>}
        </div>
        {note ? <p className="admin-success">{note}</p> : null}
        {error ? <p className="account-error">{error}</p> : null}
      </form>
      <GoogleConnect request={request} canSet={canSet} onChange={onConnectedChange} />
    </details>
  );
}

// Lets the back office read Google Analytics' reports (read-only).
function GoogleConnect({ request, canSet, onChange }) {
  const [google, setGoogle] = useState(null);
  const [propertyId, setPropertyId] = useState('');
  const [key, setKey] = useState('');
  const [keyName, setKeyName] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    request('/traffic/google').then((payload) => setGoogle(payload.google)).catch(() => {});
  }, [request]);
  if (!google) return null;
  const pickFile = (event) => {
    const file = event.target.files?.[0];
    setError('');
    if (!file) return;
    if (file.size > 20000) {
      setError('That file is too big to be a key file. Choose the small .json file Google downloaded.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setKey(String(reader.result || ''));
      setKeyName(file.name);
    };
    reader.readAsText(file);
  };
  const connect = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNote('');
    try {
      const payload = await request('/traffic/google', { method: 'PUT', body: { propertyId, key } });
      setGoogle(payload.google);
      setKey('');
      setKeyName('');
      setNote('Connected. Choose "Google Analytics" at the top of this page to see Google\'s numbers.');
      onChange?.(true);
    } catch (connectError) {
      setError(connectError.message);
    } finally {
      setBusy(false);
    }
  };
  const disconnect = async () => {
    if (!window.confirm('Stop showing Google Analytics here? The saved key is deleted; Google keeps collecting visits as before.')) return;
    setBusy(true);
    setError('');
    try {
      const payload = await request('/traffic/google', { method: 'DELETE' });
      setGoogle(payload.google);
      setNote('Disconnected.');
      onChange?.(false);
    } catch (disconnectError) {
      setError(disconnectError.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="traffic-google-form traffic-google-connect">
      <h3>Show Google's numbers here</h3>
      {google.connected ? (
        <>
          <p>
            Connected to property <strong>{google.propertyId}</strong> as <code>{google.clientEmail}</code>
            {google.connectedBy ? <span className="admin-muted"> · by {google.connectedBy}</span> : null}
          </p>
          {canSet ? <div><button type="button" className="admin-button" onClick={disconnect} disabled={busy}>Disconnect</button></div> : null}
        </>
      ) : canSet ? (
        <form onSubmit={connect} className="traffic-google-form">
          <ol className="admin-muted traffic-google-steps">
            <li>In <a href="https://console.cloud.google.com/" target="_blank" rel="noreferrer">Google Cloud</a>, choose or create a project, then turn on the <strong>Google Analytics Data API</strong> (APIs &amp; Services → Library).</li>
            <li>IAM &amp; Admin → Service accounts → <strong>Create service account</strong> (any name, no roles needed). Open it → Keys → Add key → <strong>JSON</strong>. A small .json file downloads.</li>
            <li>In Google Analytics → Admin → <strong>Property access management</strong>, add the service account's email (ends in .iam.gserviceaccount.com) as a <strong>Viewer</strong>.</li>
            <li>Copy the <strong>Property ID</strong> (Admin → Property details; a number, not the G-… ID), then fill in below.</li>
          </ol>
          <div className="sales-filter-row">
            <input value={propertyId} onChange={(event) => setPropertyId(event.target.value)} placeholder="Property ID, e.g. 471234567" aria-label="Google Analytics property ID" inputMode="numeric" />
            <label className="admin-button">
              {keyName ? `Key: ${keyName}` : 'Choose key file (.json)'}
              <input type="file" accept=".json,application/json" onChange={pickFile} hidden />
            </label>
            <button type="submit" className="admin-button admin-button-primary" disabled={busy || !propertyId.trim() || !key}>{busy ? 'Checking with Google…' : 'Connect'}</button>
          </div>
          <p className="admin-muted">The key only lets the back office read reports. It's stored encrypted and is never shown again.</p>
        </form>
      ) : <p className="admin-muted">Not connected. Only people who can change Site setup can connect it.</p>}
      {note ? <p className="admin-success">{note}</p> : null}
      {error ? <p className="account-error">{error}</p> : null}
    </div>
  );
}

const MEDIUM_NAMES = { '(direct) / (none)': 'Typed in or bookmarked', 'google / organic': 'Google search', 'bing / organic': 'Bing search', 'google / cpc': 'Google ads' };
const DEVICE_NAMES = { mobile: 'Phones', desktop: 'Computers', tablet: 'Tablets' };
const duration = (seconds) => (seconds >= 60 ? `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s` : `${seconds}s`);

function GoogleReport({ request, range, onConnect }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    request(`/reports/traffic/google?${new URLSearchParams({ from: range[0], to: range[1] })}`)
      .then((payload) => { if (alive) setData(payload); })
      .catch((loadError) => { if (alive) setError(loadError.message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [request, range]);
  if (error) return <div className="admin-card"><p className="account-error">{error}</p></div>;
  if (!data) return loading ? <div className="admin-card"><p className="admin-muted">Asking Google…</p></div> : null;
  if (!data.connected) {
    return (
      <div className="admin-card">
        <h3>Google Analytics isn't connected yet</h3>
        <p className="admin-muted">Connect it under Google Analytics / Tag Manager above to see Google's numbers on this page.</p>
        <button type="button" className="admin-button" onClick={onConnect}>Show me how</button>
      </div>
    );
  }
  const { totals, previous } = data;
  return (
    <>
      <div className="sales-tiles">
        <Tile label="Users" value={totals.users.toLocaleString()} now={totals.users} before={previous.users} />
        <Tile label="New users" value={totals.newUsers.toLocaleString()} now={totals.newUsers} before={previous.newUsers} />
        <Tile label="Visits" value={totals.sessions.toLocaleString()} now={totals.sessions} before={previous.sessions} />
        <Tile label="Page views" value={totals.views.toLocaleString()} now={totals.views} before={previous.views} />
        <Tile label="Engaged visits" value={`${totals.engagedPercent}%`} now={totals.engagedPercent} before={previous.engagedPercent} />
        <Tile label="Average visit" value={duration(totals.averageSeconds)} note={data.activeNow !== null ? `${data.activeNow} on the site right now` : undefined} />
      </div>
      <div className="admin-card">
        <h3>Users each day</h3>
        {totals.users ? <VisitorsChart days={data.days} /> : <p className="admin-muted">Google has no visits in this period yet.</p>}
      </div>
      <div className="sales-grid-2">
        <div className="admin-card">
          <h3>Where visitors came from</h3>
          <BarList rows={data.sources.map((row) => ({ ...row, label: MEDIUM_NAMES[row.label] || row.label }))} value={(row) => row.value} extra={() => 'visits'} />
          <h3>Towns and cities</h3>
          <BarList rows={data.cities} value={(row) => row.value} extra={() => 'users'} />
        </div>
        <div className="admin-card">
          <h3>Most viewed pages</h3>
          <BarList rows={data.pages.map((row) => ({ ...row, label: row.label.replace(/ · Steel Barrel Creamery$/, '') }))} value={(row) => row.value} extra={() => 'views'} />
          <h3>Phones or computers</h3>
          <BarList rows={data.devices.map((row) => ({ ...row, label: DEVICE_NAMES[row.label] || row.label }))} value={(row) => row.value} extra={() => 'users'} />
        </div>
      </div>
      <p className="admin-muted">From Google Analytics, property {data.propertyId}. Updated every 10 minutes; Google can take a day to finish counting. Google only sees visitors who accepted its cookies and don't block it, so its numbers run lower than the site's own count.</p>
    </>
  );
}

function TrafficPanel({ request, can = () => true }) {
  const [view, setView] = useState(() => (window.localStorage.getItem('sb_traffic_view') === 'google' ? 'google' : 'site'));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [googleVersion, setGoogleVersion] = useState(0);
  const [preset, setPreset] = useState('30');
  const [range, setRange] = useState(() => presetRange('30'));
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await request(`/reports/traffic?${new URLSearchParams({ from: range[0], to: range[1] })}`));
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [request, range]);
  useEffect(() => {
    load();
  }, [load]);

  const choose = (id) => {
    setPreset(id);
    if (id !== 'custom') setRange(presetRange(id));
  };
  const totals = data?.totals;
  const before = data?.previous;
  const chooseView = (next) => {
    setView(next);
    window.localStorage.setItem('sb_traffic_view', next);
  };
  const openSettings = () => {
    setSettingsOpen(true);
    window.requestAnimationFrame(() => document.getElementById('traffic-google-settings')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  return (
    <div className="sales-report">
      <div className="admin-card sales-filters">
        <h2>Traffic</h2>
        <div className="admin-segmented" role="tablist" aria-label="Whose numbers">
          <button type="button" role="tab" aria-selected={view === 'site'} className={view === 'site' ? 'is-active' : ''} onClick={() => chooseView('site')}>Counted by the site</button>
          <button type="button" role="tab" aria-selected={view === 'google'} className={view === 'google' ? 'is-active' : ''} onClick={() => chooseView('google')}>Google Analytics</button>
        </div>
        <div className="sales-filter-row">
          <select value={preset} onChange={(event) => choose(event.target.value)} aria-label="Time period">
            {PRESETS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          {preset === 'custom' ? (
            <>
              <input type="date" value={range[0]} max={range[1]} onChange={(event) => setRange([event.target.value, range[1]])} aria-label="From" />
              <span>to</span>
              <input type="date" value={range[1]} min={range[0]} onChange={(event) => setRange([range[0], event.target.value])} aria-label="To" />
            </>
          ) : <span className="admin-muted">{niceDay(range[0])}{range[0] !== range[1] ? ` – ${niceDay(range[1])}` : ''}</span>}
          {loading ? <span className="admin-muted">Loading…</span> : null}
        </div>
        {view === 'site' ? <p className="admin-muted">Counted from when this was switched on. Staff pages and search-engine robots aren't counted. A visitor is one browser that allowed counting cookies; a visit ends after 30 minutes away.{totals?.anonViews ? ` ${totals.anonViews.toLocaleString()} page view${totals.anonViews === 1 ? '' : 's'} came from people who haven't allowed them: those are in page views and orders, but not in visitors or visits.` : ''}</p> : null}
        {error ? <p className="account-error">{error}</p> : null}
      </div>

      <GoogleSettings request={request} canSet={can('site.setup')} open={settingsOpen} onConnectedChange={() => setGoogleVersion((value) => value + 1)} />

      {view === 'google' ? <GoogleReport key={googleVersion} request={request} range={range} onConnect={openSettings} /> : null}

      {view === 'site' && data ? (
        <>
          <div className="sales-tiles">
            <Tile label="Visitors" value={totals.visitors.toLocaleString()} now={totals.visitors} before={before.visitors} />
            <Tile label="Visits" value={totals.sessions.toLocaleString()} now={totals.sessions} before={before.sessions} />
            <Tile label="Page views" value={totals.views.toLocaleString()} now={totals.views} before={before.views} />
            <Tile label="Visitors who ordered" value={`${totals.conversion}%`} now={totals.conversion} before={before.conversion} />
            <Tile label="Orders online" value={totals.orders.toLocaleString()} note={currency(totals.revenue)} />
            <Tile label="Left after one page" value={`${totals.bounce}%`} note={`${totals.pagesPerSession} pages per visit`} />
          </div>

          <div className="admin-card">
            <h3>Visitors each day</h3>
            {totals.visitors ? <VisitorsChart days={data.days} /> : <p className="admin-muted">No visits counted in this period yet.</p>}
          </div>

          <div className="sales-grid-2">
            <div className="admin-card">
              <h3>From visit to order</h3>
              <Funnel funnel={data.funnel} />
              <h3>Where visitors came from</h3>
              <BarList rows={data.sources.map((row) => ({ ...row, label: SOURCE_NAMES[row.label] || row.label }))} value={(row) => row.sessions}
                extra={(row) => `visits · ${row.orders} order${row.orders === 1 ? '' : 's'}${row.revenue ? ` (${currency(row.revenue)})` : ''}`} />
              {data.campaigns.length ? (
                <>
                  <h3>Campaign links</h3>
                  <BarList rows={data.campaigns} value={(row) => row.sessions} extra={() => 'visits'} />
                </>
              ) : null}
              <p className="admin-muted traffic-tip">Tip: add <code>?utm_source=instagram&amp;utm_campaign=summer</code> to links you share, and they'll show here by name.</p>
            </div>
            <div className="admin-card">
              <h3>Most viewed pages</h3>
              <BarList rows={data.pages.map((row) => ({ ...row, label: PAGE_NAMES[row.label] || row.label }))} value={(row) => row.views} extra={() => 'views'} />
              <h3>First page of a visit</h3>
              <BarList rows={data.landingPages.map((row) => ({ ...row, label: PAGE_NAMES[row.label] || row.label }))} value={(row) => row.sessions} extra={() => 'visits'} />
              <h3>Phones or computers</h3>
              <BarList rows={data.devices} value={(row) => row.visitors} extra={() => 'visitors'} />
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

export default TrafficPanel;
