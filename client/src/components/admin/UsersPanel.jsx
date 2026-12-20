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

// Where someone works and what they do there: one row per store, group or the
// whole company. A role held at a group covers every store inside it.
function AssignmentEditor({ user, places, roles, canMakeOwner, onSave }) {
  const [rows, setRows] = useState(user.assignments || []);
  const [saving, setSaving] = useState(false);
  const placeName = (key) => places.find((entry) => entry.key === key)?.name || 'A place you don\u2019t manage';
  const dirty = JSON.stringify(rows) !== JSON.stringify(user.assignments || []);
  const unused = places.filter((entry) => !rows.some((row) => row.place === entry.key));
  const rolesFor = (place) => roles.filter((role) => role._id !== 'owner' || place !== 'company' || canMakeOwner);
  const set = (index, changes) => setRows((current) => current.map((row, at) => (at === index ? { ...row, ...changes } : row)));
  const save = async () => {
    setSaving(true);
    await onSave(rows);
    setSaving(false);
  };
  return (
    <fieldset className="permission-area user-territories">
      <legend>Works at</legend>
      {rows.map((row, index) => {
        const known = places.some((entry) => entry.key === row.place);
        return (
          <div key={row.place} className="admin-assignment-row">
            <select value={row.place} disabled={!known} onChange={(event) => set(index, { place: event.target.value })} aria-label="Place">
              {!known ? <option value={row.place}>{placeName(row.place)}</option> : null}
              {places.filter((entry) => entry.key === row.place || !rows.some((other) => other.place === entry.key)).map((entry) => (
                <option key={entry.key} value={entry.key}>
                  {'\u2003'.repeat(Math.max(0, entry.depth - (places[0]?.depth || 0)))}
                  {entry.name}
                </option>
              ))}
            </select>
            <span className="admin-muted">as</span>
            <select value={row.role} disabled={!known} onChange={(event) => set(index, { role: event.target.value })} aria-label={`Role at ${placeName(row.place)}`}>
              {!roles.some((role) => role._id === row.role) ? <option value={row.role}>No role (deleted)</option> : null}
              {rolesFor(row.place).map((role) => (
                <option key={role._id} value={role._id}>{role.name}</option>
              ))}
            </select>
            {known && rows.length > 1 ? (
              <button type="button" className="admin-link-button" onClick={() => setRows((current) => current.filter((_, at) => at !== index))}>
                Remove
              </button>
            ) : null}
          </div>
        );
      })}
      <div className="admin-assignment-row">
        {unused.length ? (
          <button type="button" className="admin-link-button" onClick={() => setRows((current) => [...current, { place: unused[0].key, role: current[current.length - 1]?.role || 'staff' }])}>
            + Another store or group
          </button>
        ) : null}
        {dirty ? (
          <>
            <button type="button" className="button button-primary" disabled={saving} onClick={save}>
              {saving ? 'Saving\u2026' : 'Save'}
            </button>
            <button type="button" className="admin-link-button" onClick={() => setRows(user.assignments || [])}>
              Cancel
            </button>
          </>
        ) : null}
      </div>
      <span className="admin-muted">A role at a group (like a territory) covers every store in it. Company-wide settings (recipes, the website, roles) need a role at All of Steel Barrel.</span>
    </fieldset>
  );
}

