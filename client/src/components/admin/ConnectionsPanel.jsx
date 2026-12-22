import React, { useCallback, useEffect, useState } from 'react';
import GoogleMapsConnection from './GoogleMapsConnection';

// Connections to outside services: the ones the site already uses (Stripe,
// SendGrid, Twilio), QuickBooks Online, and any other web API you add.
const AUTH_LABELS = {
  none: 'No sign-in',
  bearer: 'Bearer token',
  header: 'API key in a header',
  query: 'API key in the address',
  basic: 'Username and password'
};
const when = (value) => (value ? new Date(value).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const blank = { name: '', description: '', baseUrl: '', authType: 'bearer', headerName: '', secret: '', secretUser: '', testPath: '', eventPath: '', events: [], active: true, docsUrl: '' };

function StatusPill({ ok, children }) {
  return <span className={`admin-pill ${ok ? 'connection-ok' : 'connection-off'}`}>{children}</span>;
}

function ConnectionsPanel({ request }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await request('/connections'));
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);

  useEffect(() => {
    load();
    // Back from QuickBooks' sign-in page.
    const result = new URLSearchParams(window.location.search).get('quickbooks');
    if (result) {
      if (result === 'connected') setNote('QuickBooks is connected.');
      else setError(result === 'cancelled' ? 'QuickBooks sign-in was cancelled.' : "QuickBooks didn't connect. Try again, and check the keys and redirect address in the Intuit app.");
      window.history.replaceState({}, '', `${window.location.pathname}${window.location.hash}`);
    }
  }, [load]);

  const run = async (label, fn) => {
    setBusy(label);
    setError('');
    setNote('');
    try {
      await fn();
    } catch (runError) {
      setError(runError.message);
    } finally {
      setBusy('');
    }
  };

  if (!data) return <div className="admin-panel">{error ? <p className="account-error">{error}</p> : <p className="admin-muted">Loading...</p>}</div>;
  const qb = data.quickbooks;
  const built = data.builtIn;

  // ---- QuickBooks ----
  const connectQuickBooks = () =>
    run('qb-connect', async () => {
      const { url } = await request('/connections/quickbooks/connect', { method: 'POST' });
      window.location.href = url;
    });
  const qbSettings = (changes) =>
    run('qb-settings', async () => {
      const payload = await request('/connections/quickbooks', { method: 'PATCH', body: changes });
      setData((current) => ({ ...current, quickbooks: payload.quickbooks }));
      setNote('Saved.');
    });
  const qbSync = () =>
    run('qb-sync', async () => {
      const payload = await request('/connections/quickbooks/sync', { method: 'POST' });
      setData((current) => ({ ...current, quickbooks: payload.quickbooks }));
      const { sent, failed } = payload.result;
      if (failed.length) setError(`${failed.length} not sent: ${failed[0]}`);
      setNote(`${sent} order${sent === 1 ? '' : 's'} sent to QuickBooks.`);
    });
  const qbDisconnect = () => {
    if (!window.confirm('Disconnect QuickBooks? Orders stop going to it until you connect again. Nothing already in QuickBooks is changed.')) return;
    run('qb-off', async () => {
      const payload = await request('/connections/quickbooks/disconnect', { method: 'POST' });
      setData((current) => ({ ...current, quickbooks: payload.quickbooks }));
      setNote('QuickBooks disconnected.');
    });
  };

  // ---- API connections ----
  const startEdit = (connection) => {
    setError('');
    setNote('');
    setForm(connection ? { ...blank, ...connection, secret: '', secretUser: '' } : { ...blank });
  };
  const save = (event) => {
    event.preventDefault();
    run('save', async () => {
      const body = { ...form };
      if (!body.secret) delete body.secret;
      if (!body.secretUser) delete body.secretUser;
      if (form._id) await request(`/connections/${form._id}`, { method: 'PATCH', body });
      else await request('/connections', { method: 'POST', body });
      setForm(null);
      await load();
      setNote('Connection saved.');
    });
  };
  const testConnection = (connection) =>
    run(`test-${connection._id}`, async () => {
      const { result } = await request(`/connections/${connection._id}/test`, { method: 'POST' });
      await load();
      if (result.ok) setNote(`${connection.name}: ${result.message}`);
      else setError(`${connection.name}: ${result.message}`);
    });
  const sendTestEvent = (connection) =>
    run(`event-${connection._id}`, async () => {
      const { result } = await request(`/connections/${connection._id}/send-test-event`, { method: 'POST' });
      await load();
      if (result.ok) setNote(`${connection.name} accepted a sample "${data.events[result.event] || result.event}" (${result.status}).`);
      else setError(`${connection.name} didn't accept it: ${result.error || `answered ${result.status}`}.`);
    });
  const remove = (connection) => {
    if (!window.confirm(`Delete the ${connection.name} connection and its saved key?`)) return;
    run('delete', async () => {
      await request(`/connections/${connection._id}`, { method: 'DELETE' });
      setForm(null);
      await load();
    });
  };
  const toggleEvent = (event) =>
    setForm((current) => ({ ...current, events: current.events.includes(event) ? current.events.filter((entry) => entry !== event) : [...current.events, event] }));

  return (
    <div className="connections-page">
      {note ? <p className="admin-success">{note}</p> : null}
      {error ? <p className="account-error">{error}</p> : null}

      <section className="admin-panel">
        <div className="admin-panel-head">
          <h2>QuickBooks Online</h2>
          <StatusPill ok={qb.connected}>{qb.connected ? 'Connected' : qb.configured ? 'Not connected' : 'Not set up'}</StatusPill>
        </div>
        {!qb.configured ? (
          <div className="connection-setup">
            <p>Paid orders can go straight into QuickBooks as sales receipts. To set it up:</p>
            <ol>
              <li>
                Sign in at <strong>developer.intuit.com</strong> with your QuickBooks login and create an app (choose <em>QuickBooks Online and Payments</em>, the <em>Accounting</em> scope).
              </li>
              <li>
                Under its <strong>Keys &amp; credentials</strong>, add this Redirect URI: <code>https://steelbarrelcreamery.com/api/quickbooks/callback</code> (for testing on this computer, also add <code>http://localhost:3000/api/quickbooks/callback</code>).
              </li>
              <li>
                Put the Client ID and Client Secret in <code>server/.env</code> as <code>QUICKBOOKS_CLIENT_ID</code> and <code>QUICKBOOKS_CLIENT_SECRET</code>, with <code>QUICKBOOKS_ENVIRONMENT=sandbox</code> while testing (use <code>production</code> for your real books). Restart the server, then come back here and click Connect.
              </li>
            </ol>
          </div>
        ) : !qb.connected ? (
          <div>
            <p className="admin-muted">
              Connect your QuickBooks company ({qb.environment === 'production' ? 'your real books' : 'sandbox test company'}). You'll sign in on Intuit's page and come back here.
            </p>
            <button type="button" className="admin-button admin-button-primary" onClick={connectQuickBooks} disabled={busy === 'qb-connect'}>
              {busy === 'qb-connect' ? 'Opening QuickBooks...' : 'Connect to QuickBooks'}
            </button>
          </div>
        ) : (
          <div className="connection-body">
            <p>
              <strong>{qb.companyName || `Company ${qb.realmId}`}</strong>
              {qb.environment === 'sandbox' ? ' · sandbox (test company)' : ''}
              <span className="admin-muted"> · connected {when(qb.connectedAt)}{qb.connectedBy ? ` by ${qb.connectedBy}` : ''}</span>
            </p>
            <p className="admin-muted">Each paid order becomes a sales receipt: one line per item, plus delivery fees and discounts, numbered SB-&lt;order #&gt;.</p>
            <label className="admin-inline-check">
              <input type="checkbox" checked={qb.autoSync} onChange={(event) => qbSettings({ autoSync: event.target.checked })} />
              Send each order to QuickBooks as soon as it's paid
            </label>
            <div className="admin-field-row">
              <label className="admin-field">
                <span>Send orders paid on or after</span>
                <input type="date" value={qb.syncSince} onChange={(event) => qbSettings({ syncSince: event.target.value })} />
              </label>
              <label className="admin-field">
                <span>Product/service sales are recorded under</span>
                <input
                  defaultValue={qb.itemName}
                  onBlur={(event) => event.target.value.trim() !== qb.itemName && qbSettings({ itemName: event.target.value })}
                />
              </label>
            </div>
            <div className="admin-actions">
              <button type="button" className="admin-button admin-button-primary" onClick={qbSync} disabled={!qb.pending || busy === 'qb-sync'}>
                {busy === 'qb-sync' ? 'Sending...' : qb.pending ? `Send ${qb.pending} waiting order${qb.pending === 1 ? '' : 's'} now` : 'All paid orders are in QuickBooks'}
              </button>
              <button type="button" className="admin-button admin-button-danger" onClick={qbDisconnect}>
                Disconnect
              </button>
            </div>
            {qb.log?.length ? (
              <ul className="admin-history connection-log">
                {qb.log.slice(0, 8).map((entry, index) => (
                  <li key={index} className={entry.ok ? '' : 'is-error'}>
                    <span>{entry.text}</span>
                    <span>{when(entry.at)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        )}
      </section>

      <GoogleMapsConnection request={request} />

      <section className="admin-panel">
        <div className="admin-panel-head">
          <h2>API connections</h2>
          <button type="button" className="admin-button admin-button-primary" onClick={() => startEdit(null)}>
            + Add API
          </button>
        </div>
        <p className="admin-muted">
          Connect any service with a web API: a delivery app, a POS, an accounting or marketing tool, Zapier or Make. Save its address and key here, check it works, and choose events
          (like "an order is paid") to send it automatically.
        </p>

        {form ? (
          <form className="connection-form" onSubmit={save}>
            <div className="admin-field-row">
              <label className="admin-field">
                <span>Name</span>
                <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. DoorDash Drive, Square, Zapier" required />
              </label>
              <label className="admin-field">
                <span>API address</span>
                <input value={form.baseUrl} onChange={(event) => setForm({ ...form, baseUrl: event.target.value })} placeholder="https://api.example.com/v1" required />
              </label>
            </div>
            <div className="admin-field-row">
              <label className="admin-field">
                <span>How it signs in</span>
                <select value={form.authType} onChange={(event) => setForm({ ...form, authType: event.target.value })}>
                  {data.authTypes.map((type) => (
                    <option key={type} value={type}>
                      {AUTH_LABELS[type] || type}
                    </option>
                  ))}
                </select>
              </label>
              {['header', 'query'].includes(form.authType) ? (
                <label className="admin-field">
                  <span>{form.authType === 'header' ? 'Header name' : 'Setting name'}</span>
                  <input value={form.headerName} onChange={(event) => setForm({ ...form, headerName: event.target.value })} placeholder={form.authType === 'header' ? 'X-API-Key' : 'api_key'} />
                </label>
              ) : null}
            </div>
            {form.authType !== 'none' ? (
              <div className="admin-field-row">
                {form.authType === 'basic' ? (
                  <label className="admin-field">
                    <span>Username</span>
                    <input value={form.secretUser} autoComplete="off" onChange={(event) => setForm({ ...form, secretUser: event.target.value })} placeholder={form.hasSecret ? 'Saved. Leave blank to keep it.' : ''} />
                  </label>
                ) : null}
                <label className="admin-field">
                  <span>{form.authType === 'basic' ? 'Password' : form.authType === 'bearer' ? 'Token' : 'API key'}</span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={form.secret}
                    onChange={(event) => setForm({ ...form, secret: event.target.value })}
                    placeholder={form.hasSecret ? `Saved (${form.secretHint}). Leave blank to keep it.` : 'Paste it here'}
                  />
                </label>
              </div>
            ) : null}
            <label className="admin-field">
              <span>Path to check the connection (optional)</span>
              <input value={form.testPath} onChange={(event) => setForm({ ...form, testPath: event.target.value })} placeholder="/me or /status" />
            </label>
            <fieldset className="connection-events">
              <legend>Send these events to it</legend>
              {Object.entries(data.events).map(([event, label]) => (
                <label key={event} className="admin-inline-check">
                  <input type="checkbox" checked={form.events.includes(event)} onChange={() => toggleEvent(event)} />
                  {label}
                </label>
              ))}
              {form.events.length ? (
                <label className="admin-field">
                  <span>Path events are posted to</span>
                  <input value={form.eventPath} onChange={(event) => setForm({ ...form, eventPath: event.target.value })} placeholder="/webhooks/steel-barrel (blank = the address itself)" />
                </label>
              ) : null}
            </fieldset>
            <div className="admin-field-row">
              <label className="admin-field">
                <span>Notes (optional)</span>
                <input value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="What it's for" />
              </label>
              <label className="admin-field">
                <span>Docs link (optional)</span>
                <input value={form.docsUrl} onChange={(event) => setForm({ ...form, docsUrl: event.target.value })} placeholder="https://..." />
              </label>
            </div>
            <label className="admin-inline-check">
              <input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} />
              On (send events to it)
            </label>
            <p className="admin-muted">Keys are encrypted on the server and never shown again; only owners can see or change connections.</p>
            <div className="admin-actions">
              <button type="submit" className="admin-button admin-button-primary" disabled={busy === 'save'}>
                {busy === 'save' ? 'Saving...' : 'Save connection'}
              </button>
              <button type="button" className="admin-button" onClick={() => setForm(null)}>
                Cancel
              </button>
              {form._id ? (
                <button type="button" className="admin-button admin-button-danger" onClick={() => remove(form)}>
                  Delete
                </button>
              ) : null}
            </div>
          </form>
        ) : null}

        {!data.connections.length && !form ? <p className="admin-muted">No API connections yet.</p> : null}
        <div className="admin-rows">
          {data.connections.map((connection) => (
            <article key={connection._id} className="admin-row admin-row-static connection-row">
              <span className="admin-row-main">
                <strong>{connection.name}</strong>
                <span className="admin-muted">
                  {connection.baseUrl} · {AUTH_LABELS[connection.authType]}
                  {connection.hasSecret ? ` ${connection.secretHint}` : ''}
                </span>
                {connection.description ? <span>{connection.description}</span> : null}
                <span className="admin-muted">
                  {connection.events?.length ? `Sends: ${connection.events.map((event) => data.events[event]).join(', ')}` : 'Sends no events'}
                </span>
                {connection.lastTest ? (
                  <span className={connection.lastTest.ok ? 'connection-good' : 'connection-bad'}>
                    Last check {when(connection.lastTest.at)}: {connection.lastTest.message}
                  </span>
                ) : null}
                {connection.deliveries?.length ? (
                  <span className={connection.deliveries[0].ok ? 'connection-good' : 'connection-bad'}>
                    Last event {when(connection.deliveries[0].at)}: {data.events[connection.deliveries[0].event] || connection.deliveries[0].event} ·{' '}
                    {connection.deliveries[0].ok ? `accepted (${connection.deliveries[0].status})` : connection.deliveries[0].error || `answered ${connection.deliveries[0].status}`}
                  </span>
                ) : null}
              </span>
              <span className="admin-row-side">
                <StatusPill ok={connection.active !== false}>{connection.active !== false ? 'On' : 'Off'}</StatusPill>
                <span className="admin-actions admin-actions-tight">
                  <button type="button" className="admin-button" onClick={() => testConnection(connection)} disabled={busy === `test-${connection._id}`}>
                    {busy === `test-${connection._id}` ? 'Checking...' : 'Check connection'}
                  </button>
                  {connection.events?.length ? (
                    <button type="button" className="admin-button" onClick={() => sendTestEvent(connection)} disabled={busy === `event-${connection._id}`}>
                      Send sample event
                    </button>
                  ) : null}
                  <button type="button" className="admin-button" onClick={() => startEdit(connection)}>
                    Edit
                  </button>
                </span>
              </span>
            </article>
          ))}
        </div>
      </section>

      <section className="admin-panel">
        <h2>Already built in</h2>
        <p className="admin-muted">These are set in the server settings file (server/.env), not here.</p>
        <div className="admin-rows">
          <article className="admin-row admin-row-static">
            <span className="admin-row-main">
              <strong>Stripe</strong>
              <span className="admin-muted">Card payments, payment links and subscriptions{built.stripe.connected ? ` · ${built.stripe.mode === 'live' ? 'live mode' : 'test mode'}` : ''}{built.stripe.connected && !built.stripe.webhook ? ' · webhook not set up yet' : ''}</span>
            </span>
            <StatusPill ok={built.stripe.connected}>{built.stripe.connected ? 'Connected' : 'Not set up'}</StatusPill>
          </article>
          <article className="admin-row admin-row-static">
            <span className="admin-row-main">
              <strong>SendGrid (email)</strong>
              <span className="admin-muted">Order confirmations, reminders and marketing email{built.sendgrid.from ? ` · from ${built.sendgrid.from}` : ''}</span>
            </span>
            <StatusPill ok={built.sendgrid.connected}>{built.sendgrid.connected ? 'Connected' : 'Not set up'}</StatusPill>
          </article>
          <article className="admin-row admin-row-static">
            <span className="admin-row-main">
              <strong>Twilio (texts)</strong>
              <span className="admin-muted">Order texts, reminders and marketing texts</span>
            </span>
            <StatusPill ok={built.twilio.connected}>{built.twilio.connected ? 'Connected' : 'Not set up'}</StatusPill>
          </article>
          <article className="admin-row admin-row-static">
            <span className="admin-row-main">
              <strong>Automatic sending</strong>
              <span className="admin-muted">
                {built.sending && built.database ? 'Emails and texts go out on their own.' : !built.database ? 'Off until the database (MongoDB) is connected.' : 'Off: set NOTIFICATIONS_ENABLED=true when you are ready.'}
              </span>
            </span>
            <StatusPill ok={built.sending && built.database}>{built.sending && built.database ? 'On' : 'Off'}</StatusPill>
          </article>
        </div>
      </section>
    </div>
  );
}

export default ConnectionsPanel;
