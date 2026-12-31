import React, { useCallback, useEffect, useState } from 'react';
import GoogleMap from './GoogleMap';

// Settings → Connections → Google Maps: the two keys behind the delivery maps,
// distances and routes, with the steps to make them.
function GoogleMapsConnection({ request }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ browserKey: '', serverKey: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [testing, setTesting] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await request('/maps/settings'));
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);
  useEffect(() => {
    load();
  }, [load]);

  const run = async (fn, message) => {
    setBusy(true);
    setError('');
    setNote('');
    try {
      await fn();
      setForm({ browserKey: '', serverKey: '' });
      setTesting(false);
      setNote(message);
      await load();
    } catch (runError) {
      setError(runError.message);
    } finally {
      setBusy(false);
    }
  };
  const save = (event) => {
    event.preventDefault();
    run(() => request('/maps/settings', { method: 'PUT', body: form }), form.serverKey ? 'Saved. Google answered the test lookup.' : 'Saved. Use "Show a test map" to check it.');
  };
  const disconnect = () => {
    if (window.confirm('Remove both Google Maps keys? Distances, routes and the interactive map stop until you add them again.')) run(() => request('/maps/settings', { method: 'DELETE' }), 'Keys removed.');
  };

  const maps = data?.maps;
  const ready = Boolean(maps?.browserKey && maps?.hasServerKey);
  return (
    <section className="admin-panel">
      <div className="admin-panel-head">
        <h2>Google Maps</h2>
        {maps ? <span className={`admin-pill ${ready ? 'connection-ok' : 'connection-off'}`}>{ready ? 'Connected' : maps.browserKey || maps.hasServerKey ? 'One key missing' : 'Not set up'}</span> : null}
      </div>
      <p className="admin-muted">Shows customers on a map, measures how far each delivery is from the store and finds the best route. "Open in Google Maps" buttons work without it.</p>
      {error ? <p className="account-error">{error}</p> : null}
      {note ? <p className="admin-success">{note}</p> : null}
      {data?.storesWithoutAddress?.length ? <p className="maps-warning">Distances also need a street address in Settings → Stores &amp; territories for: {data.storesWithoutAddress.join(', ')}.</p> : null}
      <details open={Boolean(maps) && !ready}>
        <summary>How to get the keys</summary>
        <div className="connection-setup">
          <ol>
            <li>
              Sign in at <strong>console.cloud.google.com</strong>, pick your project, and make sure <strong>Billing</strong> is linked. Google charges for map use above its free monthly amount.
            </li>
            <li>
              Under <strong>APIs &amp; Services → Library</strong>, turn on <strong>Maps JavaScript API</strong>, <strong>Geocoding API</strong> and <strong>Routes API</strong>.
            </li>
            <li>
              Under <strong>APIs &amp; Services → Credentials</strong>, choose Create credentials → API key. This is the <strong>browser key</strong>. Set Application restrictions to <em>Websites</em>, add <code>https://steelbarrelcreamery.com/*</code>, and restrict it to the Maps JavaScript API.
            </li>
            <li>
              Create a second API key, the <strong>server key</strong>. Leave Application restrictions at <em>None</em> and restrict it to the Geocoding API and Routes API. Keep this one private.
            </li>
            <li>Paste both below.</li>
          </ol>
        </div>
      </details>
      <form className="connection-form" onSubmit={save} autoComplete="off">
        <div className="admin-field-row">
          <label className="admin-field">
            <span>Browser key (draws the map)</span>
            <input value={form.browserKey} onChange={(event) => setForm({ ...form, browserKey: event.target.value })} placeholder={maps?.browserKey ? `Saved (•••• ${maps.browserKey.slice(-4)})` : 'Paste the key'} autoComplete="off" />
          </label>
          <label className="admin-field">
            <span>Server key (distances and routes)</span>
            <input type="password" value={form.serverKey} onChange={(event) => setForm({ ...form, serverKey: event.target.value })} placeholder={maps?.hasServerKey ? `Saved (${maps.serverKeyHint})` : 'Paste the key'} autoComplete="new-password" />
          </label>
        </div>
        <div className="admin-actions">
          <button type="submit" className="admin-button admin-button-primary" disabled={busy || !(form.browserKey.trim() || form.serverKey.trim())}>
            {busy ? 'Checking with Google…' : 'Save keys'}
          </button>
          {maps?.browserKey ? (
            <button type="button" className="admin-button" onClick={() => setTesting((open) => !open)}>
              {testing ? 'Hide test map' : 'Show a test map'}
            </button>
          ) : null}
          {maps?.browserKey || maps?.hasServerKey ? (
            <button type="button" className="admin-button admin-button-danger" onClick={disconnect} disabled={busy}>
              Remove keys
            </button>
          ) : null}
        </div>
      </form>
      {testing && maps?.browserKey ? (
        <GoogleMap
          browserKey={maps.browserKey}
          markers={[{ id: 'missoula', location: { lat: 46.8721, lng: -113.994 }, title: 'Missoula' }]}
          label="Test map of Missoula"
          fallback={<p className="maps-warning">Google wouldn't draw the map. Check that the Maps JavaScript API and billing are on, and that the key's website list includes this address. Then reload this page.</p>}
        />
      ) : null}
    </section>
  );
}

export default GoogleMapsConnection;
