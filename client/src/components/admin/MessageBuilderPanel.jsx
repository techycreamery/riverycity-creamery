import React, { useCallback, useEffect, useRef, useState } from 'react';
import PaneDivider from './PaneDivider';
import { shortDate } from './adminApi';
import './messageBuilder.css';

// Marketing → Message builder: every email and text customers get, in one list.
// Each one shows what sends it (its trigger), when, and whether it's on.
// - Built-in messages: change the words, when they go, or turn them off (sign-in
//   messages stay on). "Back to original" undoes the words.
// - Messages staff add: pick a trigger, like an order status or a refund.
// The preview uses the most recent order (and made-up rewards), as it would be sent.

const STATUS = { queued: 'Waiting', sending: 'Sending', accepted: 'Sent', delivered: 'Delivered', 'dry-run': 'Not sent (sending is off)', suppressed: 'Skipped', failed: 'Failed' };
const REASONS = { 'status-changed': 'order had moved on', 'no-consent': 'no consent', 'order-unavailable': 'order missing', expired: 'too late', 'phone-opted-out': 'texted STOP', 'test-payment': 'test order', 'order-cancelled': 'cancelled', 'message-removed': 'message turned off', claimed: 'already claimed or used' };
const VAR_HELP = {
  first: 'first name', last: 'last name', name: 'full name', order: 'order number', total: 'order total', due: 'amount still owed',
  status: 'order status', method: 'pickup or delivery', Method: 'Pickup or Delivery', when: 'pickup/delivery time', address: 'delivery address (or the shop)',
  items: 'what they ordered', link: 'their order on the website', payLink: 'payment link', rateLink: 'rating link', site: 'the website',
  code: 'sign-in code', max: 'texts per month',
  refund: 'amount refunded', refundMethod: 'how: “back to your card”, “as store credit”…', refundWhen: 'when to expect it', refundReason: 'the reason staff typed',
  credit: 'credit added', creditBalance: 'store credit balance', creditReason: 'the reason staff typed',
  points: 'their balance, like “120 points”', rewards: 'list of what they can claim', reward: 'the reward', rewardHow: 'how to claim or use it', next: 'how far to the next reward', plan: 'rewards plan name'
};
const DELAYS = [['0', 'Right away'], ['15', '15 minutes'], ['30', '30 minutes'], ['60', '1 hour'], ['180', '3 hours'], ['720', '12 hours'], ['1440', '1 day'], ['2880', '2 days'], ['10080', '1 week']];
const DAY_CHOICES = [1, 2, 3, 5, 7, 10, 14, 21, 30, 45, 60, 90];
// Starting button words, swapped when the trigger changes unless staff wrote their own.
const STOCK_LABELS = ['', 'See your order', 'Log in to claim', 'Open my account'];
// Settings that say when a message goes, shared by built-in and staff-made ones.
const TIMING = ['delayMinutes', 'gapDays', 'afterDays', 'everyDays', 'maxTimes', 'include'];
const timingOf = (entry) => Object.fromEntries(TIMING.filter((name) => entry[name] !== undefined).map((name) => [name, name === 'delayMinutes' ? String(entry[name] || 0) : entry[name]]));
const forServer = (form) => ({ ...form, delayMinutes: Number(form.delayMinutes || 0) });

