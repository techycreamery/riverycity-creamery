import React, { useCallback, useEffect, useState } from 'react';

const NOTIFY_LABELS = {
  assignee: 'The assignee or group (managers if unassigned)',
  managers: 'Owners and managers',
  team: 'Everyone on the team',
  none: 'Nobody'
};
const VAR_HELP = {
  order: 'order number',
  customer: 'customer name',
  total: 'order total',
  pickup: 'pickup or delivery time',
  status: 'new status',
  item: 'item name',
  action: '"Order more" or "Make more"',
  unit: 'unit',
  onHand: 'how many are left',
  toFill: 'how many more to fill it up',
  fillTo: 'its Fill to level',
  supplier: 'supplier details',
  message: "customer's message"
};
const SUGGESTED = {
  'order.created': { title: 'Confirm order {order} for {customer}', notes: '{total}, {pickup}' },
  'order.status': { title: 'Follow up on {order} ({status})', notes: '{customer}, {total}' },
  'stock.low': { title: '{action} {item}', notes: '{item} is low: {onHand} {unit} on hand. Get {toFill} more to fill it back to {fillTo}.\n{supplier}' },
  'stock.out': { title: '{action} {item}', notes: '{item} is out (0 {unit} on hand).\n{supplier}' },
  'chat.created': { title: 'Reply to {customer}', notes: '{message}' }
};
const blankRule = { name: '', event: 'order.created', status: 'Paid', fulfillment: '', createTask: true, title: SUGGESTED['order.created'].title, notes: SUGGESTED['order.created'].notes, assigneeId: '', dueInDays: 0, notify: 'assignee', enabled: true };

