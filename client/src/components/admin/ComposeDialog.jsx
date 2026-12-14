import React, { useEffect, useState } from 'react';
import { copyText } from './adminApi';
import { manualEmail } from '../../lib/manualEmail';

// Write an email or text to a customer. Until automatic sending is switched on,
// "Send" opens it ready-written in your own Mail or Messages app; it's also saved
// to the Messages log (and the order's history).
function ComposeDialog({ draft, request, onClose, onSent }) {
  const to = draft?.to || {};
  const canEmail = Boolean(to.email);
  const canText = Boolean(String(to.phone || '').replace(/\D/g, ''));
  const [channel, setChannel] = useState('Email');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!draft) return;
    setChannel(draft.channel || (canEmail ? 'Email' : 'Text'));
    setSubject(draft.subject || '');
    setBody(draft.body || '');
    setStatus('');
    setError('');
  }, [draft, canEmail]);

  if (!draft) return null;

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await request('/messages', {
        method: 'POST',
        body: { to, channel, subject, body, orderId: draft.orderId || '', kind: draft.kind || 'message' }
      });
      if (result.composeUrl) {
        window.location.href = result.composeUrl;
        setStatus(channel === 'Text' ? 'Opened in Messages. Tap send there.' : 'Opened in Mail. Press send there.');
      } else {
        setStatus('Sent.');
      }
      onSent && onSent(result.message);
    } catch (sendError) {
      setError(sendError.message);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    setStatus((await copyText(channel === 'Email' ? manualEmail(body) : body)) ? 'Message copied.' : 'Could not copy. Select the text and copy it.');
  };

  return (
    <div className="admin-dialog-backdrop" role="presentation" onClick={onClose}>
      <div className="admin-dialog" role="dialog" aria-modal="true" aria-label="Message customer" onClick={(event) => event.stopPropagation()}>
        <div className="admin-dialog-head">
          <h2>{draft.title || 'Message customer'}</h2>
          <button type="button" className="admin-link-button" onClick={onClose}>
            Close
          </button>
        </div>
        <p className="admin-muted">
          To {to.name || 'customer'} · {channel === 'Text' ? to.phone || 'no phone' : to.email || 'no email'}
        </p>
        <div className="admin-segmented" role="group" aria-label="Send by">
          <button type="button" className={channel === 'Email' ? 'is-active' : ''} disabled={!canEmail} onClick={() => setChannel('Email')}>
            Email
          </button>
          <button type="button" className={channel === 'Text' ? 'is-active' : ''} disabled={!canText} onClick={() => setChannel('Text')}>
            Text
          </button>
        </div>
        {channel === 'Email' ? (
          <label className="admin-field">
            Subject
            <input value={subject} onChange={(event) => setSubject(event.target.value)} />
          </label>
        ) : null}
        <label className="admin-field">
          Message
          <textarea rows={7} value={body} onChange={(event) => setBody(event.target.value)} />
          {channel === 'Email' && <span className="admin-muted">An unsubscribe footer is added automatically.</span>}
        </label>
        {draft.link ? (
          <p className="admin-muted admin-break">
            Link: <a href={draft.link} target="_blank" rel="noreferrer">{draft.link}</a>
          </p>
        ) : null}
        <div className="admin-actions">
          <button type="button" className="admin-button admin-button-primary" disabled={busy || !body.trim() || (channel === 'Email' ? !canEmail : !canText)} onClick={send}>
            {channel === 'Text' ? 'Open in Messages' : 'Open in Mail'}
          </button>
          <button type="button" className="admin-button" onClick={copy}>
            Copy message
          </button>
          {draft.link ? (
            <button type="button" className="admin-button" onClick={async () => setStatus((await copyText(draft.link)) ? 'Link copied.' : 'Could not copy the link.')}>
              Copy link
            </button>
          ) : null}
        </div>
        {status ? <p className="admin-success">{status}</p> : null}
        {error ? <p className="account-error">{error}</p> : null}
      </div>
    </div>
  );
}

export default ComposeDialog;