const blankAutomation = () => ({
  name: '', enabled: true, event: 'order.status', status: 'Ready', fulfillment: 'any', delayMinutes: '0',
  email: { on: true, mode: 'text', subject: '', headline: '', text: '', html: '', includeOrder: true, buttonLabel: 'See your order', buttonLink: 'link' },
  sms: { on: false, text: '' }
});
const IDEAS = [
  { label: 'Ready for pickup', make: () => ({ ...blankAutomation(), name: 'Ready for pickup', status: 'Ready', fulfillment: 'pickup',
    email: { ...blankAutomation().email, subject: 'Order #{order} is ready!', headline: 'Come and get it', text: 'Hi {first}, your order is packed and waiting in the freezer.\n\nPickup: {when}' },
    sms: { on: true, text: 'Steel Barrel Creamery: {first}, order #{order} is ready for pickup!' } }) },
  { label: 'Out for delivery', make: () => ({ ...blankAutomation(), name: 'Out for delivery', status: 'Out for Delivery', fulfillment: 'delivery',
    email: { ...blankAutomation().email, on: false }, sms: { on: true, text: 'Steel Barrel Creamery: {first}, order #{order} is on its way! Please have room in the freezer.' } }) },
  { label: 'Order cancelled', make: () => ({ ...blankAutomation(), name: 'Order cancelled', status: 'Cancelled',
    email: { ...blankAutomation().email, subject: 'Order #{order} was cancelled', headline: 'Order cancelled', text: 'Hi {first}, order #{order} has been cancelled. If you paid, your refund is on its way.\n\nQuestions? Just reply to this email.', includeOrder: false, buttonLink: 'site', buttonLabel: 'Visit the shop' } }) }
];

const toAutoForm = (entry) => ({
  ...blankAutomation(), ...entry, status: entry.status || 'Ready', delayMinutes: String(entry.delayMinutes || 0),
  email: { ...blankAutomation().email, ...(entry.email || {}), on: Boolean(entry.email?.on) },
  sms: { ...blankAutomation().sms, ...(entry.sms || {}), on: Boolean(entry.sms?.on) }
});

const toBuiltForm = (entry) => ({
  enabled: entry.enabled, ...timingOf(entry),
  email: entry.email ? { ...entry.email } : null, sms: entry.sms ? { ...entry.sms } : null
});

const channelsOf = (entry) => [entry.email && entry.email.on !== false && 'Email', entry.sms && entry.sms.on !== false && 'Text'].filter(Boolean).join(' + ');

function DaysSelect({ label, value, onChange, prefix = '' }) {
  const choices = DAY_CHOICES.includes(Number(value)) ? DAY_CHOICES : [...DAY_CHOICES, Number(value)].sort((a, b) => a - b);
  return (
    <label>
      {label}
      <select value={value} onChange={(event) => onChange(Number(event.target.value))}>
        {choices.map((days) => <option key={days} value={days}>{prefix}{days === 1 ? '1 day' : `${days} days`}</option>)}
      </select>
    </label>
  );
}

