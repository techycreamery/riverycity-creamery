import React, { useCallback, useEffect, useState } from 'react';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CHANNEL_LABELS = { bell: 'Bell', email: 'Email', text: 'Text' };

const blankRule = (canManage) => ({
  name: '',
  scope: canManage ? 'team' : 'personal',
  event: 'order.status',
  statuses: [],
  fulfillment: '',
  minTotal: '',
  title: '',
  channels: { bell: true, email: false, text: false },
  recipients: { type: 'everyone', ids: [] },
  required: false,
  alwaysDeliver: false,
  active: true
});

const pad = (value) => String(value).padStart(2, '0');
const localInput = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
const when = (value) => new Date(value).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const clock = (value) => {
  const [hours, minutes] = value.split(':').map(Number);
  return new Date(2000, 0, 1, hours, minutes).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
};
const dayRange = (entry) => {
  const format = (value) => new Date(`${value}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  return entry.from === entry.to ? format(entry.from) : `${format(entry.from)} – ${format(entry.to)}`;
};

function ChannelBoxes({ value, onChange, disabled }) {
  return (
    <span className="notif-channels">
      {Object.keys(CHANNEL_LABELS).map((channel) => (
        <label key={channel} className="notif-check">
          <input type="checkbox" checked={Boolean(value[channel])} disabled={disabled} onChange={(event) => onChange({ ...value, [channel]: event.target.checked })} />
          {CHANNEL_LABELS[channel]}
        </label>
      ))}
    </span>
  );
}

// Settings > Notifications: what you're told about, how (bell, email, text),
// team notifications set by owners/managers, and when to be left alone.
function NotificationsPanel({ request }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState(null);
  const [editingId, setEditingId] = useState('');
  const [contact, setContact] = useState({ email: '', phone: '' });
  const [customUntil, setCustomUntil] = useState('');
  const [newQuiet, setNewQuiet] = useState({ days: [1, 2, 3, 4, 5], from: '21:00', to: '07:00' });
  const [newDates, setNewDates] = useState({ from: '', to: '', note: '' });

  const apply = useCallback((payload) => {
    setData(payload);
    setContact({ email: payload.settings.email || '', phone: payload.settings.phone ? payload.settings.phone.replace(/^\+1/, '') : '' });
  }, []);

  const load = useCallback(async () => {
    try {
      apply(await request('/notification-settings'));
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request, apply]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (path, options, message) => {
    setError('');
    setNotice('');
    try {
      apply(await request(path, options));
      if (message) setNotice(message);
      return true;
    } catch (runError) {
      setError(runError.message);
      return false;
    }
  };
  const saveSettings = (body, message) => run('/notification-settings', { method: 'PATCH', body }, message);

  if (!data) return <div className="admin-card">{error ? <p className="order-message order-message-error">{error}</p> : <p>Loading…</p>}</div>;
  const { settings, rules, events, builtIn, statuses, canManage, team, groups, deliveries, sendingOn, silencedNow, loginEmail } = data;
  const silence = settings.silence;

  // ---- Silence ----
  const silenceFor = (hours) => saveSettings({ silence: { until: new Date(Date.now() + hours * 3600000).toISOString() } }, `Silenced for ${hours === 1 ? 'an hour' : `${hours} hours`}.`);
  const silenceUntilMorning = () => {
    const morning = new Date();
    morning.setDate(morning.getDate() + (morning.getHours() >= 8 ? 1 : 0));
    morning.setHours(8, 0, 0, 0);
    return saveSettings({ silence: { until: morning.toISOString() } }, 'Silenced until 8 AM.');
  };
  const silenceCustom = () => {
    if (!customUntil) return setError('Choose when the silence should end.');
    return saveSettings({ silence: { until: new Date(customUntil).toISOString() } }, `Silenced until ${when(customUntil)}.`);
  };
  const unsilence = () => saveSettings({ silence: { until: '' } }, 'Notifications are back on.');

  const saveQuiet = (schedules) => saveSettings({ silence: { schedules } });
  const addQuiet = () => {
    if (!newQuiet.days.length) return setError('Choose at least one day.');
    return saveQuiet([...silence.schedules, { ...newQuiet, on: true }]);
  };
  const saveDates = (dates) => saveSettings({ silence: { dates } });
  const addDates = () => {
    if (!newDates.from) return setError('Choose the first date to silence.');
    return saveDates([...silence.dates, { ...newDates, to: newDates.to || newDates.from }]).then((ok) => ok && setNewDates({ from: '', to: '', note: '' }));
  };

  // ---- Rules ----
  const startNew = () => {
    setEditingId('');
    setForm(blankRule(canManage));
  };
  const startEdit = (rule) => {
    setEditingId(rule._id);
    setForm({ ...blankRule(canManage), ...rule, minTotal: rule.minTotal || '' });
  };
  const saveRule = async (event) => {
    event.preventDefault();
    const body = { ...form, minTotal: Number(form.minTotal) || 0 };
    const ok = editingId
      ? await run(`/notification-rules/${editingId}`, { method: 'PATCH', body }, 'Notification saved.')
      : await run('/notification-rules', { method: 'POST', body }, 'Notification added.');
    if (ok) setForm(null);
  };
  const removeRule = (rule) => {
    if (!window.confirm(`Delete "${rule.name}"?`)) return;
    run(`/notification-rules/${rule._id}`, { method: 'DELETE' }, 'Notification deleted.');
  };
  const canEdit = (rule) => (rule.scope === 'personal' ? rule.mine : canManage);
  const toggleStatus = (status) =>
    setForm((current) => ({ ...current, statuses: current.statuses.includes(status) ? current.statuses.filter((entry) => entry !== status) : [...current.statuses, status] }));
  const toggleRecipient = (id) =>
    setForm((current) => {
      const ids = current.recipients.ids.includes(id) ? current.recipients.ids.filter((entry) => entry !== id) : [...current.recipients.ids, id];
      return { ...current, recipients: { ...current.recipients, ids } };
    });

  const describe = (rule) => {
    const parts = [events[rule.event]?.label || rule.event];
    if (rule.event === 'order.status') parts.push(rule.statuses.map((status) => statuses.find((entry) => entry.value === status)?.label || status).join(', '));
    if (rule.fulfillment) parts.push(`${rule.fulfillment} only`);
    if (rule.minTotal) parts.push(`$${rule.minTotal}+`);
    return parts.join(' · ');
  };
  const who = (rule) => {
    if (rule.scope === 'personal') return 'Just me';
    const { type, ids } = rule.recipients;
    if (type === 'everyone') return 'Everyone';
    if (type === 'roles') return ids.map((role) => `${role[0].toUpperCase()}${role.slice(1)}s`).join(', ');
    if (type === 'groups') return ids.map((id) => groups.find((group) => group._id === id)?.name).filter(Boolean).join(', ');
    return ids.map((id) => team.find((person) => person._id === id)?.name).filter(Boolean).join(', ');
  };
  const channelsText = (channels) => Object.keys(CHANNEL_LABELS).filter((channel) => channels[channel]).map((channel) => CHANNEL_LABELS[channel]).join(' + ');

  const test = async (channels) => {
    setError('');
    try {
      const payload = await request('/notification-settings/test', { method: 'POST', body: channels });
      const outcome = Object.entries(payload.result || {}).map(([channel, result]) => `${channel}: ${result}`).join(' · ');
      setNotice(`Test sent to your bell${outcome ? ` · ${outcome}` : ''}.`);
      load();
    } catch (testError) {
      setError(testError.message);
    }
  };

  return (
    <div className="notif-page">
      {error ? <p className="order-message order-message-error" role="alert">{error}</p> : null}
      {notice ? <p className="order-message order-message-success">{notice}</p> : null}

      <section className="admin-card notif-silence">
        <div className="notif-head">
          <div>
            <h2>Silence notifications</h2>
            <p className="notif-sub">
              {silencedNow ? (
                <><strong className="notif-silenced-badge">Silenced</strong> {silencedNow}. Alerts still collect in your bell, but no emails, texts or pop-ups.</>
              ) : (
                'Notifications are on. Silencing keeps alerts in your bell but stops emails, texts and pop-ups.'
              )}
            </p>
          </div>
          {silence.until && new Date(silence.until) > new Date() ? (
            <button type="button" className="button button-primary" onClick={unsilence}>Turn notifications back on</button>
          ) : null}
        </div>
        <div className="notif-actions">
          <button type="button" className="button" onClick={() => silenceFor(1)}>For 1 hour</button>
          <button type="button" className="button" onClick={() => silenceFor(4)}>For 4 hours</button>
          <button type="button" className="button" onClick={silenceUntilMorning}>Until 8 AM</button>
          <span className="notif-inline">
            <input type="datetime-local" value={customUntil} min={localInput(new Date())} onChange={(event) => setCustomUntil(event.target.value)} aria-label="Silence until" />
            <button type="button" className="button" onClick={silenceCustom}>Silence until then</button>
          </span>
        </div>

        <h3>Quiet hours</h3>
        <p className="notif-sub">Repeats every week. Overnight times (like 9 PM to 7 AM) run into the next morning.</p>
        {silence.schedules.length ? (
          <ul className="notif-list">
            {silence.schedules.map((entry, index) => (
              <li key={index} className={entry.on ? '' : 'is-off'}>
                <span><strong>{entry.days.map((day) => DAY_NAMES[day]).join(', ')}</strong> · {clock(entry.from)} – {clock(entry.to)}</span>
                <span className="notif-row-actions">
                  <label className="notif-check">
                    <input type="checkbox" checked={entry.on} onChange={(event) => saveQuiet(silence.schedules.map((item, at) => (at === index ? { ...item, on: event.target.checked } : item)))} />
                    On
                  </label>
                  <button type="button" className="admin-link-button" onClick={() => saveQuiet(silence.schedules.filter((_, at) => at !== index))}>Remove</button>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="notif-add-row">
          <span className="notif-days">
            {DAY_NAMES.map((name, day) => (
              <button
                type="button"
                key={name}
                className={`notif-day${newQuiet.days.includes(day) ? ' is-on' : ''}`}
                aria-pressed={newQuiet.days.includes(day)}
                onClick={() => setNewQuiet((current) => ({ ...current, days: current.days.includes(day) ? current.days.filter((entry) => entry !== day) : [...current.days, day].sort() }))}
              >
                {name}
              </button>
            ))}
          </span>
          <label>From <input type="time" value={newQuiet.from} onChange={(event) => setNewQuiet({ ...newQuiet, from: event.target.value })} /></label>
          <label>To <input type="time" value={newQuiet.to} onChange={(event) => setNewQuiet({ ...newQuiet, to: event.target.value })} /></label>
          <button type="button" className="button" onClick={addQuiet}>Add quiet hours</button>
        </div>

        <h3>Days off</h3>
        <p className="notif-sub">Silence whole days, like a vacation.</p>
        {silence.dates.length ? (
          <ul className="notif-list">
            {silence.dates.map((entry, index) => (
              <li key={index}>
                <span><strong>{dayRange(entry)}</strong>{entry.note ? ` · ${entry.note}` : ''}</span>
                <button type="button" className="admin-link-button" onClick={() => saveDates(silence.dates.filter((_, at) => at !== index))}>Remove</button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="notif-add-row">
          <label>From <input type="date" value={newDates.from} onChange={(event) => setNewDates({ ...newDates, from: event.target.value })} /></label>
          <label>To <input type="date" value={newDates.to} min={newDates.from} onChange={(event) => setNewDates({ ...newDates, to: event.target.value })} /></label>
          <label className="notif-grow">Note <input type="text" value={newDates.note} placeholder="Vacation" maxLength={80} onChange={(event) => setNewDates({ ...newDates, note: event.target.value })} /></label>
          <button type="button" className="button" onClick={addDates}>Add days off</button>
        </div>
      </section>

      <section className="admin-card">
        <h2>How to reach me</h2>
        {!sendingOn ? <p className="notif-sub notif-warning">Email and text sending is switched off on the server right now, so only the bell works until it's turned on.</p> : null}
        <div className="notif-add-row">
          <label className="notif-grow">Email <input type="email" value={contact.email} placeholder={loginEmail || 'you@example.com'} onChange={(event) => setContact({ ...contact, email: event.target.value })} /></label>
          <label className="notif-grow">Mobile for texts <input type="tel" value={contact.phone} placeholder="406 555 0123" onChange={(event) => setContact({ ...contact, phone: event.target.value })} /></label>
          <button type="button" className="button button-primary" onClick={() => saveSettings({ email: contact.email, phone: contact.phone }, 'Saved.')}>Save</button>
        </div>
        <p className="notif-sub">Leave email empty to use your login ({loginEmail}). Texts need a mobile number.</p>
        <div className="notif-actions">
          <label className="notif-check">
            <input type="checkbox" checked={settings.desktop !== false} onChange={(event) => saveSettings({ desktop: event.target.checked })} />
            Pop-up alerts on this computer
          </label>
          <button type="button" className="admin-link-button" onClick={() => test({})}>Send a test to my bell</button>
          <button type="button" className="admin-link-button" onClick={() => test({ email: true })}>Test email</button>
          <button type="button" className="admin-link-button" onClick={() => test({ text: true })}>Test text</button>
        </div>

        <h3>Built-in alerts</h3>
        <table className="notif-table">
          <tbody>
            {Object.entries(builtIn).map(([type, label]) => (
              <tr key={type}>
                <th scope="row">{label}</th>
                <td><ChannelBoxes value={settings.builtIn[type]} onChange={(value) => saveSettings({ builtIn: { [type]: value } })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="admin-card">
        <div className="notif-head">
          <div>
            <h2>Notifications when things change</h2>
            <p className="notif-sub">
              Get told when an order is placed, paid or changes status, something runs out, or a customer starts a chat.
              {canManage ? ' Team notifications go to the people you choose; mark them Required so nobody can turn them off.' : ' Team notifications are set by owners and managers.'}
            </p>
          </div>
          {!form ? <button type="button" className="button button-primary" onClick={startNew}>+ New notification</button> : null}
        </div>

        {form ? (
          <form className="notif-form" onSubmit={saveRule}>
            <h3>{editingId ? 'Edit notification' : 'New notification'}</h3>
            {canManage ? (
              <div className="notif-segment" role="radiogroup" aria-label="Who it is for">
                {[['team', 'Team notification'], ['personal', 'Just for me']].map(([value, label]) => (
                  <label key={value} className={form.scope === value ? 'is-on' : ''}>
                    <input type="radio" name="scope" value={value} checked={form.scope === value} disabled={Boolean(editingId)} onChange={() => setForm({ ...form, scope: value })} />
                    {label}
                  </label>
                ))}
              </div>
            ) : null}
            <label className="admin-field">
              <span>When</span>
              <select value={form.event} onChange={(event) => setForm({ ...form, event: event.target.value })}>
                {Object.entries(events).map(([value, entry]) => <option key={value} value={value}>{entry.label}</option>)}
              </select>
            </label>
            {form.event === 'order.status' ? (
              <fieldset className="notif-fieldset">
                <legend>Which statuses</legend>
                <span className="notif-chips">
                  {statuses.map((status) => (
                    <label key={status.value} className={`notif-chip${form.statuses.includes(status.value) ? ' is-on' : ''}`}>
                      <input type="checkbox" checked={form.statuses.includes(status.value)} onChange={() => toggleStatus(status.value)} />
                      {status.label}
                    </label>
                  ))}
                </span>
              </fieldset>
            ) : null}
            {form.event.startsWith('order.') ? (
              <div className="notif-add-row">
                <label className="admin-field">
                  <span>Orders</span>
                  <select value={form.fulfillment} onChange={(event) => setForm({ ...form, fulfillment: event.target.value })}>
                    <option value="">Pickup and delivery</option>
                    <option value="pickup">Pickup only</option>
                    <option value="delivery">Delivery only</option>
                  </select>
                </label>
                <label className="admin-field">
                  <span>Only orders of at least ($)</span>
                  <input type="number" min="0" step="0.01" value={form.minTotal} placeholder="Any amount" onChange={(event) => setForm({ ...form, minTotal: event.target.value })} />
                </label>
              </div>
            ) : null}
            <label className="admin-field">
              <span>Name</span>
              <input type="text" value={form.name} maxLength={100} placeholder={events[form.event]?.label} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </label>
            <label className="admin-field">
              <span>Message (optional)</span>
              <input type="text" value={form.title} maxLength={200} placeholder="Leave empty for the standard wording" onChange={(event) => setForm({ ...form, title: event.target.value })} />
              <small>Fill-ins: {events[form.event]?.vars.map((name) => `{${name}}`).join(' ')}</small>
            </label>
            <div className="admin-field">
              <span>Send by</span>
              <ChannelBoxes value={form.channels} onChange={(channels) => setForm({ ...form, channels })} />
            </div>
            {form.scope === 'team' ? (
              <>
                <label className="admin-field">
                  <span>Send to</span>
                  <select value={form.recipients.type} onChange={(event) => setForm({ ...form, recipients: { type: event.target.value, ids: [] } })}>
                    <option value="everyone">Everyone</option>
                    <option value="roles">By role</option>
                    <option value="groups">Groups</option>
                    <option value="people">Specific people</option>
                  </select>
                </label>
                {form.recipients.type !== 'everyone' ? (
                  <span className="notif-chips">
                    {(form.recipients.type === 'roles'
                      ? [['owner', 'Owners'], ['manager', 'Managers'], ['staff', 'Staff']]
                      : form.recipients.type === 'groups'
                        ? groups.map((group) => [group._id, group.name])
                        : team.map((person) => [person._id, person.name])
                    ).map(([id, label]) => (
                      <label key={id} className={`notif-chip${form.recipients.ids.includes(id) ? ' is-on' : ''}`}>
                        <input type="checkbox" checked={form.recipients.ids.includes(id)} onChange={() => toggleRecipient(id)} />
                        {label}
                      </label>
                    ))}
                    {form.recipients.type === 'groups' && !groups.length ? <small>No groups yet. Make them under Team groups.</small> : null}
                  </span>
                ) : null}
                <label className="notif-check">
                  <input type="checkbox" checked={form.required} onChange={(event) => setForm({ ...form, required: event.target.checked })} />
                  Required: people can't turn it off
                </label>
                <label className="notif-check">
                  <input type="checkbox" checked={form.alwaysDeliver} onChange={(event) => setForm({ ...form, alwaysDeliver: event.target.checked })} />
                  Always deliver, even when someone has silenced notifications
                </label>
              </>
            ) : null}
            <label className="notif-check">
              <input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} />
              On
            </label>
            <div className="notif-actions">
              <button type="submit" className="button button-primary">{editingId ? 'Save' : 'Add notification'}</button>
              <button type="button" className="button" onClick={() => setForm(null)}>Cancel</button>
            </div>
          </form>
        ) : null}

        {!rules.length ? <p className="empty-state">No notifications yet.</p> : null}
        <ul className="notif-rules">
          {rules.map((rule) => (
            <li key={rule._id} className={rule.active === false || rule.muted ? 'is-off' : ''}>
              <div className="notif-rule-main">
                <strong>{rule.name}</strong>
                <span className="notif-tags">
                  <span className={`notif-tag ${rule.scope === 'team' ? 'is-team' : ''}`}>{rule.scope === 'team' ? 'Team' : 'Mine'}</span>
                  {rule.required ? <span className="notif-tag is-required">Required</span> : null}
                  {rule.alwaysDeliver ? <span className="notif-tag">Ignores silence</span> : null}
                  {rule.active === false ? <span className="notif-tag">Off</span> : null}
                  {rule.muted ? <span className="notif-tag">Turned off for me</span> : null}
                </span>
                <small>{describe(rule)}</small>
                <small>{channelsText(rule.channels)} → {who(rule)}</small>
              </div>
              <div className="notif-row-actions">
                {rule.scope === 'team' && !rule.required ? (
                  <button type="button" className="admin-link-button" onClick={() => run(`/notification-rules/${rule._id}/mute`, { method: 'POST', body: { muted: !rule.muted } })}>
                    {rule.muted ? 'Turn on for me' : 'Turn off for me'}
                  </button>
                ) : null}
                {canEdit(rule) ? (
                  <>
                    <button type="button" className="admin-link-button" onClick={() => startEdit(rule)}>Edit</button>
                    <button type="button" className="admin-link-button" onClick={() => removeRule(rule)}>Delete</button>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </section>

      {deliveries.length ? (
        <section className="admin-card">
          <h2>Recent emails and texts to me</h2>
          <ul className="notif-list">
            {deliveries.map((entry) => (
              <li key={entry._id}>
                <span><strong>{entry.title}</strong> · {when(entry.createdAt)}</span>
                <small>{Object.entries(entry.outcomes || {}).map(([channel, outcome]) => `${channel}: ${outcome}`).join(' · ')}</small>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

export default NotificationsPanel;
