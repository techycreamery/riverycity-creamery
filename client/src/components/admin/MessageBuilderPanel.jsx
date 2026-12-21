import React, { useCallback, useEffect, useRef, useState } from 'react';
import PaneDivider from './PaneDivider';
import { shortDate } from './adminApi';

// Marketing → Message builder: every email and text customers get.
// - Built-in messages (order confirmed, reminders, sign-in links…): change the
//   words, or paste your own HTML email. "Back to original" undoes it.
// - Automatic messages: new emails/texts sent when an order moves to a status.
// The preview uses the most recent order, exactly as it would be sent.

const STATUS = { queued: 'Waiting', sending: 'Sending', accepted: 'Sent', delivered: 'Delivered', 'dry-run': 'Not sent (sending is off)', suppressed: 'Skipped', failed: 'Failed' };
const REASONS = { 'status-changed': 'order had moved on', 'no-consent': 'no consent', 'order-unavailable': 'order missing', expired: 'too late', 'phone-opted-out': 'texted STOP', 'test-payment': 'test order', 'order-cancelled': 'cancelled', 'message-removed': 'message turned off' };
const VAR_HELP = {
  first: 'first name', last: 'last name', name: 'full name', order: 'order number', total: 'order total', due: 'amount still owed',
  status: 'order status', method: 'pickup or delivery', Method: 'Pickup or Delivery', when: 'pickup/delivery time', address: 'delivery address (or the shop)',
  items: 'what they ordered', link: 'their order on the website', payLink: 'payment link', rateLink: 'rating link', site: 'the website',
  code: 'sign-in code', max: 'texts per month'
};
const DELAYS = [['0', 'Right away'], ['15', '15 minutes'], ['30', '30 minutes'], ['60', '1 hour'], ['180', '3 hours'], ['720', '12 hours'], ['1440', '1 day'], ['2880', '2 days'], ['10080', '1 week']];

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
  ...blankAutomation(), ...entry, delayMinutes: String(entry.delayMinutes || 0),
  email: { ...blankAutomation().email, ...(entry.email || {}), on: Boolean(entry.email?.on) },
  sms: { ...blankAutomation().sms, ...(entry.sms || {}), on: Boolean(entry.sms?.on) }
});

// The email preview, drawn in an isolated frame so pasted HTML can't affect the back office.
function EmailFrame({ html }) {
  return <iframe className="messages-preview-frame" title="Email preview" sandbox="" srcDoc={html || '<p style="font-family:sans-serif;color:#888;padding:20px">Nothing to show yet.</p>'} />;
}

