import React, { useCallback, useEffect, useState } from 'react';
import { shortDate } from './adminApi';

// Marketing → Campaigns: the automatic "How was your order?" message. After an
// order is completed, the customer gets a link to rate it (no sign-in needed).

const STATUS = { queued: 'Waiting', sending: 'Sending', accepted: 'Sent', delivered: 'Delivered', 'dry-run': 'Not sent (sending is off)', suppressed: 'Skipped', failed: 'Failed' };
const REASONS = { 'already-rated': 'already rated', 'no-consent': 'no consent', 'order-unavailable': 'order not completed', expired: 'too late', 'phone-opted-out': 'texted STOP', 'test-payment': 'test order', 'order-cancelled': 'cancelled' };

function RatingRequestsCard({ request }) {
  const [form, setForm] = useState(null);
  const [preview, setPreview] = useState(null);
  const [recent, setRecent] = useState([]);
  const [live, setLive] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [days, setDays] = useState('14');

  const load = useCallback(async () => {
    try {
      const payload = await request('/rating-requests');
      setForm({ ...payload.settings, delayHours: String(payload.settings.delayHours) });
      setPreview(payload.preview);
      setRecent(payload.recent || []);
      setLive(payload.live);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);
  useEffect(() => {
    load();
  }, [load]);

  if (!form) return error ? <p className="account-error">{error}</p> : null;
  const set = (name, value) => setForm((current) => ({ ...current, [name]: value }));

  const save = async (event) => {
    event.preventDefault();
    setError('');
    setNote('');
    try {
      const payload = await request('/rating-requests', { method: 'PUT', body: { ...form, delayHours: Number(form.delayHours) } });
      setForm({ ...payload.settings, delayHours: String(payload.settings.delayHours) });
      setPreview(payload.preview);
      setNote(payload.settings.enabled ? 'Saved. Completed orders will be asked to rate.' : 'Saved. It is off, so nothing will be sent.');
    } catch (saveError) {
      setError(saveError.message);
    }
  };

  const askRecent = async () => {
    if (!window.confirm(`Ask customers whose orders were completed in the last ${days} days (and weren't asked yet) to rate them now?`)) return;
    setError('');
    try {
      const payload = await request('/rating-requests/ask-recent', { method: 'POST', body: { days: Number(days) } });
      setRecent(payload.recent || []);
      setNote(payload.orders ? `Queued for ${payload.orders} order${payload.orders === 1 ? '' : 's'}.` : 'No completed orders left to ask in that time.');
    } catch (askError) {
      setError(askError.message);
    }
  };

  return (
    <form className="admin-card admin-form-card rating-requests" onSubmit={save}>
      <div className="admin-panel-head">
        <h2>Ask for ratings</h2>
        <span className={`admin-pill ${form.enabled ? 'admin-pill-completed' : 'admin-pill-cancelled'}`}>{form.enabled ? 'On' : 'Off'}</span>
      </div>
      <p className="admin-muted">
        After an order is completed, send a link to rate each flavor. The link opens their order on the website. No sign-in needed. If a rewards plan pays for ratings, the message says so.
        {live ? '' : ' Sending is switched off on the server right now, so messages are recorded but not sent.'}
      </p>
      <label className="admin-inline-check">
        <input type="checkbox" checked={form.enabled} onChange={(event) => set('enabled', event.target.checked)} /> Send automatically after each completed order
      </label>
      <div className="admin-field-row">
        <label>
          Wait
          <select value={form.delayHours} onChange={(event) => set('delayHours', event.target.value)}>
            {[['1', '1 hour'], ['3', '3 hours'], ['12', '12 hours'], ['24', '1 day'], ['48', '2 days'], ['72', '3 days'], ['168', '1 week']].map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label className="admin-inline-check">
          <input type="checkbox" checked={form.email} onChange={(event) => set('email', event.target.checked)} /> Email
        </label>
        <label className="admin-inline-check">
          <input type="checkbox" checked={form.sms} onChange={(event) => set('sms', event.target.checked)} /> Text (only to people who said yes to order texts)
        </label>
      </div>
      <label>
        Email subject
        <input value={form.emailSubject} onChange={(event) => set('emailSubject', event.target.value)} />
      </label>
      <label>
        Email
        <textarea rows={6} value={form.emailText} onChange={(event) => set('emailText', event.target.value)} />
      </label>
      <label>
        Text message
        <textarea rows={2} value={form.smsText} onChange={(event) => set('smsText', event.target.value)} />
      </label>
      <p className="admin-muted">Fill-ins: {'{first}'} first name, {'{order}'} order number, {'{link}'} the rating link, {'{reward}'} what rating earns (blank if nothing).</p>
      {preview ? (
        <details className="rating-requests-preview">
          <summary>Preview (latest completed order)</summary>
          <strong>{preview.subject}</strong>
          <pre>{preview.email}</pre>
          {form.sms ? <pre>{preview.sms} Reply STOP to opt out.</pre> : null}
        </details>
      ) : null}
      <div className="admin-actions">
        <button type="submit" className="admin-button admin-button-primary">Save</button>
        <span className="rating-requests-recent-ask">
          <select value={days} onChange={(event) => setDays(event.target.value)} aria-label="How far back">
            {['3', '7', '14', '30'].map((value) => <option key={value} value={value}>Last {value} days</option>)}
          </select>
          <button type="button" className="admin-button" onClick={askRecent}>Ask recent orders now</button>
        </span>
      </div>
      {note ? <p className="admin-success">{note}</p> : null}
      {error ? <p className="account-error">{error}</p> : null}
      {recent.length ? (
        <details className="rating-requests-log">
          <summary>Recent asks ({recent.length})</summary>
          <ul className="admin-history">
            {recent.map((entry, index) => (
              <li key={index}>
                <span>{shortDate(entry.sentAt || entry.sendAfter)}</span> #{entry.orderRef} · {entry.kind} to {entry.to} · {STATUS[entry.status] || entry.status}
                {entry.reason ? ` (${REASONS[entry.reason] || entry.reason})` : ''}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </form>
  );
}

export default RatingRequestsCard;
