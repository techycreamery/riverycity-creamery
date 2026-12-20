import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { currency, readAdminPlace, readAdminSession } from './adminApi';

// Reports → Sales: what sold, when, and how it compares with the period before.
// Every order that wasn't cancelled counts, on the day it was placed; sales are
// order totals less refunds.

const pad = (value) => String(value).padStart(2, '0');
const dayString = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const shift = (day, days) => {
  const date = new Date(`${day}T12:00:00`);
  date.setDate(date.getDate() + days);
  return dayString(date);
};
export function presetRange(id) {
  const today = dayString(new Date());
  const now = new Date();
  switch (id) {
    case 'today': return [today, today];
    case '7': return [shift(today, -6), today];
    case '30': return [shift(today, -29), today];
    case '90': return [shift(today, -89), today];
    case 'month': return [`${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`, today];
    case 'last-month': {
      const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const last = new Date(now.getFullYear(), now.getMonth(), 0);
      return [dayString(first), dayString(last)];
    }
    case 'year': return [`${now.getFullYear()}-01-01`, today];
    default: return [shift(today, -29), today];
  }
}
export const PRESETS = [['today', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['month', 'This month'], ['last-month', 'Last month'], ['year', 'This year'], ['custom', 'Custom']];

export const niceDay = (day, unit = 'day') => {
  const date = new Date(`${day}T12:00:00`);
  if (unit === 'month') return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(date.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
};
const hourLabel = (hour) => (hour === 0 ? '12a' : hour < 12 ? `${hour}a` : hour === 12 ? '12p' : `${hour - 12}p`);

function Change({ now, before, money = false }) {
  if (!before && !now) return <span className="sales-change">No change</span>;
  if (!before) return <span className="sales-change is-up">New</span>;
  const percent = Math.round(((now - before) / before) * 100);
  const word = percent === 0 ? 'Same as' : percent > 0 ? `▲ ${percent}% from` : `▼ ${Math.abs(percent)}% from`;
  return <span className={`sales-change${percent > 0 ? ' is-up' : percent < 0 ? ' is-down' : ''}`}>{word} {money ? currency(before) : before.toLocaleString()}</span>;
}

export function Tile({ label, value, now, before, money, note }) {
  return (
    <div className="sales-tile">
      <span className="sales-tile-label">{label}</span>
      <strong className="sales-tile-value">{value}</strong>
      {before !== undefined ? <Change now={now} before={before} money={money} /> : null}
      {note ? <span className="sales-change">{note}</span> : null}
    </div>
  );
}

// Sales over time: bars for this period, a dashed line for the period before.
function SalesChart({ series, previous }) {
  const [hover, setHover] = useState(null);
  const points = series.points;
  const width = 720;
  const height = 220;
  const left = 56;
  const bottom = 26;
  const top = 10;
  const plotWidth = width - left - 8;
  const plotHeight = height - top - bottom;
  const before = previous.points.slice(-points.length);
  const max = Math.max(1, ...points.map((point) => point.sales), ...before.map((point) => point.sales));
  const step = niceStep(max);
  const ceiling = Math.ceil(max / step) * step;
  const y = (value) => top + plotHeight - (value / ceiling) * plotHeight;
  const slot = plotWidth / points.length;
  const barWidth = Math.max(2, Math.min(28, slot - 2));
  const ticks = [];
  for (let value = 0; value <= ceiling + 0.001; value += step) ticks.push(value);
  const labelEvery = Math.ceil(points.length / 8);
  const line = before.map((point, index) => `${index ? 'L' : 'M'}${left + slot * index + slot / 2},${y(point.sales)}`).join(' ');
  const shown = hover !== null ? points[hover] : null;
  return (
    <div className="sales-chart">
      <div className="sales-legend">
        <span><i className="sales-key-bar" /> This period</span>
        <span><i className="sales-key-line" /> Period before</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Sales over time" onMouseLeave={() => setHover(null)}>
        {ticks.map((value) => (
          <g key={value}>
            <line x1={left} x2={width - 8} y1={y(value)} y2={y(value)} className="sales-grid" />
            <text x={left - 8} y={y(value) + 4} textAnchor="end" className="sales-axis">{value >= 1000 ? `$${(value / 1000).toFixed(value % 1000 ? 1 : 0)}k` : `$${value}`}</text>
          </g>
        ))}
        {points.map((point, index) => {
          const x = left + slot * index + (slot - barWidth) / 2;
          const barHeight = Math.max(0, top + plotHeight - y(point.sales));
          return (
            <g key={point.start}>
              {barHeight > 0 ? <path d={roundedTop(x, y(point.sales), barWidth, barHeight, Math.min(4, barWidth / 2))} className={`sales-bar${hover === index ? ' is-hover' : ''}`} /> : null}
              {index % labelEvery === 0 ? <text x={left + slot * index + slot / 2} y={height - 8} textAnchor="middle" className="sales-axis">{niceDay(point.start, series.unit)}</text> : null}
              <rect x={left + slot * index} y={top} width={slot} height={plotHeight} fill="transparent" onMouseEnter={() => setHover(index)} />
            </g>
          );
        })}
        {before.length ? <path d={line} className="sales-line" /> : null}
      </svg>
      {shown ? (
        <div className="sales-tooltip" style={{ left: `${((left + slot * hover + slot / 2) / width) * 100}%` }}>
          <strong>{series.unit === 'week' ? `Week of ${niceDay(shown.start)}` : niceDay(shown.start, series.unit)}</strong>
          <span>{currency(shown.sales)} · {shown.orders} order{shown.orders === 1 ? '' : 's'}</span>
          {before[hover] ? <span className="admin-muted">Before: {currency(before[hover].sales)}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
export function niceStep(max) {
  const raw = max / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((value) => value >= raw) || power * 10;
}
export function roundedTop(x, top, width, height, radius) {
  const r = Math.min(radius, height);
  return `M${x},${top + height} V${top + r} Q${x},${top} ${x + r},${top} H${x + width - r} Q${x + width},${top} ${x + width},${top + r} V${top + height} Z`;
}

// A ranked list with a bar for each row (one measure, one color).
export function BarList({ rows, value, format = (number) => number, extra }) {
  const max = Math.max(1, ...rows.map(value));
  if (!rows.length) return <p className="admin-muted">Nothing in this period.</p>;
  return (
    <ul className="sales-barlist">
      {rows.map((row) => (
        <li key={row.label} title={`${row.label}: ${format(value(row))}`}>
          <span className="sales-barlist-label">{row.label}</span>
          <span className="sales-barlist-value">{format(value(row))}{extra ? <span className="admin-muted"> {extra(row)}</span> : null}</span>
          <span className="sales-barlist-track"><span style={{ width: `${(value(row) / max) * 100}%` }} /></span>
        </li>
      ))}
    </ul>
  );
}

export function Columns({ rows, label, value, title }) {
  const max = Math.max(1, ...rows.map(value));
  return (
    <div className="sales-columns" role="img" aria-label={title}>
      {rows.map((row, index) => (
        <div key={index} className="sales-column" title={`${label(row)}: ${value(row)} order${value(row) === 1 ? '' : 's'}`}>
          <span className="sales-column-bar" style={{ height: `${(value(row) / max) * 100}%` }} />
          <span className="sales-column-label">{label(row)}</span>
        </div>
      ))}
    </div>
  );
}

function SalesPanel({ request }) {
  const [preset, setPreset] = useState('30');
  const [range, setRange] = useState(() => presetRange('30'));
  const [storeId, setStoreId] = useState('');
  const [stores, setStores] = useState([]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [productSort, setProductSort] = useState('sales');


  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams({ from: range[0], to: range[1], ...(storeId ? { storeId } : {}) });
      const payload = await request(`/reports/sales?${query}`);
      setData(payload);
      // The stores in the place being looked at (the switcher at the top).
      setStores((payload.storeOptions || []).map((entry) => ({ _id: entry.id, name: entry.name })));
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [request, range, storeId]);
  useEffect(() => {
    load();
  }, [load]);

  const choosePreset = (id) => {
    setPreset(id);
    if (id !== 'custom') setRange(presetRange(id));
  };

  const download = async () => {
    const session = readAdminSession();
    const query = new URLSearchParams({ from: range[0], to: range[1], ...(storeId ? { storeId } : {}) });
    const place = readAdminPlace();
    const response = await fetch(`/api/admin/reports/sales.csv?${query}`, { headers: { ...(session?.token ? { Authorization: `Bearer ${session.token}` } : {}), ...(place ? { 'X-Place': place } : {}) } });
    if (!response.ok) {
      setError('Could not make the spreadsheet.');
      return;
    }
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = `sales-${range[0]}-to-${range[1]}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const products = useMemo(() => {
    if (!data) return [];
    return [...data.products].sort((a, b) => (productSort === 'quantity' ? b.quantity - a.quantity : b.sales - a.sales)).slice(0, 12);
  }, [data, productSort]);

  const totals = data?.totals;
  const before = data?.previous;
  const busiestDay = data ? [...data.busy.weekdays].sort((a, b) => b.orders - a.orders)[0] : null;
  const busiestHour = data ? [...data.busy.hours].sort((a, b) => b.orders - a.orders)[0] : null;

  return (
    <div className="sales-report">
      <div className="admin-card sales-filters">
        <h2>Sales</h2>
        <div className="sales-filter-row">
          <select value={preset} onChange={(event) => choosePreset(event.target.value)} aria-label="Time period">
            {PRESETS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          {preset === 'custom' ? (
            <>
              <input type="date" value={range[0]} max={range[1]} onChange={(event) => setRange([event.target.value, range[1]])} aria-label="From" />
              <span>to</span>
              <input type="date" value={range[1]} min={range[0]} onChange={(event) => setRange([range[0], event.target.value])} aria-label="To" />
            </>
          ) : <span className="admin-muted">{niceDay(range[0])}{range[0] !== range[1] ? ` – ${niceDay(range[1])}` : ''}</span>}
          {stores.length > 1 ? (
            <select value={storeId} onChange={(event) => setStoreId(event.target.value)} aria-label="Store">
              <option value="">All stores</option>
              {stores.map((store) => <option key={store._id} value={store._id}>{store.name}</option>)}
            </select>
          ) : null}
          <button type="button" className="admin-button" onClick={download} disabled={!data}>Download spreadsheet</button>
          {loading ? <span className="admin-muted">Loading…</span> : null}
        </div>
        {data ? <p className="admin-muted">Compared with {niceDay(data.previousFrom)}{data.previousFrom !== data.previousTo ? ` – ${niceDay(data.previousTo)}` : ''}. Cancelled orders aren't counted; refunds are taken off.</p> : null}
        {error ? <p className="account-error">{error}</p> : null}
      </div>

      {data ? (
        <>
          <div className="sales-tiles">
            <Tile label="Sales" value={currency(totals.sales)} now={totals.sales} before={before.sales} money />
            <Tile label="Orders" value={totals.orders.toLocaleString()} now={totals.orders} before={before.orders} />
            <Tile label="Average order" value={currency(totals.average)} now={totals.average} before={before.average} money />
            <Tile label="Items sold" value={totals.items.toLocaleString()} now={totals.items} before={before.items} />
            <Tile label="Customers" value={totals.customers.toLocaleString()} note={`${data.customersMix.new} first-time · ${data.customersMix.returning} returning orders`} />
            <Tile label="Discounts given" value={currency(totals.discounts)} note={`Refunds ${currency(totals.refunds)} · Store credit ${currency(totals.storeCredit)}`} />
          </div>

          <div className="admin-card">
            <div className="admin-panel-head">
              <h3>Sales by {data.series.unit}</h3>
            </div>
            {totals.orders || before.orders ? <SalesChart series={data.series} previous={data.previousSeries} /> : <p className="admin-muted">No orders in this period.</p>}
          </div>

          <div className="sales-grid-2">
            <div className="admin-card">
              <div className="admin-panel-head">
                <h3>Top sellers</h3>
                <select value={productSort} onChange={(event) => setProductSort(event.target.value)} aria-label="Rank by">
                  <option value="sales">By money</option>
                  <option value="quantity">By how many</option>
                </select>
              </div>
              <BarList rows={products} value={(row) => (productSort === 'quantity' ? row.quantity : row.sales)} format={productSort === 'quantity' ? (number) => number : currency}
                extra={(row) => (productSort === 'quantity' ? currency(row.sales) : `${row.quantity} sold`)} />
            </div>
            <div className="admin-card">
              <h3>Sizes</h3>
              <BarList rows={data.sizes} value={(row) => row.quantity} extra={(row) => currency(row.sales)} />
              <h3>Pickup or delivery</h3>
              <BarList rows={data.fulfillment} value={(row) => row.sales} format={currency} extra={(row) => `${row.orders} orders`} />
              <h3>Where they ordered</h3>
              <BarList rows={data.channels} value={(row) => row.sales} format={currency} extra={(row) => `${row.orders} orders`} />
              {!storeId && (data.rollup || []).length > 1 && data.rollup.some((row) => row.kind === 'group') ? (
                <>
                  <h3>Roll-up</h3>
                  <BarList rows={data.rollup} value={(row) => row.sales} format={currency} extra={(row) => `${row.kind === 'group' ? `${row.level || 'Group'} · ` : ''}${row.orders} orders`} />
                </>
              ) : null}
              {data.stores.length > 1 ? (
                <>
                  <h3>Stores</h3>
                  <BarList rows={data.stores} value={(row) => row.sales} format={currency} extra={(row) => `${row.orders} orders`} />
                </>
              ) : null}
            </div>
          </div>

          <div className="sales-grid-2">
            <div className="admin-card">
              <h3>Busy days</h3>
              {busiestDay?.orders ? <p className="admin-muted">Most orders on {busiestDay.label}, around {hourLabel(busiestHour.hour)}m.</p> : null}
              <Columns rows={data.busy.weekdays} label={(row) => row.label} value={(row) => row.orders} title="Orders by day of the week" />
              <h3>Busy hours</h3>
              <Columns rows={data.busy.hours.filter((row) => row.hour >= 6 && row.hour <= 23)} label={(row) => (row.hour % 3 === 0 ? hourLabel(row.hour) : '')} value={(row) => row.orders} title="Orders by hour of the day" />
            </div>
            <div className="admin-card">
              <h3>Best customers</h3>
              <BarList rows={data.customers} value={(row) => row.sales} format={currency} extra={(row) => `${row.orders} order${row.orders === 1 ? '' : 's'}`} />
              <h3>Discount codes</h3>
              {data.codes.length ? (
                <table className="sales-table">
                  <thead><tr><th>Code</th><th>Orders</th><th>Given</th><th>Sales</th></tr></thead>
                  <tbody>
                    {data.codes.map((code) => <tr key={code.label}><td>{code.label}</td><td>{code.orders}</td><td>{currency(code.discount)}</td><td>{currency(code.sales)}</td></tr>)}
                  </tbody>
                </table>
              ) : <p className="admin-muted">No codes used in this period.</p>}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

export default SalesPanel;
