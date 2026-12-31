import React, { useState } from 'react';

const blank = { name: '', memberIds: [] };

// Groups of team members (Kitchen, Delivery, Counter...). Tasks can go to a group
// for anyone in it to take, each group gets its own chat room, and @Group tags everyone.
function GroupsPanel({ request, team, groups, onChanged }) {
  const [form, setForm] = useState(blank);
  const [editingId, setEditingId] = useState('');
  const [error, setError] = useState('');

  const toggleMember = (id) =>
    setForm((current) => ({ ...current, memberIds: current.memberIds.includes(id) ? current.memberIds.filter((entry) => entry !== id) : [...current.memberIds, id] }));

  const save = async (event) => {
    event.preventDefault();
    setError('');
    try {
      if (editingId) await request(`/groups/${editingId}`, { method: 'PATCH', body: form });
      else await request('/groups', { method: 'POST', body: form });
      setForm(blank);
      setEditingId('');
      onChanged();
    } catch (saveError) {
      setError(saveError.message);
    }
  };

  const remove = async (group) => {
    if (!window.confirm(`Delete the ${group.name} group? Its open tasks go back to "Anyone" and its chat room is hidden.`)) return;
    setError('');
    try {
      await request(`/groups/${group._id}`, { method: 'DELETE' });
      if (editingId === group._id) {
        setEditingId('');
        setForm(blank);
      }
      onChanged();
    } catch (removeError) {
      setError(removeError.message);
    }
  };

  const nameOf = (id) => team.find((person) => person._id === id)?.name;

  return (
    <div className="admin-grid-two">
      <form className="admin-card admin-form-card" onSubmit={save}>
        <h2>{editingId ? 'Edit group' : 'New group'}</h2>
        <label>
          Name
          <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Kitchen" required />
        </label>
        <fieldset className="group-members">
          <legend>Members</legend>
          {!team.length ? <p className="admin-muted">Add people under Users first.</p> : null}
          {team.map((person) => (
            <label key={person._id} className="admin-inline-check">
              <input type="checkbox" checked={form.memberIds.includes(person._id)} onChange={() => toggleMember(person._id)} /> {person.name}
              <span className="admin-muted"> · {person.role}</span>
            </label>
          ))}
        </fieldset>
        <div className="admin-actions">
          <button type="submit" className="button button-primary">
            {editingId ? 'Save group' : 'Add group'}
          </button>
          {editingId ? (
            <button
              type="button"
              className="admin-button"
              onClick={() => {
                setEditingId('');
                setForm(blank);
              }}
            >
              Cancel
            </button>
          ) : null}
        </div>
        {error ? <p className="account-error">{error}</p> : null}
      </form>

      <div className="admin-card">
        <h2>Team groups</h2>
        <p className="admin-muted">Assign a task to a group and anyone in it can take it. Each group has its own room in Team Chat, and typing @ plus the group's name tags everyone in it.</p>
        {!groups.length ? <p className="admin-muted">No groups yet.</p> : null}
        <div className="admin-rows">
          {groups.map((group) => (
            <article key={group._id} className="admin-row admin-row-static">
              <span className="admin-row-main">
                <strong>{group.name}</strong>
                <span className="admin-muted">
                  {group.memberIds.length ? group.memberIds.map(nameOf).filter(Boolean).join(', ') : 'No members yet'}
                </span>
              </span>
              <span className="admin-row-side">
                <button
                  type="button"
                  className="admin-link-button"
                  onClick={() => {
                    setEditingId(group._id);
                    setForm({ name: group.name, memberIds: group.memberIds });
                  }}
                >
                  Edit
                </button>
                <button type="button" className="admin-link-button" onClick={() => remove(group)}>
                  Delete
                </button>
              </span>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}

export default GroupsPanel;