function TaskRulesPanel({ request, team, groups = [], canEdit }) {
  const [rules, setRules] = useState([]);
  const [events, setEvents] = useState([]);
  const [statuses, setStatuses] = useState([]);
  const [form, setForm] = useState(null);
  const [editingId, setEditingId] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const payload = await request('/task-rules');
      setRules(payload.rules || []);
      setEvents(payload.events || []);
      setStatuses(payload.orderStatuses || []);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);

  useEffect(() => {
    load();
  }, [load]);

  const eventLabel = (id) => events.find((event) => event.id === id)?.label || id;
  const statusLabel = (value) => statuses.find((status) => status.value === value)?.label || value;
  const personName = (id) => (id?.startsWith('group:') ? `the ${groups.find((group) => `group:${group._id}` === id)?.name || 'missing'} group` : team.find((person) => person._id === id)?.name || 'Anyone');
  const describe = (rule) =>
    [
      rule.event === 'order.status' ? `${eventLabel(rule.event)}: ${statusLabel(rule.status)}` : eventLabel(rule.event),
      rule.fulfillment ? `(${rule.fulfillment} only)` : ''
    ]
      .filter(Boolean)
      .join(' ');

  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const pickEvent = (event) =>
    setForm((current) => {
      const wasSuggested = !current.title || Object.values(SUGGESTED).some((entry) => entry.title === current.title);
      return { ...current, event, ...(wasSuggested ? SUGGESTED[event] : {}) };
    });

  const save = async (event) => {
    event.preventDefault();
    setError('');
    try {
      if (editingId) await request(`/task-rules/${editingId}`, { method: 'PATCH', body: form });
      else await request('/task-rules', { method: 'POST', body: form });
      setForm(null);
      setEditingId('');
      await load();
    } catch (saveError) {
      setError(saveError.message);
    }
  };

  const toggle = async (rule) => {
    setError('');
    try {
      await request(`/task-rules/${rule._id}`, { method: 'PATCH', body: { enabled: !rule.enabled } });
      await load();
    } catch (toggleError) {
      setError(toggleError.message);
    }
  };

  const remove = async (rule) => {
    if (!window.confirm(`Delete the trigger "${rule.name}"?`)) return;
    await request(`/task-rules/${rule._id}`, { method: 'DELETE' });
    await load();
  };

  const vars = events.find((entry) => entry.id === form?.event)?.vars || [];

  return (
    <div className="admin-card">
      <div className="admin-panel-head">
        <h2>Triggers</h2>
        {canEdit ? (
          <button type="button" className="admin-button admin-button-primary" onClick={() => { setForm({ ...blankRule }); setEditingId(''); }}>
            + Trigger
          </button>
        ) : null}
      </div>
      <p className="admin-muted">When something happens, a trigger can add a task, send a notification, or both.</p>

      {form ? (
        <form className="admin-form-card inventory-supplier-form" onSubmit={save}>
          <div className="admin-field-row">
            <label>
              Name
              <input value={form.name} onChange={(event) => set('name', event.target.value)} placeholder="Call when an order is ready" />
            </label>
            <label>
              When
              <select value={form.event} onChange={(event) => pickEvent(event.target.value)}>
                {events.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {form.event === 'order.status' || form.event === 'order.created' ? (
            <div className="admin-field-row">
              {form.event === 'order.status' ? (
                <label>
                  Status
                  <select value={form.status} onChange={(event) => set('status', event.target.value)}>
                    {statuses.map((status) => (
                      <option key={status.value} value={status.value}>
                        {status.label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label>
                Orders
                <select value={form.fulfillment} onChange={(event) => set('fulfillment', event.target.value)}>
                  <option value="">Pickup and delivery</option>
                  <option value="pickup">Pickup only</option>
                  <option value="delivery">Delivery only</option>
                </select>
              </label>
            </div>
          ) : null}

          <label className="admin-inline-check">
            <input type="checkbox" checked={form.createTask} onChange={(event) => set('createTask', event.target.checked)} /> Create a task
          </label>
          <div className="admin-field-row">
            <label>
              {form.createTask ? 'Task title' : 'Notification title'}
              <input value={form.title} onChange={(event) => set('title', event.target.value)} />
            </label>
            {form.createTask ? (
              <label>
                Assign to
                <select value={form.assigneeId} onChange={(event) => set('assigneeId', event.target.value)}>
                  <option value="">Anyone</option>
                  <optgroup label="People">
                    {team.map((person) => (
                      <option key={person._id} value={person._id}>
                        {person.name}
                      </option>
                    ))}
                  </optgroup>
                  {groups.length ? (
                    <optgroup label="Groups">
                      {groups.map((group) => (
                        <option key={group._id} value={`group:${group._id}`}>
                          {group.name}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </select>
              </label>
            ) : null}
          </div>
          <label>
            {form.createTask ? 'Task notes' : 'Notification text'}
            <textarea rows={2} value={form.notes} onChange={(event) => set('notes', event.target.value)} />
          </label>
          <p className="admin-muted">
            You can use: {vars.map((name) => `{${name}} ${VAR_HELP[name] || ''}`.trim()).join(' · ')}
          </p>
          <div className="admin-field-row">
            {form.createTask ? (
              <label>
                Due
                <select value={form.dueInDays} onChange={(event) => set('dueInDays', Number(event.target.value))}>
                  <option value={0}>Same day</option>
                  <option value={1}>Next day</option>
                  <option value={2}>In 2 days</option>
                  <option value={3}>In 3 days</option>
                  <option value={7}>In a week</option>
                </select>
              </label>
            ) : null}
            <label>
              Notify
              <select value={form.notify} onChange={(event) => set('notify', event.target.value)}>
                {Object.entries(NOTIFY_LABELS).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="admin-actions">
            <button type="submit" className="admin-button admin-button-primary">
              {editingId ? 'Save' : 'Add trigger'}
            </button>
            <button type="button" className="admin-button" onClick={() => { setForm(null); setEditingId(''); }}>
              Cancel
            </button>
          </div>
        </form>
      ) : null}

      <ul className="trigger-list">
        {rules.map((rule) => (
          <li key={rule._id} className={rule.enabled ? '' : 'is-off'}>
            <div>
              <strong>{rule.name}</strong>
              <span className="admin-muted">When: {describe(rule)}</span>
              <span className="admin-muted">
                {rule.createTask ? `Task: "${rule.title}" for ${personName(rule.assigneeId)}${rule.dueInDays ? `, due in ${rule.dueInDays} day${rule.dueInDays === 1 ? '' : 's'}` : ', due same day'}` : `Notification: "${rule.title}"`}
                {' · '}Notify: {NOTIFY_LABELS[rule.notify]}
              </span>
            </div>
            {canEdit ? (
              <div className="trigger-actions">
                <label className="admin-inline-check">
                  <input type="checkbox" checked={rule.enabled} onChange={() => toggle(rule)} /> On
                </label>
                <button
                  type="button"
                  className="admin-link-button"
                  onClick={() => {
                    setEditingId(rule._id);
                    setForm({ ...blankRule, ...rule });
                  }}
                >
                  Edit
                </button>
                <button type="button" className="admin-link-button" onClick={() => remove(rule)}>
                  Delete
                </button>
              </div>
            ) : (
              <span className="admin-muted">{rule.enabled ? 'On' : 'Off'}</span>
            )}
          </li>
        ))}
      </ul>
      {error ? <p className="account-error">{error}</p> : null}
    </div>
  );
}

export default TaskRulesPanel;
