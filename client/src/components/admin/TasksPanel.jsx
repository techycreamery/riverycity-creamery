import React, { useCallback, useEffect, useState } from 'react';
import { shortDate } from './adminApi';
import TaskRulesPanel from './TaskRulesPanel';
import { Avatar } from './StaffPhoto';

const STATUSES = ['Open', 'In Progress', 'Complete'];
const blankTask = { title: '', dueDate: '', assigneeId: '', notes: '', orderId: '', orderRef: '' };
const statusClass = (status) => `task-status task-status-${status.toLowerCase().replace(/\s+/g, '-')}`;
const dueLabel = (date) => new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

function TasksPanel({ request, team, groups = [], me, canEditRules = false, prefill, focusTaskId, onOpenOrder, onRefreshOverview }) {
  const [view, setView] = useState('tasks');
  const [tasks, setTasks] = useState([]);
  const [form, setForm] = useState(blankTask);
  const [who, setWho] = useState('all');
  const [statusFilter, setStatusFilter] = useState('active');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setTasks((await request('/tasks')).tasks || []);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (prefill) {
      setView('tasks');
      setForm({ ...blankTask, ...prefill });
    }
  }, [prefill]);

  useEffect(() => {
    if (!focusTaskId) return undefined;
    setView('tasks');
    setWho('all');
    setStatusFilter('all');
    const timer = setTimeout(() => document.getElementById(`task-${focusTaskId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300);
    return () => clearTimeout(timer);
  }, [focusTaskId, tasks.length]);

  const replace = (updated) => setTasks((current) => current.map((entry) => (entry._id === updated._id ? updated : entry)));

  const save = async (event) => {
    event.preventDefault();
    setError('');
    try {
      const { task } = await request('/tasks', { method: 'POST', body: form });
      setTasks((current) => [task, ...current]);
      setForm(blankTask);
      onRefreshOverview?.();
    } catch (saveError) {
      setError(saveError.message);
    }
  };

  const change = async (task, body) => {
    setError('');
    try {
      const { task: updated } = await request(`/tasks/${task._id}`, { method: 'PATCH', body });
      replace(updated);
      onRefreshOverview?.();
    } catch (changeError) {
      setError(changeError.message);
    }
  };

  const remove = async (task) => {
    if (!window.confirm(`Delete the task "${task.title}"?`)) return;
    await request(`/tasks/${task._id}`, { method: 'DELETE' });
    setTasks((current) => current.filter((entry) => entry._id !== task._id));
    onRefreshOverview?.();
  };

  const today = new Date().toLocaleDateString('en-CA');
  const myGroupIds = groups.filter((group) => group.memberIds.includes(me)).map((group) => group._id);
  const visible = tasks.filter((task) => {
    if (who === 'mine' && task.assigneeId !== me) return false;
    if (who === 'groups' && !myGroupIds.includes(task.groupId)) return false;
    if (who === 'unassigned' && task.assigneeId) return false;
    if (statusFilter === 'active') return task.status !== 'Complete';
    if (statusFilter !== 'all') return task.status === statusFilter;
    return true;
  });
  const count = (status) => tasks.filter((task) => task.status === status && (who !== 'mine' || task.assigneeId === me)).length;
  const mineOpen = tasks.filter((task) => task.assigneeId === me && task.status !== 'Complete').length;
  const personLabel = (person) => (person._id === me ? `${person.name} (me)` : person.name);
  const assigneeValue = (task) => task.assigneeId || (task.groupId ? `group:${task.groupId}` : '');
  const canTake = (task) => !task.assigneeId && task.status !== 'Complete' && team.some((person) => person._id === me) && (!task.groupId || myGroupIds.includes(task.groupId) || canEditRules);
  // People, then groups, for the "Assign to" menus.
  const assigneeOptions = (extra) => (
    <>
      <option value="">Anyone</option>
      <optgroup label="People">
        {team.map((person) => (
          <option key={person._id} value={person._id}>
            {personLabel(person)}
          </option>
        ))}
      </optgroup>
      {groups.length ? (
        <optgroup label="Groups (anyone in it can take it)">
          {groups.map((group) => (
            <option key={group._id} value={`group:${group._id}`}>
              {group.name}
            </option>
          ))}
        </optgroup>
      ) : null}
      {extra}
    </>
  );

  return (
    <div className="inventory-page">
      <div className="admin-segmented inventory-views" role="tablist" aria-label="Tasks view">
        <button type="button" role="tab" aria-selected={view === 'tasks'} className={view === 'tasks' ? 'is-active' : ''} onClick={() => setView('tasks')}>
          Tasks
        </button>
        <button type="button" role="tab" aria-selected={view === 'rules'} className={view === 'rules' ? 'is-active' : ''} onClick={() => setView('rules')}>
          Triggers
        </button>
      </div>

      {view === 'rules' ? (
        <TaskRulesPanel request={request} team={team} groups={groups} canEdit={canEditRules} />
      ) : (
        <div className="admin-grid-two tasks-grid">
          <form className="admin-card admin-form-card" onSubmit={save}>
            <h2>New task</h2>
            <label>
              Task
              <input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} required placeholder="Make 6 quarts of Honeycomb" />
            </label>
            <label>
              Due date
              <input type="date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} />
            </label>
            <label>
              Assign to
              <select value={form.assigneeId} onChange={(event) => setForm({ ...form, assigneeId: event.target.value })}>
                {assigneeOptions()}
              </select>
            </label>
            {form.orderRef ? <p className="admin-muted">For order #{form.orderRef}</p> : null}
            <label>
              Notes
              <textarea rows={3} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
            </label>
            <button type="submit" className="button button-primary">
              Add Task
            </button>
            <p className="admin-muted">The person you assign gets a notification. Pick a group and everyone in it is told, and any of them can take it.</p>
            {error ? <p className="account-error">{error}</p> : null}
          </form>

          <div className="admin-card">
            <div className="admin-panel-head">
              <h2>Tasks</h2>
              <span className="admin-muted">{mineOpen ? `${mineOpen} assigned to you` : ''}</span>
            </div>
            <div className="inventory-toolbar">
              <div className="admin-segmented" role="group" aria-label="Whose tasks">
                {[
                  ['all', 'Everyone'],
                  ['mine', 'Mine'],
                  ...(myGroupIds.length ? [['groups', 'My groups']] : []),
                  ['unassigned', 'Unassigned']
                ].map(([id, label]) => (
                  <button key={id} type="button" className={who === id ? 'is-active' : ''} onClick={() => setWho(id)}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="admin-segmented" role="group" aria-label="Status">
                {[
                  ['active', 'Not complete'],
                  ['Open', `Open (${count('Open')})`],
                  ['In Progress', `In Progress (${count('In Progress')})`],
                  ['Complete', `Complete (${count('Complete')})`],
                  ['all', 'All']
                ].map(([id, label]) => (
                  <button key={id} type="button" className={statusFilter === id ? 'is-active' : ''} onClick={() => setStatusFilter(id)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {!visible.length ? <p className="admin-muted">Nothing here. Nice.</p> : null}
            <ul className="admin-task-list">
              {visible.map((task) => (
                <li key={task._id} id={`task-${task._id}`} className={`${task.status === 'Complete' ? 'is-done' : ''}${task._id === focusTaskId ? ' is-focused' : ''}`}>
                  <div className="task-body">
                    <div className="task-title-row">
                      {task.assigneeId ? (
                        <span className="task-assignee" title={`Assigned to ${task.assigneeName || team.find((person) => person._id === task.assigneeId)?.name || 'someone'}`}>
                          <Avatar name={task.assigneeName || team.find((person) => person._id === task.assigneeId)?.name} photoUrl={team.find((person) => person._id === task.assigneeId)?.photoUrl} size={28} />
                        </span>
                      ) : null}
                      <strong>{task.title}</strong>
                      <span className={statusClass(task.status)}>{task.status}</span>
                      {task.groupName ? <span className="task-group">{task.groupName}</span> : null}
                    </div>
                    <span className="admin-muted">
                      {task.dueDate ? <span className={task.status !== 'Complete' && task.dueDate < today ? 'admin-overdue' : ''}>Due {dueLabel(task.dueDate)}</span> : 'No due date'}
                      {task.orderRef ? (
                        <>
                          {' · '}
                          <button type="button" className="admin-link-button" onClick={() => onOpenOrder(task.orderId)}>
                            Order #{task.orderRef}
                          </button>
                        </>
                      ) : null}
                    </span>
                    {task.notes ? <span className="task-notes">{task.notes}</span> : null}
                    <div className="task-controls">
                      <label>
                        Status
                        <select value={task.status} onChange={(event) => change(task, { status: event.target.value })}>
                          {STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {status}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Assigned to
                        <select value={assigneeValue(task)} onChange={(event) => change(task, { assigneeId: event.target.value })}>
                          {assigneeOptions(task.assigneeId && !team.some((person) => person._id === task.assigneeId) ? <option value={task.assigneeId}>{task.assigneeName || 'Former member'}</option> : null)}
                        </select>
                      </label>
                      {canTake(task) ? (
                        <button type="button" className="admin-link-button" onClick={() => change(task, { assigneeId: me, status: task.status === 'Open' ? 'In Progress' : task.status })}>
                          Take it
                        </button>
                      ) : null}
                      <button type="button" className="admin-link-button" onClick={() => remove(task)}>
                        Delete
                      </button>
                    </div>
                    <span className="admin-muted">
                      Added by {task.createdBy} {shortDate(task.createdAt)}
                      {task.status === 'Complete' && task.completedBy ? ` · completed by ${task.completedBy}` : ''}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

export default TasksPanel;
