import React, { useCallback, useEffect, useState } from 'react';
import { shortDate } from './adminApi';

const KIND_LABELS = { 'payment-link': 'Payment link', 'schedule-link': 'Scheduling link', 'reset-link': 'Password reset', invite: 'Staff invite', message: 'Message' };

// Everything sent (or opened in your Mail/Messages app) to customers.
function MessagesPanel({ request, onOpenOrder, refreshKey }) {
  const [messages, setMessages] = useState([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setMessages((await request('/messages')).messages || []);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  return (
    <div className="admin-card">
      <div className="admin-panel-head">
        <h2>Sent messages</h2>
        <button type="button" className="admin-link-button" onClick={load}>
          Refresh
        </button>
      </div>
      <p className="admin-muted">
        Email and texting aren't switched on yet, so messages open in your own Mail or Messages app to send. Each one is logged here.
      </p>
      {!messages.length ? <p className="admin-muted">No messages yet.</p> : null}
      <div className="admin-rows">
        {messages.map((message) => (
          <article key={message._id} className="admin-row admin-row-static">
            <span className="admin-row-main">
              <strong>
                {KIND_LABELS[message.kind] || 'Message'} to {message.to?.name || message.to?.email || message.to?.phone}
              </strong>
              <span>
                {message.channel} · {message.channel === 'Text' ? message.to?.phone : message.to?.email}
                {message.subject ? ` · ${message.subject}` : ''}
              </span>
              <span className="admin-message-body">{message.body}</span>
            </span>
            <span className="admin-row-side">
              <span className={`admin-pill${message.failed ? ' admin-pill-awaiting-payment' : String(message.status).startsWith('Delivered') ? ' admin-pill-ready' : ''}`}>{message.status}</span>
              <span>
                {shortDate(message.createdAt)} · {message.sentBy}
              </span>
              {message.orderId ? (
                <button type="button" className="admin-link-button" onClick={() => onOpenOrder(message.orderId)}>
                  Open order
                </button>
              ) : null}
            </span>
          </article>
        ))}
      </div>
      {error ? <p className="account-error">{error}</p> : null}
    </div>
  );
}

export default MessagesPanel;
