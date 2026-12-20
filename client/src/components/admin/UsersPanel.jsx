import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { shortDate } from './adminApi';
import { Avatar, PhotoEditor } from './StaffPhoto';

// Permission checkboxes, grouped by area. locked: show only (the Owner role).
function PermissionList({ permissions, chosen, onToggle, locked = false, inherited = [] }) {
  const areas = useMemo(() => [...new Set(permissions.map((entry) => entry.area))], [permissions]);
  return (
    <div className="permission-list">
      {areas.map((area) => (
        <fieldset key={area} className="permission-area">
          <legend>{area}</legend>
          {permissions
            .filter((entry) => entry.area === area)
            .map((entry) => {
              const fromRole = inherited.includes(entry.key);
              return (
                <label key={entry.key} className={`permission-item${fromRole ? ' is-inherited' : ''}`}>
                  <input type="checkbox" checked={locked || fromRole || chosen.includes(entry.key)} disabled={locked || fromRole} onChange={() => onToggle(entry.key)} />
                  <span>
                    {entry.label}
                    {fromRole ? <span className="admin-muted"> · from their role</span> : null}
                  </span>
                </label>
              );
            })}
        </fieldset>
      ))}
    </div>
  );
}

function RoleEditor({ role, permissions, request, onSaved, onClose }) {
  const [form, setForm] = useState({ name: role?.name || '', description: role?.description || '', permissions: role?.permissions || [] });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const toggle = (key) => setForm((current) => ({ ...current, permissions: current.permissions.includes(key) ? current.permissions.filter((entry) => entry !== key) : [...current.permissions, key] }));

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = role?._id ? await request(`/roles/${role._id}`, { method: 'PATCH', body: form }) : await request('/roles', { method: 'POST', body: form });
      onSaved(payload.roles);
      onClose();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="role-editor" onSubmit={save}>
      <div className="role-editor-fields">
        <label>
          Role name
          <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} disabled={role?.locked} required maxLength={40} />
        </label>
        <label>
          What it's for
          <input value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} disabled={role?.locked} maxLength={160} placeholder="e.g. Runs the kitchen" />
        </label>
      </div>
      <PermissionList permissions={permissions} chosen={form.permissions} onToggle={toggle} locked={role?.locked} />
      {error ? <p className="account-error">{error}</p> : null}
      <div className="role-editor-actions">
        {!role?.locked ? (
          <button type="submit" className="button button-primary" disabled={saving}>
            {saving ? 'Saving…' : role?._id ? 'Save Role' : 'Add Role'}
          </button>
        ) : null}
        <button type="button" className="button button-secondary" onClick={onClose}>
          {role?.locked ? 'Close' : 'Cancel'}
        </button>
      </div>
    </form>
  );
}

