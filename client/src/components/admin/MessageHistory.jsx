import React, { useState } from 'react';

// Emails and texts sent to a customer or about an order, with a Resend button.
// With automatic sending on, a resend goes out right away; otherwise it opens
// ready-written to send from your own Mail or Messages app.
const when = (value) => (value ? new Date(value).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

function MessageHistory({ request, onCompose, entries, onChanged, empty = 'Nothing sent yet.' }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [open, setOpen] = useState('');

  const resend = async (entry) => {
    setError('');
    setNote('');
    setBusyId(entry.id);
    try {
      const result = await request('/messages/resend', { method: 'POST', body: { source: entry.source, id: entry.id } });
      if (result.sent) {
        setNote(`${entry.label} resent: ${result.status}.`);
        onChanged && onChanged();
      } else {
        onCompose({ ...result.draft, title: `Resend ${entry.label.toLowerCase()}`, onSent: onChanged });
      }
    } catch (resendError) {
      setError(resendError.message);
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="message-history">
      {note ? <p className="admin-success">{note}</p> : null}
      {error ? <p className="account-error">{error}</p> : null}
      {!entries ? <p className="admin-muted">Loading...</p> : !entries.length ? <p className="admin-muted">{empty}</p> : null}
      <div className="admin-rows">
        {(entries || []).map((entry) => (
          <article key={`${entry.source}-${entry.id}`} className="admin-row admin-row-static message-history-row">
            <span className="admin-row-main">
              <strong>
                {entry.channel === 'Text' ? 'Text' : 'Email'} · {entry.label}
                {entry.subject ? ` · ${entry.subject}` : ''}
              </strong>
              <span className="admin-muted">
                {when(entry.at)}
                {entry.to ? ` · to ${entry.to}` : ''}
                {entry.by ? ` · ${entry.by}` : ''}
              </span>
              {entry.body ? (
                <button type="button" className="admin-link-button message-history-toggle" onClick={() => setOpen(open === entry.id ? '' : entry.id)}>
                  {open === entry.id ? 'Hide message' : 'Show message'}
                </button>
              ) : null}
              {open === entry.id ? <span className="admin-message-body">{entry.body}</span> : null}
            </span>
            <span className="admin-row-side">
              <span className={`admin-pill${entry.failed ? ' admin-pill-awaiting-payment' : entry.status.startsWith('Delivered') ? ' admin-pill-ready' : ''}`}>{entry.status}</span>
              {entry.resendable ? (
                <button type="button" className="admin-button" onClick={() => resend(entry)} disabled={busyId === entry.id}>
                  {busyId === entry.id ? 'Resending...' : 'Resend'}
                </button>
              ) : null}
            </span>
          </article>
        ))}
      </div>
    </div>
  );
}

export default MessageHistory;
