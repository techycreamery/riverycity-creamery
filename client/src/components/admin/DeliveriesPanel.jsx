import React, { useCallback, useEffect, useRef, useState } from 'react';
import GoogleMap from './GoogleMap';
import { milesText, minutesText } from './AddressMap';
import { routeLinks } from '../../lib/mapLinks';

// Work → Deliveries: a day's deliveries, one run per delivery window (and store).
// Tick the stops, let Google find the best order or arrange them by hand, then open
// the run in Google Maps.
const dayName = (day, options = { weekday: 'long', month: 'long', day: 'numeric' }) => new Date(`${day}T12:00:00`).toLocaleDateString('en-US', options);

function StopDetails({ stop, onOpenOrder }) {
  return (
    <div className="deliveries-stop-main">
      <div>
        <button type="button" className="admin-link-button" onClick={() => onOpenOrder(stop.id)}>
          #{stop.reference}
        </button>{' '}
        <strong>{stop.name}</strong> <span className="admin-pill">{stop.statusLabel}</span>
      </div>
      <span>
        {stop.address ? (
          <a className="deliveries-address" href={stop.mapsUrl} target="_blank" rel="noreferrer" title="Open in Google Maps">
            {stop.address}
          </a>
        ) : (
          'No address'
        )}
      </span>
      <span className="admin-muted">
        {[`${stop.items} item${stop.items === 1 ? '' : 's'}`, stop.miles != null ? `${milesText(stop.miles)} from the store` : ''].filter(Boolean).join(' · ')}
        {stop.phone ? (
          <>
            {' · '}
            <a href={`tel:${stop.phone}`}>{stop.phone}</a>
          </>
        ) : null}
      </span>
      {stop.notes ? <span className="admin-muted">Note: {stop.notes}</span> : null}
      {stop.notFound ? <span className="maps-warning">Google couldn't find this address.</span> : null}
      {stop.approximate ? <span className="maps-warning">Google only found the general area. Check the address.</span> : null}
    </div>
  );
}

function DeliveryRun({ run, request, onOpenOrder, browserKey, canRoute, maxStops, multiStore }) {
  const waiting = run.stops.filter((stop) => !stop.done);
  const done = run.stops.filter((stop) => stop.done);
  const [order, setOrder] = useState(() => waiting.map((stop) => stop.id));
  const [skipped, setSkipped] = useState([]);
  const [route, setRoute] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // A change while Google is working makes its answer out of date.
  const version = useRef(0);

  const byId = new Map(waiting.map((stop) => [stop.id, stop]));
  const stops = order.map((id) => byId.get(id)).filter(Boolean);
  const chosen = stops.filter((stop) => !skipped.includes(stop.id) && stop.address);
  const legs = new Map((route?.stops || []).map((stop) => [stop.id, stop.leg]));

  const changed = () => {
    version.current += 1;
    setRoute(null);
    setBusy(false);
    setError('');
  };
  const toggle = (id) => {
    setSkipped((current) => (current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]));
    changed();
  };
  const move = (index, by) => {
    const next = stops.map((stop) => stop.id);
    [next[index], next[index + by]] = [next[index + by], next[index]];
    setOrder(next);
    changed();
  };
  const findRoute = async (optimize) => {
    const asked = (version.current += 1);
    setBusy(true);
    setError('');
    try {
      const { route: found } = await request('/deliveries/route', { method: 'POST', body: { orderIds: chosen.map((stop) => stop.id), optimize } });
      if (asked !== version.current) return;
      const ids = found.stops.map((stop) => stop.id);
      setOrder([...ids, ...stops.map((stop) => stop.id).filter((id) => !ids.includes(id))]);
      setRoute(found);
    } catch (routeError) {
      if (asked === version.current) setError(routeError.message);
    } finally {
      if (asked === version.current) setBusy(false);
    }
  };

  const links = routeLinks(run.storeAddress, chosen.map((stop) => stop.address));
  const markers = [
    ...(run.home ? [{ id: 'store', location: run.home, label: 'S', title: run.storeName }] : []),
    ...chosen.map((stop, index) => ({ id: stop.id, location: stop.location, label: String(index + 1), title: `${index + 1}. ${stop.name}, ${stop.address}` })).filter((entry) => entry.location)
  ];
  const showMap = browserKey && chosen.some((stop) => stop.location);
  const tooMany = chosen.length > maxStops;

  return (
    <section className="admin-panel deliveries-run">
      <div className="admin-panel-head">
        <div>
          <h3>{run.time}</h3>
          <span className="admin-muted">
            {multiStore ? `${run.storeName} · ` : ''}
            {waiting.length} to deliver{done.length ? ` · ${done.length} done` : ''}
          </span>
        </div>
        {waiting.length ? (
          <div className="admin-actions">
            {canRoute ? (
              <>
                <button type="button" className="admin-button admin-button-primary" onClick={() => findRoute(true)} disabled={busy || !chosen.length || tooMany}>
                  {busy ? 'Working it out…' : 'Best route'}
                </button>
                {!route && chosen.length > 1 ? (
                  <button type="button" className="admin-button" onClick={() => findRoute(false)} disabled={busy || tooMany}>
                    Measure this order
                  </button>
                ) : null}
              </>
            ) : null}
            {links.map((link, index) => (
              <a key={link.url} className="admin-button" href={link.url} target="_blank" rel="noreferrer">
                {links.length === 1 ? 'Open route in Google Maps' : `Open part ${index + 1} of ${links.length} in Google Maps`}
              </a>
            ))}
          </div>
        ) : null}
      </div>
      {error ? <p className="account-error">{error}</p> : null}
      {tooMany ? <p className="maps-warning">A route can have up to {maxStops} stops. Untick some and make a second route.</p> : null}
      {route ? (
        <p className="maps-distance">
          <strong>{milesText(route.total.miles)}</strong> · about {minutesText(route.total.minutes)} driving, back at the store
          {route.back ? <span className="admin-muted"> (last leg {milesText(route.back.miles)}, {minutesText(route.back.minutes)})</span> : null}
        </p>
      ) : null}
      <div className={`deliveries-body${showMap ? ' has-map' : ''}`}>
        <ol className="deliveries-stops">
          {stops.map((stop, index) => {
            const number = chosen.indexOf(stop) + 1;
            const leg = legs.get(stop.id);
            return (
              <li key={stop.id} className={number ? '' : 'is-skipped'}>
                <input type="checkbox" checked={Boolean(number)} disabled={!stop.address} onChange={() => toggle(stop.id)} aria-label={`Include order ${stop.reference} in the route`} />
                <span className="deliveries-number">{number || '–'}</span>
                <div className="deliveries-stop">
                  {leg ? (
                    <span className="deliveries-leg">
                      {milesText(leg.miles)} · {minutesText(leg.minutes)} from {number === 1 ? 'the store' : `stop ${number - 1}`}
                    </span>
                  ) : null}
                  <StopDetails stop={stop} onOpenOrder={onOpenOrder} />
                </div>
                <span className="deliveries-move">
                  <button type="button" className="admin-button" onClick={() => move(index, -1)} disabled={index === 0} aria-label={`Move order ${stop.reference} earlier`}>
                    ↑
                  </button>
                  <button type="button" className="admin-button" onClick={() => move(index, 1)} disabled={index === stops.length - 1} aria-label={`Move order ${stop.reference} later`}>
                    ↓
                  </button>
                </span>
              </li>
            );
          })}
          {done.map((stop) => (
            <li key={stop.id} className="is-skipped">
              <span />
              <span className="deliveries-number">✓</span>
              <div className="deliveries-stop">
                <StopDetails stop={stop} onOpenOrder={onOpenOrder} />
              </div>
            </li>
          ))}
        </ol>
        {showMap ? <GoogleMap browserKey={browserKey} markers={markers} line={route?.polyline || ''} label={`Map of the ${run.time} deliveries`} fallback={<p className="maps-warning">Google wouldn't draw the map. Check the browser key in Settings → Connections.</p>} /> : null}
      </div>
    </section>
  );
}

function DeliveriesPanel({ request, onOpenOrder }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loads, setLoads] = useState(0);
  const latest = useRef(0);

  const load = useCallback(async (day = '') => {
    const asked = (latest.current += 1);
    setBusy(true);
    setError('');
    try {
      const next = await request(`/deliveries${day ? `?day=${day}` : ''}`);
      if (asked !== latest.current) return;
      setData(next);
      setLoads((count) => count + 1);
    } catch (loadError) {
      if (asked === latest.current) setError(loadError.message);
    } finally {
      if (asked === latest.current) setBusy(false);
    }
  }, [request]);
  useEffect(() => {
    load();
  }, [load]);

  if (!data) return <div className="admin-panel">{error ? <p className="account-error">{error}</p> : <p className="admin-muted">Loading...</p>}</div>;
  const upcoming = data.days.filter((entry) => entry.open && entry.day >= data.today).slice(0, 7);
  const late = data.days.filter((entry) => entry.open && entry.day < data.today);
  return (
    <div className="deliveries-page">
      <section className="admin-panel">
        <div className="admin-panel-head">
          <h2>Deliveries</h2>
          <button type="button" className="admin-button" onClick={() => load(data.day)} disabled={busy}>
            {busy ? 'Loading…' : 'Refresh'}
          </button>
        </div>
        <div className="deliveries-days">
          <label>
            Day
            <input type="date" value={data.day} onChange={(event) => event.target.value && load(event.target.value)} />
          </label>
          {upcoming.map((entry) => (
            <button key={entry.day} type="button" className={`admin-button${entry.day === data.day ? ' admin-button-primary' : ''}`} aria-pressed={entry.day === data.day} onClick={() => load(entry.day)}>
              {entry.day === data.today ? 'Today' : dayName(entry.day, { weekday: 'short', month: 'short', day: 'numeric' })} ({entry.open})
            </button>
          ))}
        </div>
        {error ? <p className="account-error">{error}</p> : null}
        {data.problem ? <p className="admin-muted">{data.problem.message}</p> : null}
        {late.length ? (
          <p className="maps-warning">
            Still open from earlier:{' '}
            {late.slice(-5).map((entry) => (
              <button key={entry.day} type="button" className="admin-link-button" onClick={() => load(entry.day)}>
                {dayName(entry.day, { month: 'short', day: 'numeric' })} ({entry.open})
              </button>
            ))}
          </p>
        ) : null}
      </section>

      {data.runs.map((run) => (
        <DeliveryRun key={`${loads}|${run.id}`} run={run} request={request} onOpenOrder={onOpenOrder} browserKey={data.browserKey} canRoute={data.canRoute} maxStops={data.maxStops} multiStore={data.multiStore} />
      ))}
      {!data.runs.length ? (
        <section className="admin-panel">
          <p className="admin-muted">No deliveries on {dayName(data.day)}.</p>
        </section>
      ) : null}

      {data.unscheduled.length ? (
        <section className="admin-panel deliveries-run">
          <h3>No delivery time yet</h3>
          <p className="admin-muted">Open the order to send a scheduling link.</p>
          <ul className="deliveries-stops">
            {data.unscheduled.map((stop) => (
              <li key={stop.id}>
                <span />
                <span className="deliveries-number">?</span>
                <div className="deliveries-stop">
                  <StopDetails stop={stop} onOpenOrder={onOpenOrder} />
                  {stop.window ? <span className="admin-muted">Asked for: {stop.window}</span> : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

export default DeliveriesPanel;