// rolesEditable: roles mean the same everywhere, so they're changed only while
// looking at the whole company.
function UsersPanel({ request, authHeaders, users: startUsers, groups = [], currentUser, onChanged, onCompose, rolesEditable = true }) {
  const [users, setUsers] = useState(startUsers || []);
  const [roles, setRoles] = useState([]);
  const [permissions, setPermissions] = useState([]);
  const [places, setPlaces] = useState([]);
  const [canMakeOwner, setCanMakeOwner] = useState(false);
  const [view, setView] = useState('users');
  const [form, setForm] = useState({ name: '', email: '', role: 'staff', place: '' });
  const [error, setError] = useState('');
  const [editingRole, setEditingRole] = useState(null);
  const [openUser, setOpenUser] = useState('');
  const isOwner = canMakeOwner;

  const load = useCallback(async () => {
    try {
      const payload = await request('/users');
      setUsers(payload.users || []);
      setRoles(payload.roles || []);
      setPermissions(payload.permissions || []);
      setPlaces(payload.places || []);
      setCanMakeOwner(Boolean(payload.canMakeOwner));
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
      const payload = await request('/users', { method: 'POST', body: { ...form, place: form.place || places[0]?.key || 'company' } });
      setForm({ name: '', email: '', role: 'staff', place: form.place });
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

  // Owners of the whole company can be made only by owners of the whole company.
  const invitePlace = form.place || places[0]?.key || 'company';
  const choosable = roles.filter((role) => role._id !== 'owner' || isOwner || invitePlace !== 'company');
  const usersIn = (roleId) => users.filter((user) => user.active && (user.assignments || [{ role: user.role }]).some((entry) => entry.role === roleId));
  const placeName = (key) => places.find((entry) => entry.key === key)?.name || 'another store';
  const roleName = (id) => roles.find((entry) => entry._id === id)?.name || 'No role';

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
            {!editingRole && rolesEditable ? (
              <button type="button" className="button button-primary" onClick={() => setEditingRole({})}>
                Add Role
              </button>
            ) : null}
          </div>
          <p className="admin-muted">A role is a set of permissions. Everyone with that role gets them; you can also give one person extras under Users.</p>
          {!rolesEditable ? <p className="admin-muted">Roles mean the same at every store. To change them, switch to All of Steel Barrel at the top.</p> : null}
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
                      <button type="button" className="admin-link-button" onClick={() => setEditingRole(rolesEditable ? role : { ...role, locked: true })}>
                        {role.locked || !rolesEditable ? 'See permissions' : 'Edit'}
                      </button>
                      {!role.builtIn && rolesEditable ? (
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
            {places.length > 1 ? (
              <label>
                Works at
                <select value={invitePlace} onChange={(event) => setForm({ ...form, place: event.target.value })}>
                  {places.map((entry) => (
                    <option key={entry.key} value={entry.key}>
                      {'\u2003'.repeat(Math.max(0, entry.depth - (places[0]?.depth || 0)))}
                      {entry.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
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
                const ownerRow = Boolean(user.companyOwner);
                const assignments = user.assignments || [];
                // Someone who also works somewhere this person doesn't manage can't be changed by them.
                const outside = assignments.some((entry) => !places.some((place) => place.key === entry.place));
                const canChange = (isOwner || !ownerRow) && !outside;
                const single = assignments.length <= 1;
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
                      {places.length > 1 || assignments.length > 1 ? (
                        <span className="admin-muted">{assignments.map((entry) => `${roleName(entry.role)} at ${placeName(entry.place)}`).join('; ')}</span>
                      ) : null}
                      {extras.length ? <span className="admin-muted">Extra: {extras.map((key) => permissions.find((entry) => entry.key === key)?.label || key).join('; ')}</span> : null}
                      {groups.some((group) => group.memberIds.includes(user._id)) ? (
                        <span className="admin-muted">Groups: {groups.filter((group) => group.memberIds.includes(user._id)).map((group) => group.name).join(', ')}</span>
                      ) : null}
                    </span>
                    <span className="admin-row-side">
                      {single ? (
                        <select value={user.role} disabled={!canChange} onChange={(event) => update(user, { role: event.target.value })} aria-label={`Role for ${user.name}`}>
                          {!role ? <option value={user.role}>No role (deleted)</option> : null}
                          {(canChange ? roles.filter((entry) => entry._id !== 'owner' || isOwner || assignments[0]?.place !== 'company') : roles).map((entry) => (
                            <option key={entry._id} value={entry._id}>
                              {entry.name}
                            </option>
                          ))}
                        </select>
                      ) : null}
                      {canChange ? (
                        <>
                          <button type="button" className="admin-link-button" onClick={() => setOpenUser(openUser === user._id ? '' : user._id)}>
                            {openUser === user._id ? 'Done' : places.length > 1 ? 'Places, photo & permissions' : 'Photo & permissions'}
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
                        {places.length > 1 || assignments.length > 1 ? (
                          <AssignmentEditor key={JSON.stringify(assignments)} user={user} places={places} roles={roles} canMakeOwner={isOwner} onSave={(next) => update(user, { assignments: next })} />
                        ) : null}
                        {ownerRow ? (
                          <p className="admin-muted">Owners have every permission.</p>
                        ) : (
                          <>
                            <p className="admin-muted">
                              Ticked and greyed out: what their role{single ? ` (${role?.name || 'none'})` : 's'} give{single ? 's' : ''}. Tick more to give {user.name.split(' ')[0]} extras just for them.
                            </p>
                            <PermissionList
                              permissions={permissions}
                              inherited={[...new Set(assignments.flatMap((entry) => (roles.find((item) => item._id === entry.role)?.permissions || []).filter((key) => entry.place === 'company' || !permissions.find((item) => item.key === key)?.companyOnly)))]}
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