// "When it's sent": what sets it off, who gets it, and when it goes.
function WhenSection({ data, builtIn, form, set, onEvent }) {
  const eventId = builtIn ? builtIn.event : form.event;
  const event = data.events[eventId];
  const delays = DELAYS.some(([value]) => value === String(form.delayMinutes)) ? DELAYS : [...DELAYS, [String(form.delayMinutes), `${form.delayMinutes} minutes`]];
  return (
    <fieldset className="messages-channel">
      <legend>When it’s sent</legend>
      {builtIn ? (
        <dl className="messages-when">
          <div><dt>Trigger</dt><dd>{builtIn.trigger}</dd></div>
          <div><dt>Goes to</dt><dd>{builtIn.audience}</dd></div>
          {!event ? <div><dt>Timing</dt><dd>{builtIn.timing}</dd></div> : null}
        </dl>
      ) : (
        <>
          <div className="admin-field-row">
            <label>
              Trigger
              <select value={form.event} onChange={(change) => onEvent(change.target.value)}>
                {Object.entries(data.events).map(([value, entry]) => <option key={value} value={value}>{entry.label}</option>)}
              </select>
            </label>
            {form.event === 'order.status' ? (
              <label>
                Status
                <select value={form.status} onChange={(change) => set('status', change.target.value)}>
                  {data.statuses.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
                </select>
              </label>
            ) : null}
            {event.order ? (
              <label>
                For
                <select value={form.fulfillment} onChange={(change) => set('fulfillment', change.target.value)}>
                  <option value="any">Pickup and delivery</option>
                  <option value="pickup">Pickup only</option>
                  <option value="delivery">Delivery only</option>
                </select>
              </label>
            ) : null}
          </div>
          <p className="admin-muted">Goes to: {event.marketing ? 'customers who said yes to marketing emails' : event.audience.replace(/^The/, 'the')}.</p>
        </>
      )}
      {event && eventId !== 'rewards.reminder' ? (
        <div className="admin-field-row">
          <label>
            Send
            <select value={String(form.delayMinutes)} onChange={(change) => set('delayMinutes', change.target.value)}>
              {delays.map(([value, label]) => <option key={value} value={value}>{value === '0' ? label : `${label} later`}</option>)}
            </select>
          </label>
          {eventId === 'points.available' ? <DaysSelect label="At most once every" value={form.gapDays ?? 7} onChange={(value) => set('gapDays', value)} /> : null}
        </div>
      ) : null}
      {eventId === 'rewards.reminder' ? (
        <div className="admin-field-row">
          <label>
            Remind about
            <select value={form.include || 'any'} onChange={(change) => set('include', change.target.value)}>
              <option value="any">Any points or rewards</option>
              <option value="claimable">Only rewards ready to claim</option>
            </select>
          </label>
          <DaysSelect label="First reminder after" value={form.afterDays ?? 14} onChange={(value) => set('afterDays', value)} />
          <DaysSelect label="Then every" value={form.everyDays ?? 14} onChange={(value) => set('everyDays', value)} />
          <label>
            Reminders at most
            <input type="number" min="1" max="12" value={form.maxTimes ?? 3} onChange={(change) => set('maxTimes', change.target.value)} />
          </label>
        </div>
      ) : null}
      {eventId === 'order.status' && Number(form.delayMinutes) ? <p className="admin-muted">If the order has moved to another status by then, it isn’t sent.</p> : null}
      {event?.marketing ? <p className="admin-muted">A marketing email: only to customers who said yes and confirmed their address, never overnight, with an unsubscribe link. If they claim or use what’s waiting first, it isn’t sent.</p> : null}
      {builtIn?.note ? <p className="admin-muted">{builtIn.note}</p> : null}
      {builtIn?.locked ? (
        <p className="messages-locked"><strong>Always on.</strong> {builtIn.locked}</p>
      ) : (
        <label className="admin-inline-check">
          <input type="checkbox" checked={form.enabled} onChange={(change) => set('enabled', change.target.checked)} /> On
        </label>
      )}
      {eventId === 'rewards.reminder' && form.enabled ? <p className="admin-muted">Customers whose points or rewards have already waited this long get their first reminder soon after you turn this on.</p> : null}
    </fieldset>
  );
}

// The email preview, drawn in an isolated frame so pasted HTML can't affect the back office.
function EmailFrame({ html }) {
  return <iframe className="messages-preview-frame" title="Email preview" sandbox="" srcDoc={html || '<p style="font-family:sans-serif;color:#888;padding:20px">Nothing to show yet.</p>'} />;
}

function EmailEditor({ email, onChange, vars, allowButton, allowOrder = true, links }) {
  const set = (name, value) => onChange({ ...email, [name]: value });
  const fileRef = useRef(null);
  const loadFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) onChange({ ...email, mode: 'html', html: await file.text() });
  };
  return (
    <div className="messages-email">
      <label>
        Subject
        <input value={email.subject} onChange={(event) => set('subject', event.target.value)} />
      </label>
      <div className="messages-mode" role="radiogroup" aria-label="How the email is written">
        <button type="button" className={email.mode !== 'html' ? 'is-active' : ''} onClick={() => set('mode', 'text')}>Write it</button>
        <button type="button" className={email.mode === 'html' ? 'is-active' : ''} onClick={() => set('mode', 'html')}>Paste HTML</button>
      </div>
      {email.mode === 'html' ? (
        <>
          <label>
            Email HTML
            <textarea className="messages-html" rows={12} spellCheck={false} value={email.html} onChange={(event) => set('html', event.target.value)} placeholder="<html>…</html>" />
          </label>
          <div className="messages-html-tools">
            <button type="button" className="admin-button" onClick={() => fileRef.current?.click()}>Load an .html file…</button>
            <input ref={fileRef} type="file" accept=".html,.htm,text/html" hidden onChange={loadFile} />
            <span className="admin-muted">Fill-ins work in HTML too. Keep a plain-text version below for email apps that don't show HTML.</span>
          </div>
          <label>
            Plain-text version
            <textarea rows={4} value={email.text} onChange={(event) => set('text', event.target.value)} />
          </label>
        </>
      ) : (
        <>
          {'headline' in email ? (
            <label>
              Headline
              <input value={email.headline || ''} onChange={(event) => set('headline', event.target.value)} placeholder="Big words at the top" />
            </label>
          ) : null}
          <label>
            Email
            <textarea rows={7} value={email.text} onChange={(event) => set('text', event.target.value)} />
          </label>
          {allowButton ? (
            <div className="admin-field-row">
              <label>
                Button goes to
                <select value={email.buttonLink} onChange={(event) => set('buttonLink', event.target.value)}>
                  {Object.entries(links).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              {email.buttonLink ? (
                <label>
                  Button words
                  <input value={email.buttonLabel} onChange={(event) => set('buttonLabel', event.target.value)} />
                </label>
              ) : null}
              {allowOrder ? (
                <label className="admin-inline-check">
                  <input type="checkbox" checked={Boolean(email.includeOrder)} onChange={(event) => set('includeOrder', event.target.checked)} /> Show the order
                </label>
              ) : null}
            </div>
          ) : null}
        </>
      )}
      <VarHelp vars={vars} />
    </div>
  );
}