function UsersPanel({ request, authHeaders, users: startUsers, groups = [], currentUser, onChanged, onCompose }) {
  const [users, setUsers] = useState(startUsers || []);
  const [roles, setRoles] = useState([]);
  const [permissions, setPermissions] = useState([]);
  const [territories, setTerritories] = useState([]);
  const [view, setView] = useState('users');
  const [form, setForm] = useState({ name: '', email: '', role: 'staff' });
  const [error, setError] = useState('');
  const [editingRole, setEditingRole] = useState(null);
  const [openUser, setOpenUser] = useState('');
  const isOwner = currentUser?.role === 'owner';

  const load = useCallback(async () => {
    try {
      const payload = await request('/users');
      setUsers(payload.users || []);
      setRoles(payload.roles || []);
      setPermissions(payload.permissions || []);
      setTerritories(payload.territories || []);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);

  useEffect(() => {
    load();
  }, [load]);

  const changed = () => {
    load();
    onChanged();
  };

  const sendSetup = (payload) =>
    onCompose({ title: 'Send login link', to: { name: payload.user.name, email: payload.user.email, phone: '' }, subject: payload.message.subject, body: payload.message.body, link: payload.link, kind: 'invite' });

  const invite = async (event) => {
    event.preventDefault();
    setError('');
    try {
      const payload = await request('/users', { method: 'POST', body: form });
      setForm({ name: '', email: '', role: 'staff' });
      changed();
      sendSetup(payload);
    } catch (inviteError) {
      setError(inviteError.message);
    }
  };

  const update = async (user, changes) => {
    setError('');
    try {
      await request(`/users/${user._id}`, { method: 'PATCH', body: changes });
      changed();
    } catch (updateError) {
      setError(updateError.message);
    }
  };

  const newLink = async (user) => {
    setError('');
    try {
      sendSetup(await request(`/users/${user._id}/setup-link`, { method: 'POST' }));
      changed();
    } catch (linkError) {
      setError(linkError.message);
    }
  };

  const removeRole = async (role) => {
    if (!window.confirm(`Delete the ${role.name} role?`)) return;
    setError('');
    try {
      setRoles((await request(`/roles/${role._id}`, { method: 'DELETE' })).roles);
    } catch (removeError) {
      setError(removeError.message);
    }
  };

  // Owners can be made only by owners.
  const choosable = roles.filter((role) => role._id !== 'owner' || isOwner);
  const usersIn = (roleId) => users.filter((user) => user.role === roleId && user.active);

  return (
    <div className="users-panel">
      <div className="admin-segmented" role="tablist" aria-label="Users or roles">
        <button type="button" role="tab" aria-selected={view === 'users'} className={view === 'users' ? 'is-active' : ''} onClick={() => setView('users')}>
          Users
        </button>
        <button type="button" role="tab" aria-selected={view === 'roles'} className={view === 'roles' ? 'is-active' : ''} onClick={() => setView('roles')}>
          Roles &amp; permissions
        </button>
      </div>
      {error ? <p className="account-error">{error}</p> : null}

      {view === 'roles' ? (
        <div className="admin-card">
          <div className="admin-card-heading">
            <h2>Roles</h2>
            {!editingRole ? (
              <button type="button" className="button button-primary" onClick={() => setEditingRole({})}>
                Add Role
              </button>
            ) : null}
          </div>
          <p className="admin-muted">A role is a set of permissions. Everyone with that role gets them; you can also give one person extras under Users.</p>
          {editingRole && !editingRole._id ? <RoleEditor role={null} permissions={permissions} request={request} onSaved={setRoles} onClose={() => setEditingRole(null)} /> : null}
          <div className="admin-rows">
            {roles.map((role) => (
              <article key={role._id} className="admin-row admin-row-static role-row">
                {editingRole?._id === role._id ? (
                  <RoleEditor role={role} permissions={permissions} request={request} onSaved={(next) => { setRoles(next); load(); }} onClose={() => setEditingRole(null)} />
                ) : (
                  <>
                    <span className="admin-row-main">
                      <strong>{role.name}</strong>
                      {role.description ? <span>{role.description}</span> : null}
                      <span className="admin-muted">
                        {role.locked ? 'Every permission' : `${role.permissions.length} of ${permissions.length} permissions`} · {usersIn(role._id).length} {usersIn(role._id).length === 1 ? 'person' : 'people'}
                      </span>
                    </span>
                    <span className="admin-row-side">
                      <button type="button" className="admin-link-button" onClick={() => setEditingRole(role)}>
                        {role.locked ? 'See permissions' : 'Edit'}
                      </button>
                      {!role.builtIn ? (
                        <button type="button" className="admin-link-button" onClick={() => removeRole(role)}>
                          Delete
                        </button>
                      ) : null}
                    </span>
                  </>
                )}
              </article>
            ))}
          </div>
        </div>
      ) : (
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
                {choosable.map((role) => (
                  <option key={role._id} value={role._id}>
                    {role.name}
                    {role.description ? `: ${role.description}` : ''}
                  </option>
                ))}
              </select>
            </label>
            <p className="admin-muted">They get a one-time link (good for 7 days) to choose their own password.</p>
            <button type="submit" className="button button-primary">
              Add User
            </button>
          </form>
          <div className="admin-card">
            <h2>Users</h2>
            <div className="admin-rows">
              {users.map((user) => {
                const role = roles.find((entry) => entry._id === user.role);
                const ownerRow = user.role === 'owner';
                const canChange = isOwner || !ownerRow;
                const extras = user.extraPermissions || [];
                return (
                  <article key={user._id} className={`admin-row admin-row-static user-row${user.active ? '' : ' is-muted'}`}>
                    <Avatar name={user.name} photoUrl={user.photoUrl} size={44} className="user-row-avatar" />
                    <span className="admin-row-main">
                      <strong>
                        {user.name}
                        {user._id === currentUser?.id ? ' (you)' : ''}
                      </strong>
                      <span>{user.email}</span>
                      <span className="admin-muted">
                        {!user.active ? 'Turned off' : user.invitePending ? "Hasn't set a password yet" : user.lastLoginAt ? `Last login ${shortDate(user.lastLoginAt)}` : 'Active'}
                      </span>
                      {(user.territoryIds || []).length ? <span className="admin-muted">Works in: {user.territoryIds.map((id) => territories.find((entry) => entry._id === id)?.name).filter(Boolean).join(', ')}</span> : null}
                      {extras.length ? <span className="admin-muted">Extra: {extras.map((key) => permissions.find((entry) => entry.key === key)?.label || key).join('; ')}</span> : null}
                      {groups.some((group) => group.memberIds.includes(user._id)) ? (
                        <span className="admin-muted">Groups: {groups.filter((group) => group.memberIds.includes(user._id)).map((group) => group.name).join(', ')}</span>
                      ) : null}
                    </span>
                    <span className="admin-row-side">
                      <select value={user.role} disabled={!canChange} onChange={(event) => update(user, { role: event.target.value })} aria-label={`Role for ${user.name}`}>
                        {!role ? <option value={user.role}>No role (deleted)</option> : null}
                        {(canChange ? choosable : roles).map((entry) => (
                          <option key={entry._id} value={entry._id}>
                            {entry.name}
                          </option>
                        ))}
                      </select>
                      {canChange ? (
                        <>
                          <button type="button" className="admin-link-button" onClick={() => setOpenUser(openUser === user._id ? '' : user._id)}>
                            {openUser === user._id ? 'Done' : 'Photo & permissions'}
                          </button>
                          <button type="button" className="admin-link-button" onClick={() => newLink(user)}>
                            {user.invitePending ? 'Resend login link' : 'Send password reset link'}
                          </button>
                          {user._id !== currentUser?.id ? (
                            <button type="button" className="admin-link-button" onClick={() => update(user, { active: !user.active })}>
                              {user.active ? 'Turn off' : 'Turn back on'}
                            </button>
                          ) : null}
                        </>
                      ) : null}
                    </span>
                    {openUser === user._id ? (
                      <div className="user-row-details">
                        <PhotoEditor name={user.name} photoUrl={user.photoUrl} path={`/users/${user._id}/photo`} request={request} authHeaders={authHeaders} onChange={changed} />
                        {territories.length && !ownerRow ? (
                          <fieldset className="permission-area user-territories">
                            <legend>Works in</legend>
                            <label className="permission-item">
                              <input type="radio" checked={!(user.territoryIds || []).length} onChange={() => update(user, { territoryIds: [] })} />
                              <span>The whole company</span>
                            </label>
                            {territories.map((territory) => {
                              const mine = user.territoryIds || [];
                              return (
                                <label key={territory._id} className="permission-item">
                                  <input type="checkbox" checked={mine.includes(territory._id)} onChange={() => update(user, { territoryIds: mine.includes(territory._id) ? mine.filter((id) => id !== territory._id) : [...mine, territory._id] })} />
                                  <span>{territory.name}</span>
                                </label>
                              );
                            })}
                            <span className="admin-muted">Someone in a territory sees and sets prices only for its stores.</span>
                          </fieldset>
                        ) : null}
                        {ownerRow ? (
                          <p className="admin-muted">Owners have every permission.</p>
                        ) : (
                          <>
                            <p className="admin-muted">
                              Ticked and greyed out: what their role ({role?.name || 'none'}) gives. Tick more to give {user.name.split(' ')[0]} extras just for them.
                            </p>
                            <PermissionList
                              permissions={permissions}
                              inherited={role?.permissions || []}
                              chosen={extras}
                              onToggle={(key) => update(user, { extraPermissions: extras.includes(key) ? extras.filter((entry) => entry !== key) : [...extras, key] })}
                            />
                          </>
                        )}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
            <p className="admin-muted">The login in the server settings (ADMIN_EMAIL) also works as an owner, so you can't get locked out.</p>
          </div>
        </div>
      )}
    </div>
  );
}

export default UsersPanel;
