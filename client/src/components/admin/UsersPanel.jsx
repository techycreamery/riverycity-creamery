import React, { useState } from 'react';
import { shortDate } from './adminApi';

const ROLE_HELP = {
  owner: 'Everything, including adding users',
  manager: 'Everything except users',
  staff: 'Orders, chats, tasks and messages'
};

function UsersPanel({ request, users, groups = [], currentUser, onChanged, onCompose }) {
  const [form, setForm] = useState({ name: '', email: '', role: 'staff' });
  const [error, setError] = useState('');

  const sendSetup = (payload) =>
    onCompose({ title: 'Send login link', to: { name: payload.user.name, email: payload.user.email, phone: '' }, subject: payload.message.subject, body: payload.message.body, link: payload.link, kind: 'invite' });

  const invite = async (event) => {
    event.preventDefault();
    setError('');
    try {
      const payload = await request('/users', { method: 'POST', body: form });
      setForm({ name: '', email: '', role: 'staff' });
      onChanged();
      sendSetup(payload);
    } catch (inviteError) {
      setError(inviteError.message);
    }
  };

  const update = async (user, changes) => {
    setError('');
    try {
      await request(`/users/${user._id}`, { method: 'PATCH', body: changes });
      onChanged();
    } catch (updateError) {
      setError(updateError.message);
    }
  };

  const newLink = async (user) => {
    setError('');
    try {
      sendSetup(await request(`/users/${user._id}/setup-link`, { method: 'POST' }));
      onChanged();
    } catch (linkError) {
      setError(linkError.message);
    }
  };

  return (
    <div className="admin-grid-two">
      <form className="admin-card admin-form-card" onSubmit={invite}>
        <h2>Add a user</h2>
        <label>
          Name
          <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required />
        </label>
        <label>
          Email
          <input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} required />
        </label>
        <label>
          Role
          <select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>
            {Object.keys(ROLE_HELP).map((role) => (
              <option key={role} value={role}>
                {role[0].toUpperCase() + role.slice(1)}: {ROLE_HELP[role]}
              </option>
            ))}
          </select>
        </label>
        <p className="admin-muted">They get a one-time link (good for 7 days) to choose their own password.</p>
        <button type="submit" className="button button-primary">
          Add User
        </button>
        {error ? <p className="account-error">{error}</p> : null}
      </form>
      <div className="admin-card">
        <h2>Users</h2>
        <div className="admin-rows">
          {users.map((user) => (
            <article key={user._id} className={`admin-row admin-row-static${user.active ? '' : ' is-muted'}`}>
              <span className="admin-row-main">
                <strong>
                  {user.name}
                  {user._id === currentUser?.id ? ' (you)' : ''}
                </strong>
                <span>{user.email}</span>
                <span className="admin-muted">
                  {!user.active ? 'Turned off' : user.invitePending ? 'Hasn\'t set a password yet' : user.lastLoginAt ? `Last login ${shortDate(user.lastLoginAt)}` : 'Active'}
                </span>
                {groups.some((group) => group.memberIds.includes(user._id)) ? (
                  <span className="admin-muted">Groups: {groups.filter((group) => group.memberIds.includes(user._id)).map((group) => group.name).join(', ')}</span>
                ) : null}
              </span>
              <span className="admin-row-side">
                <select value={user.role} onChange={(event) => update(user, { role: event.target.value })} aria-label={`Role for ${user.name}`}>
                  {Object.keys(ROLE_HELP).map((role) => (
                    <option key={role} value={role}>
                      {role[0].toUpperCase() + role.slice(1)}
                    </option>
                  ))}
                </select>
                <button type="button" className="admin-link-button" onClick={() => newLink(user)}>
                  {user.invitePending ? 'Resend login link' : 'Send password reset link'}
                </button>
                {user._id !== currentUser?.id ? (
                  <button type="button" className="admin-link-button" onClick={() => update(user, { active: !user.active })}>
                    {user.active ? 'Turn off' : 'Turn back on'}
                  </button>
                ) : null}
              </span>
            </article>
          ))}
        </div>
        <p className="admin-muted">The login in the server settings (ADMIN_EMAIL) also works as an owner, so you can't get locked out.</p>
      </div>
    </div>
  );
}

export default UsersPanel;
