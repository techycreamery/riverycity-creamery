import React, { useCallback, useEffect, useRef, useState } from 'react';
import TeamThread from './TeamThread';
import { Avatar } from './StaffPhoto';

// Team chat: one room for everyone, a direct message with each person, and the
// order/customer discussions you're part of.
function TeamChatPanel({ request, team, groups = [], me, focusThread, onOpenOrder, onOpenCustomer, onUnread }) {
  const [threads, setThreads] = useState([]);
  const [active, setActive] = useState(focusThread || 'team');
  const activeRef = useRef(active);
  activeRef.current = active;
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const payload = await request('/team/threads');
      // The conversation on screen counts as read.
      const list = (payload.threads || []).map((thread) => (thread.thread === activeRef.current ? { ...thread, unread: 0 } : thread));
      setThreads(list);
      onUnread?.(list.reduce((sum, thread) => sum + thread.unread, 0));
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request, onUnread]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 10000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (focusThread) setActive(focusThread);
  }, [focusThread]);

  const current = threads.find((thread) => thread.thread === active) || { thread: active, title: active === 'team' ? 'Team' : '', kind: active.split(':')[0] };
  const sections = [
    ['Channels', threads.filter((thread) => thread.kind === 'team')],
    ['Groups', threads.filter((thread) => thread.kind === 'group')],
    ['Direct messages', threads.filter((thread) => thread.kind === 'dm')],
    ['Orders and customers', threads.filter((thread) => thread.kind === 'order' || thread.kind === 'customer')]
  ];

  return (
    <div className="team-layout">
      <div className="admin-card team-sidebar">
        <h2>Team chat</h2>
        {sections.map(([label, list]) =>
          list.length ? (
            <div key={label} className="team-group">
              <span className="admin-nav-heading">{label}</span>
              {list.map((thread) => (
                <button
                  key={thread.thread}
                  type="button"
                  className={`team-thread-button${thread.thread === active ? ' is-active' : ''}`}
                  onClick={() => {
                    setActive(thread.thread);
                    const next = threads.map((entry) => (entry.thread === thread.thread ? { ...entry, unread: 0 } : entry));
                    setThreads(next);
                    onUnread?.(next.reduce((sum, entry) => sum + entry.unread, 0));
                  }}
                >
                  <span className="team-thread-name">
                    {thread.kind === 'dm' ? (
                      <Avatar name={thread.title} photoUrl={team.find((person) => person._id !== me && thread.thread.split(':').includes(person._id))?.photoUrl} size={22} />
                    ) : null}
                    {thread.kind === 'team' || thread.kind === 'group' ? '# ' : ''}
                    {thread.title}
                  </span>
                  {thread.unread ? <span className="admin-nav-count">{thread.unread}</span> : null}
                  {thread.last ? <span className="team-thread-last">{thread.last.authorName}: {thread.last.text}</span> : null}
                </button>
              ))}
            </div>
          ) : null
        )}
        {!team.filter((person) => person._id !== me).length ? (
          <p className="admin-muted">Add team members under Users to message them directly.</p>
        ) : null}
      </div>
      <div className="admin-card team-main">
        <div className="admin-panel-head">
          <h2 className="team-main-title">
            {current.kind === 'dm' ? <Avatar name={current.title} photoUrl={team.find((person) => person._id !== me && String(current.thread).split(':').includes(person._id))?.photoUrl} size={32} /> : null}
            {current.kind === 'team' ? '# Team' : current.kind === 'group' ? `# ${current.title}` : current.title}
          </h2>
          {current.kind === 'group' ? (
            <span className="admin-muted">
              {(groups.find((group) => group._id === current.groupId)?.memberIds || []).map((id) => team.find((person) => person._id === id)?.name).filter(Boolean).join(', ')}
            </span>
          ) : null}
          {current.kind === 'order' && current.orderId ? (
            <button type="button" className="admin-link-button" onClick={() => onOpenOrder(current.orderId)}>
              Open order
            </button>
          ) : null}
          {current.kind === 'customer' && current.customerEmail ? (
            <button type="button" className="admin-link-button" onClick={() => onOpenCustomer(current.customerEmail)}>
              Open customer
            </button>
          ) : null}
        </div>
        <TeamThread request={request} thread={active} team={team} groups={groups} me={me} onSent={load} placeholder={current.kind === 'dm' ? 'Write a message. Type @ to tag someone.' : 'Write a message. Type @ to tag someone or a whole group.'} />
        {error ? <p className="account-error">{error}</p> : null}
      </div>
    </div>
  );
}

export default TeamChatPanel;