function EmailEditor({ email, onChange, vars, allowButton, links }) {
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
              <label className="admin-inline-check">
                <input type="checkbox" checked={email.includeOrder} onChange={(event) => set('includeOrder', event.target.checked)} /> Show the order
              </label>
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
          : { automation: { ...form, delayMinutes: Number(form.delayMinutes) } };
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
      setForm({ email: entry.email ? { ...entry.email } : null, sms: entry.sms ? { ...entry.sms } : null });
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
  const statusLabel = (value) => data.statuses.find((status) => status.value === value)?.label || value;

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNote('');
    try {
      if (selected.type === 'built') {
        const payload = await request(`/message-builder/built-in/${selected.id}`, { method: 'PUT', body: form });
        setForm({ email: payload.message.email, sms: payload.message.sms });
        setNote('Saved. New messages use these words.');
      } else {
        const body = { ...form, delayMinutes: Number(form.delayMinutes) };
        const payload = selected.id
          ? await request(`/message-builder/auto/${selected.id}`, { method: 'PUT', body })
          : await request('/message-builder/auto', { method: 'POST', body });
        setSelected({ type: 'auto', id: payload.automation._id });
        setForm(toAutoForm(payload.automation));
        setNote(payload.automation.enabled ? `Saved. Sent when an order moves to ${statusLabel(payload.automation.status)}.` : 'Saved. It is off, so nothing is sent.');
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
      setForm({ email: payload.message.email, sms: payload.message.sms });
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
    <div className={`admin-split${form ? '' : ' is-single'}`}>
      <div className="admin-card admin-split-list">
        <div className="admin-panel-head">
          <h2>Message builder</h2>
          <button type="button" className="admin-button admin-button-primary" onClick={() => open('auto', null)}>+ New message</button>
        </div>
        <p className="admin-muted">
          Every email and text customers get. Change the words, paste your own HTML, or add messages for order statuses.
          {data.live ? '' : ' Sending is switched off on the server right now, so messages are recorded but not sent.'}
        </p>
        <h3 className="messages-group">Sent when an order changes</h3>
        {!data.automations.length ? (
          <div className="rewards-templates">
            <p className="admin-muted">None yet. Start from one of these:</p>
            {IDEAS.map((idea) => <button key={idea.label} type="button" className="admin-button" onClick={() => open('auto', idea.make())}>{idea.label}</button>)}
          </div>
        ) : null}
        <div className="admin-rows">
          {data.automations.map((entry) => (
            <button key={entry._id} type="button" className={`admin-row${selected?.id === entry._id ? ' is-selected' : ''}${entry.enabled ? '' : ' is-muted'}`} onClick={() => open('auto', entry)}>
              <span className="admin-row-main">
                <strong>{entry.name}</strong>
                <span>
                  When an order is {statusLabel(entry.status)}{entry.fulfillment !== 'any' ? ` (${entry.fulfillment} only)` : ''}
                  {entry.delayMinutes ? `, after ${DELAYS.find(([value]) => Number(value) === entry.delayMinutes)?.[1] || `${entry.delayMinutes} min`}` : ''}
                </span>
                <span>{[entry.email?.on && 'Email', entry.sms?.on && 'Text'].filter(Boolean).join(' + ')}</span>
              </span>
              <span className="admin-row-side">
                <span className={`admin-pill ${entry.enabled ? 'admin-pill-completed' : 'admin-pill-cancelled'}`}>{entry.enabled ? 'On' : 'Off'}</span>
              </span>
            </button>
          ))}
        </div>
        <h3 className="messages-group">Built in</h3>
        <div className="admin-rows">
          {data.builtIn.map((entry) => (
            <button key={entry.id} type="button" className={`admin-row${selected?.id === entry.id ? ' is-selected' : ''}`} onClick={() => open('built', entry)}>
              <span className="admin-row-main">
                <strong>{entry.name}</strong>
                <span>{entry.when}</span>
                <span>{[entry.email && 'Email', entry.sms && 'Text'].filter(Boolean).join(' + ')}</span>
              </span>
              <span className="admin-row-side">
                {entry.changed ? <span className="admin-pill admin-pill-ready">Changed</span> : <span className="messages-original">Original</span>}
              </span>
            </button>
          ))}
        </div>
        {data.recent?.length ? (
          <details className="rating-requests-log">
            <summary>Recently sent automatic messages ({data.recent.length})</summary>
            <ul className="admin-history">
              {data.recent.map((entry, index) => (
                <li key={index}>
                  <span>{shortDate(entry.sentAt || entry.sendAfter)}</span> {entry.name} · #{entry.orderRef} · {entry.kind} to {entry.to} · {STATUS[entry.status] || entry.status}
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

          {builtIn ? (
            <>
              <p className="admin-muted">{builtIn.when}.{builtIn.note ? ` ${builtIn.note}` : ''}</p>
              {form.email ? (
                <fieldset className="messages-channel">
                  <legend>Email</legend>
                  <EmailEditor email={form.email} onChange={(email) => set('email', email)} vars={builtIn.vars} />
                </fieldset>
              ) : null}
              {form.sms ? (
                <fieldset className="messages-channel">
                  <legend>Text</legend>
                  <label>
                    Text message
                    <textarea rows={3} value={form.sms.text} onChange={(event) => set('sms', { ...form.sms, text: event.target.value })} />
                  </label>
                  {!form.email ? <VarHelp vars={builtIn.vars} /> : null}
                </fieldset>
              ) : null}
            </>
          ) : (
            <>
              <label>
                Name (only staff see this)
                <input value={form.name} onChange={(event) => set('name', event.target.value)} placeholder="Ready for pickup" />
              </label>
              <label className="admin-inline-check">
                <input type="checkbox" checked={form.enabled} onChange={(event) => set('enabled', event.target.checked)} /> On
              </label>
              <div className="admin-field-row">
                <label>
                  When an order moves to
                  <select value={form.status} onChange={(event) => set('status', event.target.value)}>
                    {data.statuses.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
                  </select>
                </label>
                <label>
                  For
                  <select value={form.fulfillment} onChange={(event) => set('fulfillment', event.target.value)}>
                    <option value="any">Pickup and delivery</option>
                    <option value="pickup">Pickup only</option>
                    <option value="delivery">Delivery only</option>
                  </select>
                </label>
                <label>
                  Send
                  <select value={form.delayMinutes} onChange={(event) => set('delayMinutes', event.target.value)}>
                    {DELAYS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
              </div>
              {Number(form.delayMinutes) ? <p className="admin-muted">If the order has moved to another status by then, it isn't sent.</p> : null}
              <fieldset className="messages-channel">
                <legend>
                  <label className="admin-inline-check">
                    <input type="checkbox" checked={form.email.on} onChange={(event) => set('email', { ...form.email, on: event.target.checked })} /> Email
                  </label>
                </legend>
                {form.email.on ? <EmailEditor email={form.email} onChange={(email) => set('email', email)} vars={data.vars} allowButton links={data.links} /> : null}
              </fieldset>
              <fieldset className="messages-channel">
                <legend>
                  <label className="admin-inline-check">
                    <input type="checkbox" checked={form.sms.on} onChange={(event) => set('sms', { ...form.sms, on: event.target.checked })} /> Text
                  </label>
                </legend>
                {form.sms.on ? (
                  <>
                    <label>
                      Text message
                      <textarea rows={3} value={form.sms.text} onChange={(event) => set('sms', { ...form.sms, text: event.target.value })} />
                    </label>
                    <p className="admin-muted">Only to customers who said yes to order texts. "Reply STOP to opt out." is added if you leave it out. Not sent overnight (quiet hours).</p>
                    {!form.email.on ? <VarHelp vars={data.vars} /> : null}
                  </>
                ) : null}
              </fieldset>
            </>
          )}

          <div className="messages-preview">
            <h3>Preview <span className="admin-muted">(order #{data.sample.ref})</span></h3>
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
