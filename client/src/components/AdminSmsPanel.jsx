import React, { useCallback, useEffect, useState } from 'react';

const KIND_LABELS = {
  sms: 'Order confirmation',
  'sms-reminder': 'Reminder',
  'sms-welcome': 'Opt-in confirmation',
  'sms-marketing': 'Marketing'
};

function formatTime(value) {
  return value
    ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value))
    : '';
}

function hourLabel(hour) {
  const suffix = hour >= 12 ? 'PM' : 'AM';
  return `${hour % 12 || 12} ${suffix}`;
}

// Texts tab: send mode, marketing campaigns (opted-in customers only) and the SMS log.
function AdminSmsPanel({ authHeaders }) {
  // The parent rebuilds authHeaders on every render; key effects on the token only.
  const authorization = authHeaders.Authorization || '';
  const [status, setStatus] = useState(null);
  const [log, setLog] = useState([]);
  const [form, setForm] = useState({ name: '', text: '' });
  const [preview, setPreview] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [statusResponse, logResponse] = await Promise.all([
        fetch('/api/admin/sms/status', { headers: { Authorization: authorization } }),
        fetch('/api/admin/sms/messages', { headers: { Authorization: authorization } })
      ]);
      const [statusPayload, logPayload] = await Promise.all([statusResponse.json(), logResponse.json()]);
      if (!statusResponse.ok || !logResponse.ok) throw new Error(statusPayload.error || logPayload.error || 'Unable to load texts.');
      setStatus(statusPayload);
      setLog(logPayload.messages || []);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [authorization]);

  useEffect(() => {
    load();
  }, [load]);

  const submit = async (confirm) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/admin/sms/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: authorization },
        body: JSON.stringify({ ...form, confirm })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Request failed.');
      if (confirm) {
        setNotice(`Queued ${payload.queued} text${payload.queued === 1 ? '' : 's'} for ${formatTime(payload.preview.sendAfter)}${payload.preview.mode === 'dry-run' ? ' (dry run: nothing will actually send)' : ''}.`);
        setPreview(null);
        setForm({ name: '', text: '' });
        load();
      } else {
        setPreview(payload.preview);
      }
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  };

  const handleChange = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setPreview(null);
  };

  return (
    <div className="admin-grid-two">
      <form className="admin-card admin-form-card" onSubmit={(event) => { event.preventDefault(); submit(false); }}>
        <h2>Text Campaign</h2>
        {status ? (
          <p className={status.mode === 'live' ? 'account-helper' : 'account-error'}>
            {status.mode === 'live'
              ? 'Live: texts will be sent through Twilio.'
              : `Dry run: texts are logged but not sent (${status.notificationsEnabled ? 'no database connected' : 'NOTIFICATIONS_ENABLED is off'}).`}
            {' '}{status.marketingAudience} opted-in subscriber{status.marketingAudience === 1 ? '' : 's'}. Quiet hours {hourLabel(status.quietHours.start)}–{hourLabel(status.quietHours.end)} ({status.timeZone}).
          </p>
        ) : null}
        <label>Campaign name<input name="name" value={form.name} onChange={handleChange} maxLength={120} required /></label>
        <label>
          Message ({form.text.length}/300)
          <textarea name="text" rows="4" value={form.text} onChange={handleChange} maxLength={300} required placeholder="Huckleberry swirl is back this weekend!" />
        </label>
        <p className="account-helper">Goes only to customers who opted in to marketing texts and haven’t replied STOP. “Steel Barrel Creamery:” and “Reply STOP to opt out.” are added automatically.</p>
        {error ? <p className="account-error">{error}</p> : null}
        {notice ? <p className="account-helper">{notice}</p> : null}
        {preview ? (
          <div className="admin-list-item">
            <strong>Preview</strong>
            <span>{preview.body}</span>
            <span>
              {preview.audience} recipient{preview.audience === 1 ? '' : 's'} • {preview.segments.count} segment{preview.segments.count === 1 ? '' : 's'} ({preview.segments.encoding}) • sends {formatTime(preview.sendAfter)}
            </span>
            <button type="button" className="button button-primary" disabled={busy || !preview.audience} onClick={() => submit(true)}>
              {preview.mode === 'live' ? `Send to ${preview.audience}` : `Queue dry run for ${preview.audience}`}
            </button>
          </div>
        ) : (
          <button type="submit" className="button button-primary" disabled={busy}>Preview</button>
        )}
      </form>
      <div className="admin-card">
        <h2>Text Log</h2>
        <button type="button" className="account-nav-button" onClick={load}>Refresh</button>
        <div className="admin-list">
          {log.length ? null : <p className="account-helper">No texts yet.</p>}
          {log.map((message) => (
            <article className="admin-list-item" key={message._id}>
              <strong>{KIND_LABELS[message.kind] || message.kind} • {message.status}{message.reason ? ` (${message.reason})` : ''}</strong>
              <span>{message.phone} • {message.status === 'queued' && message.sendAfter ? `scheduled ${formatTime(message.sendAfter)}` : formatTime(message.sentAt || message.createdAt)}</span>
              {message.body ? <span>{message.body}</span> : null}
              {message.error ? <span className="account-error">{message.error}</span> : null}
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}

export default AdminSmsPanel;
