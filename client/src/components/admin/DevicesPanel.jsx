import React, { useCallback, useEffect, useState } from 'react';
import { Avatar } from './StaffPhoto';

const ago = (iso) => {
  if (!iso) return 'never';
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (minutes < 10) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`;
  return new Date(iso).toLocaleDateString();
};

// Settings > Devices: the kitchen tablets and order kiosks at your stores.
// Pairing makes a one-time code to type on the device; it then belongs to that
// store. Below, staff PINs for signing in on a tablet.
function DevicesPanel({ request, currentUser }) {
  const [data, setData] = useState(null);
  const [people, setPeople] = useState([]);
  const [form, setForm] = useState(null);
  const [code, setCode] = useState(null);
  const [pinFor, setPinFor] = useState({});
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    try {
      const [payload, users] = await Promise.all([request('/devices'), request('/users')]);
      setData(payload);
      setPeople((users.users || []).filter((user) => user.active && user._id !== 'env-owner'));
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (work, done) => {
    setError('');
    setNote('');
    try {
      await work();
      if (done) setNote(done);
      await load();
    } catch (runError) {
      setError(runError.message);
    }
  };

  const startPairing = (event) => {
    event.preventDefault();
    run(async () => {
      const made = await request('/devices/pairing', { method: 'POST', body: form });
      setCode({ ...made, kind: form.kind, storeName: data.stores.find((entry) => entry.id === form.storeId)?.name });
      setForm(null);
    });
  };

  if (!data) return <section className="admin-card">{error ? <p className="admin-error">{error}</p> : <p className="admin-muted">Loading devices…</p>}</section>;
  const multi = data.stores.length > 1;

  return (
    <div className="admin-grid-two devices-layout">
      <section className="admin-card">
        <div className="admin-panel-head">
          <h2>Devices</h2>
          <button type="button" className="admin-button admin-button-primary" onClick={() => { setCode(null); setForm({ storeId: data.stores[0]?.id || '', kind: 'tablet', name: '' }); }}>
            + Pair a device
          </button>
        </div>
        <p className="admin-muted">Kitchen tablets and order kiosks. Each belongs to one store: a tablet shows that store&rsquo;s orders, and a kiosk&rsquo;s orders go to it.</p>
        {note ? <p className="admin-note">{note}</p> : null}
        {error ? <p className="admin-error">{error}</p> : null}

        {form ? (
          <form className="admin-form devices-pair-form" onSubmit={startPairing}>
            {multi ? (
              <label>
                Store
                <select value={form.storeId} onChange={(event) => setForm({ ...form, storeId: event.target.value })}>
                  {data.stores.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label>
              Kind
              <select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}>
                {Object.entries(data.kinds).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Name
              <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder={form.kind === 'kiosk' ? 'Front counter kiosk' : 'Line tablet'} maxLength={60} />
            </label>
            <div className="admin-actions">
              <button type="submit" className="admin-button admin-button-primary">Make a pairing code</button>
              <button type="button" className="admin-button" onClick={() => setForm(null)}>Cancel</button>
            </div>
          </form>
        ) : null}

        {code ? (
          <div className="devices-code" role="status">
            <span className="admin-muted">Type this on the {code.kind === 'kiosk' ? 'kiosk' : 'tablet'}{code.storeName ? ` for ${code.storeName}` : ''}:</span>
            <strong className="devices-code-value">{code.code}</strong>
            <span className="admin-muted">Works once, until {new Date(code.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.</span>
          </div>
        ) : null}

        <div className="admin-list">
          {data.devices.length ? null : <p className="admin-muted">No devices paired yet.</p>}
          {data.devices.map((device) => (
            <div key={device.id} className="admin-row">
              <span className="admin-row-main">
                <strong>{device.name}</strong>
                <span>
                  {device.kindLabel}
                  {multi ? ` · ${device.storeName}` : ''}
                </span>
                <span className="admin-muted">Last seen {ago(device.lastSeenAt)} · paired {new Date(device.pairedAt).toLocaleDateString()}{device.pairedBy ? ` by ${device.pairedBy}` : ''}</span>
              </span>
              <span className="admin-row-side">
                <button
                  type="button"
                  className="admin-link-button"
                  onClick={() => {
                    const name = window.prompt('Rename this device', device.name);
                    if (name && name.trim() !== device.name) run(() => request(`/devices/${device.id}`, { method: 'PATCH', body: { name } }));
                  }}
                >
                  Rename
                </button>
                <button
                  type="button"
                  className="admin-link-button admin-link-danger"
                  onClick={() => {
                    if (window.confirm(`Remove ${device.name}? It stops working at once and has to be paired again.`)) run(() => request(`/devices/${device.id}`, { method: 'DELETE' }), `${device.name} removed.`);
                  }}
                >
                  Remove
                </button>
              </span>
            </div>
          ))}
        </div>

        <h3>Old shared PIN</h3>
        <p className="admin-muted">
          {data.sharedPinAllowed
            ? 'Tablets that aren’t paired can still sign in with the one staff PIN everyone shares. Once your tablets are paired, turn it off.'
            : 'Turned off: only paired tablets, with each person’s own PIN, can sign in.'}
        </p>
        {data.canChangeSharedPin ? (
          <label className="admin-inline-check">
            <input type="checkbox" checked={data.sharedPinAllowed} onChange={(event) => run(() => request('/devices/shared-pin', { method: 'PUT', body: { allowed: event.target.checked } }))} />
            Allow the shared PIN
          </label>
        ) : null}
      </section>

      <section className="admin-card">
        <h2>Staff PINs</h2>
        <p className="admin-muted">On a paired tablet, people tap their name and enter their own PIN (4 to 8 digits). Anyone can set theirs from their photo at the top. Here you can set or clear one for someone you manage.</p>
        <div className="admin-list">
          {people.map((user) => (
            <div key={user._id} className="admin-row">
              <Avatar name={user.name || user.email} photoUrl={user.photoUrl} size={36} />
              <span className="admin-row-main">
                <strong>
                  {user.name || user.email}
                  {user._id === currentUser?.id ? ' (you)' : ''}
                </strong>
                <span className="admin-muted">{user.hasPin ? 'Has a PIN' : 'No PIN yet'}</span>
              </span>
              <span className="admin-row-side devices-pin-side">
                {pinFor[user._id] !== undefined ? (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      run(() => request(`/users/${user._id}/pin`, { method: 'PUT', body: { pin: pinFor[user._id] } }), `PIN set for ${user.name || user.email}.`).then(() => setPinFor(({ [user._id]: _, ...rest }) => rest));
                    }}
                  >
                    <input
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={8}
                      value={pinFor[user._id]}
                      onChange={(event) => setPinFor({ ...pinFor, [user._id]: event.target.value.replace(/\D/g, '') })}
                      aria-label={`New PIN for ${user.name || user.email}`}
                      placeholder="New PIN"
                      className="devices-pin-input"
                    />
                    <button type="submit" className="admin-link-button">Save</button>
                    <button type="button" className="admin-link-button" onClick={() => setPinFor(({ [user._id]: _, ...rest }) => rest)}>Cancel</button>
                  </form>
                ) : (
                  <>
                    <button type="button" className="admin-link-button" onClick={() => setPinFor({ ...pinFor, [user._id]: '' })}>
                      {user.hasPin ? 'Change PIN' : 'Set PIN'}
                    </button>
                    {user.hasPin ? (
                      <button type="button" className="admin-link-button" onClick={() => run(() => request(`/users/${user._id}/pin`, { method: 'PUT', body: { pin: null } }), `PIN cleared for ${user.name || user.email}.`)}>
                        Clear
                      </button>
                    ) : null}
                  </>
                )}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export default DevicesPanel;
