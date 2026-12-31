import React, { useCallback, useEffect, useState } from 'react';
import PaneDivider from './PaneDivider';
import { shortDate } from './adminApi';

// Conversations from the "Find an order" help widget on the website.
// stores: the stores this person can see ({ key, id, name }); with more than one,
// each chat says which store it's for and can be handed to another.
function ChatsPanel({ request, onCompose, onOpenOrder, onRefreshOverview, stores = [] }) {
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

  const storeName = (id) => stores.find((store) => store.id === id)?.name || '';
  const visible = chats.filter((chat) => showResolved || chat.status !== 'Resolved');
  const selected = chats.find((chat) => chat._id === selectedId);

  const update = async (changes) => {
    try {
      const { chat } = await request(`/chats/${selected._id}`, { method: 'PATCH', body: changes });
      if (changes.storeId) {
        // Moved: it may now belong to a store outside the one being looked at.
        await load();
      } else setChats((current) => current.map((entry) => (entry._id === chat._id ? { ...entry, ...chat } : entry)));
      onRefreshOverview && onRefreshOverview();
    } catch (updateError) {
      setError(updateError.message);
    }
  };

  return (
    <div className={`admin-split${!selected && !error ? ' is-single' : ''}`}>
      <div className="admin-card admin-split-list">
        <div className="admin-panel-head">
          <h2>Website chats</h2>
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
                {stores.length > 1 && storeName(chat.storeId) ? <span className="admin-store-tag">{storeName(chat.storeId)}</span> : null}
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
        <PaneDivider name="chats" />
        {!selected ? null : (
          <>
            <div className="admin-panel-head">
              <div>
                <h2>{selected.email || selected.phone || 'Website visitor'}</h2>
                <p className="admin-muted">
                  Started {shortDate(selected.createdAt)}
                  {selected.reference ? ` · Order #${selected.reference}` : ''}
                </p>
              </div>
              {stores.length > 1 ? (
                <label className="admin-assignment-row">
                  <span className="admin-muted">Store</span>
                  <select value={selected.storeId || ''} onChange={(event) => update({ storeId: event.target.value })} aria-label="Store this chat is for">
                    {stores.map((store) => (
                      <option key={store.id} value={store.id}>{store.name}</option>
                    ))}
                  </select>
                </label>
              ) : null}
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
