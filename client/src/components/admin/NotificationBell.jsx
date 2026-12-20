import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Avatar } from './StaffPhoto';

const ago = (value) => {
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};
const ICONS = { task: '✓', mention: '@', message: '✉', trigger: '⚡', rule: '◆', info: '•' };

// The bell in the back office's top bar: your notifications, newest first.
// Checks for new ones every 20 seconds; can also show a desktop notification.
function NotificationBell({ request, onOpen, team = [] }) {
  // The person a notification is from (a message, a mention, a task they gave you), for their photo.
  const fromPerson = (entry) => (entry.fromId ? team.find((person) => person._id === entry.fromId) : null);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const seen = useRef(null);
  const wrapRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const payload = await request('/notifications');
      const list = payload.notifications || [];
      setItems(list);
      setUnread(payload.unread || 0);
      // Desktop alerts for new ones, if the browser allows them.
      if (seen.current && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        list.filter((entry) => !entry.read && !seen.current.has(entry._id) && entry.popup !== false && !entry.silenced).slice(0, 3).forEach((entry) => {
          const photo = fromPerson(entry)?.photoUrl;
          const alert = new Notification(entry.title, { body: entry.body || '', tag: entry._id, ...(photo ? { icon: new URL(photo, window.location.origin).href } : {}) });
          alert.onclick = () => {
            window.focus();
            onOpen(entry.link);
          };
        });
      }
      seen.current = new Set(list.map((entry) => entry._id));
    } catch {
      // keep the last list
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, onOpen]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 20000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const markRead = async (ids) => {
    await request('/notifications/read', { method: 'POST', body: ids ? { ids } : {} });
    load();
  };

  const choose = (entry) => {
    if (!entry.read) markRead([entry._id]);
    setOpen(false);
    onOpen(entry.link);
  };

  const canAskDesktop = typeof Notification !== 'undefined' && Notification.permission === 'default';

  return (
    <div className="notify-wrap" ref={wrapRef}>
      <button type="button" className="notify-bell" onClick={() => setOpen((value) => !value)} aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} aria-expanded={open}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path d="M12 22a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 22Zm7-6V11a7 7 0 0 0-5.5-6.84V3.5a1.5 1.5 0 0 0-3 0v.66A7 7 0 0 0 5 11v5l-2 2v1h18v-1Z" fill="currentColor" />
        </svg>
        {unread ? <span className="notify-count">{unread > 99 ? '99+' : unread}</span> : null}
      </button>
      {open ? (
        <div className="notify-panel" role="dialog" aria-label="Notifications">
          <div className="notify-head">
            <strong>Notifications</strong>
            {unread ? (
              <button type="button" className="admin-link-button" onClick={() => markRead(null)}>
                Mark all read
              </button>
            ) : null}
          </div>
          {canAskDesktop ? (
            <button type="button" className="notify-desktop" onClick={() => Notification.requestPermission().then(load)}>
              Turn on desktop alerts
            </button>
          ) : null}
          {!items.length ? <p className="admin-muted notify-empty">You're all caught up.</p> : null}
          <button type="button" className="notify-settings-link" onClick={() => { setOpen(false); onOpen({ tab: 'Notifications' }); }}>
            Notification settings and silence
          </button>
          <ul>
            {items.map((entry) => (
              <li key={entry._id}>
                <button type="button" className={`notify-item${entry.read ? '' : ' is-unread'}`} onClick={() => choose(entry)}>
                  {fromPerson(entry) ? (
                    <Avatar className="notify-avatar" name={fromPerson(entry).name} photoUrl={fromPerson(entry).photoUrl} size={30} />
                  ) : (
                    <span className="notify-icon" aria-hidden="true">
                      {ICONS[entry.type] || '•'}
                    </span>
                  )}
                  <span className="notify-text">
                    <strong>{entry.title}</strong>
                    {entry.body ? <span>{entry.body}</span> : null}
                    <span className="notify-time">{ago(entry.createdAt)}{entry.silenced ? ' · silenced' : ''}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export default NotificationBell;
