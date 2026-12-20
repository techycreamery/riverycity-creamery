import React, { useCallback, useEffect, useState } from 'react';
import { currency } from './adminApi';
import { BarList, PRESETS, Tile, niceDay, niceStep, presetRange, roundedTop } from './SalesPanel';

// Reports → Traffic: visitors to the website, where they came from, what they
// looked at, and how many went on to order. Counted by the site itself; Google
// Analytics can run alongside (its ID is set here).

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
          <span>{shown.orders} order{shown.orders === 1 ? '' : 's'}</span>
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

function GoogleSettings({ request, canSet }) {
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
    <details className="admin-card traffic-google" open={!settings.gaId}>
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
    </details>
  );
}

function TrafficPanel({ request, can = () => true }) {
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

  return (
    <div className="sales-report">
      <div className="admin-card sales-filters">
        <h2>Traffic</h2>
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
        <p className="admin-muted">Counted from when this was switched on. Staff pages and search-engine robots aren't counted. A visitor is one browser; a visit ends after 30 minutes away.</p>
        {error ? <p className="account-error">{error}</p> : null}
      </div>

      <GoogleSettings request={request} canSet={can('site.setup')} />

      {data ? (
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