function VarHelp({ vars }) {
  return (
    <details className="messages-vars">
      <summary>Fill-ins</summary>
      <ul>
        {vars.map((name) => <li key={name}><code>{`{${name}}`}</code> {VAR_HELP[name] || ''}</li>)}
      </ul>
    </details>
  );
}

function MessageBuilderPanel({ request }) {
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState(null); // { type: 'built' | 'auto', id }
  const [form, setForm] = useState(null);
  const [preview, setPreview] = useState(null);
  const [testTo, setTestTo] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await request('/message-builder'));
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);
  useEffect(() => {
    load();
  }, [load]);

  // Refresh the preview a moment after typing stops.
  useEffect(() => {
    if (!form || !selected) return undefined;
    const timer = setTimeout(async () => {
      try {
        const body = selected.type === 'built'
          ? { builtIn: selected.id, email: form.email || undefined, sms: form.sms || undefined }
          : { automation: forServer(form) };
        setPreview(await request('/message-builder/preview', { method: 'POST', body }));
      } catch {
        setPreview(null);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [form, selected, request]);

  const open = (type, entry) => {
    setNote('');
    setError('');
    setPreview(null);
    if (type === 'built') {
      setSelected({ type, id: entry.id });
      setForm(toBuiltForm(entry));
    } else {
      setSelected({ type, id: entry?._id || '' });
      setForm(entry?._id ? toAutoForm(entry) : entry || blankAutomation());
    }
  };
  const close = () => {
    setSelected(null);
    setForm(null);
    setPreview(null);
  };

  if (!data) return error ? <p className="account-error">{error}</p> : <p className="admin-muted">Loading…</p>;
  const builtIn = selected?.type === 'built' ? data.builtIn.find((entry) => entry.id === selected.id) : null;
  const event = form ? data.events[builtIn ? builtIn.event : form.event] : null; // null for order confirmed, sign-in…
  const vars = event ? event.vars : builtIn?.vars || [];
  // Built in and staff made, in one list.
  const messages = [
    ...data.builtIn.map((entry) => ({ type: 'built', id: entry.id, entry })),
    ...data.automations.map((entry) => ({ type: 'auto', id: entry._id, entry }))
  ];

  // Another trigger has other fill-ins and buttons, so what doesn't fit is dropped.
  const changeEvent = (value) => setForm((current) => {
    const next = data.events[value];
    const link = next.links[current.email.buttonLink] !== undefined ? current.email.buttonLink : 'link';
    return {
      ...current, event: value,
      email: { ...current.email, on: current.email.on || !next.sms, buttonLink: link, buttonLabel: STOCK_LABELS.includes(current.email.buttonLabel) ? (next.marketing ? 'Log in to claim' : next.order ? 'See your order' : 'Open my account') : current.email.buttonLabel, includeOrder: Boolean(next.order) && current.email.includeOrder },
      sms: { ...current.sms, on: Boolean(next.sms) && current.sms.on }
    };
  });

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNote('');
    try {
      if (selected.type === 'built') {
        const payload = await request(`/message-builder/built-in/${selected.id}`, { method: 'PUT', body: forServer(form) });
        setForm(toBuiltForm(payload.message));
        setNote(payload.message.enabled ? 'Saved. New messages use this.' : 'Saved. It is off, so nothing is sent.');
      } else {
        const body = forServer(form);
        const payload = selected.id
          ? await request(`/message-builder/auto/${selected.id}`, { method: 'PUT', body })
          : await request('/message-builder/auto', { method: 'POST', body });
        setSelected({ type: 'auto', id: payload.automation._id });
        setForm(toAutoForm(payload.automation));
        setNote(payload.automation.enabled ? `Saved. Trigger: ${payload.automation.trigger}.` : 'Saved. It is off, so nothing is sent.');
      }
      load();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    if (!window.confirm(`Put "${builtIn.name}" back to its original words?`)) return;
    try {
      const payload = await request(`/message-builder/built-in/${selected.id}`, { method: 'DELETE' });
      setForm(toBuiltForm(payload.message));
      setNote('Back to the original words.');
      load();
    } catch (resetError) {
      setError(resetError.message);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Remove "${form.name}"? Messages already waiting to send are skipped.`)) return;
    try {
      await request(`/message-builder/auto/${selected.id}`, { method: 'DELETE' });
      close();
      load();
    } catch (removeError) {
      setError(removeError.message);
    }
  };

  const sendTest = async () => {
    setError('');
    setNote('');
    try {
      await request('/message-builder/test', { method: 'POST', body: { to: testTo, subject: preview?.subject, html: preview?.html } });
      setNote(`Test sent to ${testTo}.`);
    } catch (testError) {
      setError(testError.message);
    }
  };

  const set = (name, value) => setForm((current) => ({ ...current, [name]: value }));

  return (
    <div className={`admin-split messages-split${form ? '' : ' is-single'}`}>
      <div className="admin-card admin-split-list">
        <div className="admin-panel-head">
          <h2>Message builder</h2>
          <button type="button" className="admin-button admin-button-primary" onClick={() => open('auto', null)}>+ New message</button>
        </div>
        <p className="admin-muted">
          Every email and text customers get. Open one to change its words or when it’s sent, or to turn it off. Add your own for any trigger.
          {data.live ? '' : ' Sending is switched off on the server right now, so messages are recorded but not sent.'}
        </p>
        <div className="admin-rows">
          {messages.map(({ type, id, entry }) => (
            <button key={`${type}:${id}`} type="button" className={`admin-row${selected?.type === type && selected.id === id ? ' is-selected' : ''}${entry.enabled ? '' : ' is-muted'}`} onClick={() => open(type, entry)}>
              <span className="admin-row-main">
                <strong>{entry.name}</strong>
                <span className="messages-trigger">{entry.trigger}</span>
                <span>{entry.timing}</span>
                <span>{channelsOf(entry)}{entry.marketing ? ' · Marketing' : ''}{type === 'auto' ? ' · Added by staff' : entry.changed ? ' · Words changed' : ''}</span>
              </span>
              <span className="admin-row-side">
                <span className={`admin-pill ${entry.enabled ? 'admin-pill-completed' : 'admin-pill-cancelled'}`}>{entry.locked ? 'Always on' : entry.enabled ? 'On' : 'Off'}</span>
              </span>
            </button>
          ))}
        </div>
        {!data.automations.length ? (
          <div className="rewards-templates">
            <p className="admin-muted">Add one of these:</p>
            {IDEAS.map((idea) => <button key={idea.label} type="button" className="admin-button" onClick={() => open('auto', idea.make())}>{idea.label}</button>)}
          </div>
        ) : null}
        {data.recent?.length ? (
          <details className="rating-requests-log">
            <summary>Recently sent automatic messages ({data.recent.length})</summary>
            <ul className="admin-history">
              {data.recent.map((entry, index) => (
                <li key={index}>
                  <span>{shortDate(entry.sentAt || entry.sendAfter)}</span> {entry.name}{entry.orderRef ? ` · #${entry.orderRef}` : ''} · {entry.kind} to {entry.to} · {STATUS[entry.status] || entry.status}
                  {entry.reason ? ` (${REASONS[entry.reason] || entry.reason})` : ''}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>

      {form ? (
        <form className="admin-card admin-split-detail admin-form-card messages-editor" onSubmit={save}>
          <PaneDivider name="messages" />
          <div className="admin-panel-head">
            <h2>{builtIn ? builtIn.name : selected.id ? form.name || 'Message' : 'New message'}</h2>
            <button type="button" className="admin-button" onClick={close}>Close</button>
          </div>

          {!builtIn ? (
            <label>
              Name (only staff see this)
              <input value={form.name} onChange={(change) => set('name', change.target.value)} placeholder="Ready for pickup" />
            </label>
          ) : null}
          <WhenSection data={data} builtIn={builtIn} form={form} set={set} onEvent={changeEvent} />
          {form.email ? (
            <fieldset className="messages-channel">
              <legend>
                {event?.sms ? (
                  <label className="admin-inline-check">
                    <input type="checkbox" checked={form.email.on} onChange={(change) => set('email', { ...form.email, on: change.target.checked })} /> Email
                  </label>
                ) : 'Email'}
              </legend>
              {form.email.on !== false ? <EmailEditor email={form.email} onChange={(email) => set('email', email)} vars={vars} allowButton={Boolean(event)} allowOrder={Boolean(event?.order)} links={event?.links} /> : null}
            </fieldset>
          ) : null}
          {form.sms && (!event || event.sms) ? (
            <fieldset className="messages-channel">
              <legend>
                {event ? (
                  <label className="admin-inline-check">
                    <input type="checkbox" checked={form.sms.on} onChange={(change) => set('sms', { ...form.sms, on: change.target.checked })} /> Text
                  </label>
                ) : 'Text'}
              </legend>
              {!event || form.sms.on ? (
                <>
                  <label>
                    Text message
                    <textarea rows={3} value={form.sms.text} onChange={(change) => set('sms', { ...form.sms, text: change.target.value })} />
                  </label>
                  {event ? <p className="admin-muted">Only to customers who said yes to order texts. "Reply STOP to opt out." is added if you leave it out. Not sent overnight (quiet hours).</p> : null}
                  {!form.email || form.email.on === false ? <VarHelp vars={vars} /> : null}
                </>
              ) : null}
            </fieldset>
          ) : null}

          <div className="messages-preview">
            <h3>Preview <span className="admin-muted">({event && !event.order ? 'with example details' : `order #${data.sample.ref}`})</span></h3>
            {preview?.sms ? (
              <div className="messages-sms-bubble">
                {preview.sms}
                <span className="admin-muted">{preview.sms.length} characters{preview.sms.length > 160 ? ` · ${Math.ceil(preview.sms.length / 153)} texts` : ''}</span>
              </div>
            ) : null}
            {preview?.html ? (
              <>
                <p className="messages-preview-subject"><strong>Subject:</strong> {preview.subject}</p>
                <EmailFrame html={preview.html} />
                <div className="messages-test">
                  <input type="email" value={testTo} onChange={(event) => setTestTo(event.target.value)} placeholder="you@example.com" aria-label="Send a test to" />
                  <button type="button" className="admin-button" onClick={sendTest} disabled={!testTo}>Send me a test</button>
                </div>
              </>
            ) : null}
          </div>

          <div className="admin-actions">
            <button type="submit" className="admin-button admin-button-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
            {builtIn?.changed ? <button type="button" className="admin-button" onClick={reset}>Back to original</button> : null}
            {!builtIn && selected.id ? <button type="button" className="admin-button admin-button-danger" onClick={remove}>Remove</button> : null}
          </div>
          {note ? <p className="admin-success">{note}</p> : null}
          {error ? <p className="account-error">{error}</p> : null}
        </form>
      ) : null}
    </div>
  );
}

export default MessageBuilderPanel;
