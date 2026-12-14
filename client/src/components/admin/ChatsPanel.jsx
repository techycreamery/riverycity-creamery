import React, { useCallback, useEffect, useState } from 'react';
import { shortDate } from './adminApi';

// Conversations from the "Find an order" help widget on the website.
function ChatsPanel({ request, onCompose, onOpenOrder, onRefreshOverview }) {
  const [chats, setChats] = useState([]);
  const [showResolved, setShowResolved] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setChats((await request('/chats')).chats || []);
      setError('');
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);

  useEffect(() => {
    load();
  }, [load]);

  const visible = chats.filter((chat) => showResolved || chat.status !== 'Resolved');
  const selected = chats.find((chat) => chat._id === selectedId);

  const update = async (changes) => {
    try {
      const { chat } = await request(`/chats/${selected._id}`, { method: 'PATCH', body: changes });
      setChats((current) => current.map((entry) => (entry._id === chat._id ? chat : entry)));
      onRefreshOverview && onRefreshOverview();
    } catch (updateError) {
      setError(updateError.message);
    }
  };

  return (
    <div className="admin-split">
      <div className="admin-card admin-split-list">
        <div className="admin-panel-head">
          <h2>Online chats</h2>
          <button type="button" className="admin-link-button" onClick={load}>
            Refresh
          </button>
        </div>
        <label className="admin-inline-check">
          <input type="checkbox" checked={showResolved} onChange={(event) => setShowResolved(event.target.checked)} /> Show resolved
        </label>
        {!visible.length ? <p className="admin-muted">No chats yet. Conversations from the website's "Find an order" helper appear here.</p> : null}
        <div className="admin-rows">
          {visible.map((chat) => (
            <button key={chat._id} type="button" className={`admin-row${chat._id === selectedId ? ' is-selected' : ''}`} onClick={() => setSelectedId(chat._id)}>
              <span className="admin-row-main">
                <strong>{chat.email || chat.phone || (chat.reference ? `Order #${chat.reference}` : 'Visitor')}</strong>
                <span>{chat.lastCustomerMessage || 'No message'}</span>
              </span>
              <span className="admin-row-side">
                <span className={`admin-pill admin-pill-${chat.status === 'Resolved' ? 'completed' : 'pending'}`}>{chat.status || 'Open'}</span>
                <span>{shortDate(chat.updatedAt)}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="admin-card admin-split-detail">
        {!selected ? (
          <p className="admin-muted">Choose a chat to read it.</p>
        ) : (
          <>
            <div className="admin-panel-head">
              <div>
                <h2>{selected.email || selected.phone || 'Website visitor'}</h2>
                <p className="admin-muted">
                  Started {shortDate(selected.createdAt)}
                  {selected.reference ? ` · Order #${selected.reference}` : ''}
                </p>
              </div>
            </div>
            <div className="admin-transcript">
              {(selected.messages || []).map((message, index) => (
                <p key={index} className={message.sender === 'customer' ? 'from-customer' : 'from-assistant'}>
                  <span>{message.sender === 'customer' ? 'Customer' : 'Helper'}</span>
                  {message.text}
                </p>
              ))}
            </div>
            <div className="admin-actions">
              {selected.email || selected.phone ? (
                <button
                  type="button"
                  className="admin-button admin-button-primary"
                  onClick={() =>
                    onCompose({
                      title: 'Reply to chat',
                      to: { name: '', email: selected.email || '', phone: selected.phone || '' },
                      subject: 'Your question for Steel Barrel Creamery',
                      body: 'Hi, thanks for reaching out on our website. ',
                      orderId: selected.orderId || ''
                    })
                  }
                >
                  Reply by email or text
                </button>
              ) : (
                <p className="admin-muted">The visitor didn't leave an email or phone number.</p>
              )}
              {selected.orderId ? (
                <button type="button" className="admin-button" onClick={() => onOpenOrder(selected.orderId)}>
                  Open order
                </button>
              ) : null}
              <button type="button" className="admin-button" onClick={() => update({ status: selected.status === 'Resolved' ? 'Open' : 'Resolved' })}>
                {selected.status === 'Resolved' ? 'Reopen' : 'Mark resolved'}
              </button>
            </div>
          </>
        )}
        {error ? <p className="account-error">{error}</p> : null}
      </div>
    </div>
  );
}

export default ChatsPanel;
