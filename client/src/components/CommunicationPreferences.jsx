import React, { useEffect, useState } from 'react';

export default function CommunicationPreferences({ email = '', standalone = false }) {
  const [address, setAddress] = useState(email);
  const [link] = useState(() => new URLSearchParams(standalone ? window.location.hash.slice(1) : ''));
  const unsubscribe = link.get('unsubscribe');
  const token = unsubscribe || link.get('token') || '';
  const [scope, setScope] = useState(link.get('type') === 'orders' ? 'orders' : 'marketing');
  const [stopped, setStopped] = useState(false);
  useEffect(() => {
    if (token) window.history.replaceState(null, '', window.location.pathname);
  }, [token]);
  const [preferences, setPreferences] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  async function request(path, method = 'GET', body) {
    const response = await fetch(`/api/communications/${path}`, { method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Unable to save preferences.');
    return data;
  }
  useEffect(() => {
    if (!token || unsubscribe) return;
    let active = true;
    request('preferences').then(data => { if (active) { setPreferences(data); setLoaded(true); } }).catch(error => { if (active) setMessage(error.message); });
    return () => { active = false; };
  }, [token, unsubscribe]);
  async function submit(event) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      if (unsubscribe) {
        await request('unsubscribe', 'POST', { scope });
        setStopped(true);
      } else if (preferences) {
        const updated = await request('preferences', 'PATCH', { orderEmail: preferences.orderEmail, orderSms: preferences.orderSms, marketingEmail: preferences.marketingEmail });
        setPreferences(updated); setMessage('Your preferences have been saved to your account record.');
      } else {
        const result = await request('request-access', 'POST', { email: address }); setMessage(result.message);
      }
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }
  // The page's main heading on its own page; a section heading inside the account page.
  const Title = standalone ? 'h1' : 'h2';
  if (unsubscribe) {
    const options = { orders: 'Order confirmations', marketing: 'Marketing emails', both: 'Both types of email' };
    return <section className="account-card communication-preferences">
      <Title>{stopped ? 'You’re unsubscribed' : 'Unsubscribe from emails'}</Title>
      {stopped ? (
        <p role="status">{options[scope]} turned off. We saved your choice.</p>
      ) : (
        <form onSubmit={submit}>
          <p>Which Steel Barrel Creamery emails would you like to stop?</p>
          {Object.entries(options).map(([key, label]) => (
            <label key={key} className="communication-choice">
              <input type="radio" name="unsubscribe" value={key} checked={scope === key}
                disabled={busy} onChange={() => setScope(key)} />
              <span>{label}</span>
            </label>
          ))}
          <button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Saving…' : 'Unsubscribe'}</button>
          {message && <p role="alert">{message} <a href="mailto:hello@steelbarrelcreamery.com?subject=Unsubscribe">Email us to unsubscribe</a></p>}
        </form>
      )}
      <p className="account-helper">Text preferences stay the same. You can still request password resets and support replies.</p>
      <a href="/communication-preferences">Manage all preferences</a>
    </section>;
  }
  const labels = { orderEmail: 'Email order confirmations', orderSms: 'Text order confirmations', marketingEmail: 'Email me flavors, offers, and creamery news' };
  return <section className="account-card communication-preferences">
    <Title>Communication preferences</Title>
    <p>Choose how you hear from Steel Barrel Creamery. Marketing is optional and separate from order confirmations.</p>
    <form onSubmit={submit}>
      {preferences ? <>
        <p>{preferences.email}</p>
        {Object.entries(labels).map(([key, label]) => <label className="communication-choice" key={key}>
          <input type="checkbox" checked={!!preferences[key]} onChange={event => setPreferences(current => ({ ...current, [key]: event.target.checked }))} />
          <span>{label}</span>
        </label>)}
        {preferences.marketingPending && <p>You requested marketing emails at checkout. Select the marketing option and save to confirm your subscription.</p>}
        {preferences.smsBlocked && <p>Texts are stopped. Reply START to our text number before enabling them here.</p>}
        {(preferences.emailBlocked || preferences.marketingBlocked) && <p>An email provider opt-out is also on record. Contact us if you want help restoring delivery.</p>}
        <p className="account-helper">Order texts are sent for orders where you select text confirmation at checkout. Message frequency varies; message and data rates may apply. Reply STOP to stop or HELP for help. Consent is not a condition of purchase. See our <a href="/terms#sms">SMS Terms</a> and <a href="/privacy">Privacy Policy</a>.</p>
        <button className="button button-primary" disabled={busy}>{busy ? 'Saving…' : 'Save preferences'}</button>
      </> : <>
        <p>For your privacy, we’ll email a secure link to view and update your saved preferences.</p>
        <label>Email address<input type="email" required value={address} onChange={event => setAddress(event.target.value)} /></label>
        <button className="button button-primary" disabled={busy || (token && !loaded && !message)}>{busy ? 'Requesting…' : 'Email me a secure link'}</button>
      </>}
    </form>
    <p role="status" aria-live="polite">{message}</p>
    {preferences?.history?.length > 0 && <details><summary>Preference history</summary><ul>
      {preferences.history.map((entry, index) => <li key={entry._id || index}>
        {new Date(entry.at).toLocaleString()} — {entry.source.startsWith('twilio:') ? 'Text opt-out update' : /^(sendgrid|unsubscribe):/.test(entry.source) ? 'Email unsubscribe' : entry.source.startsWith('checkout:') ? 'Checkout choices recorded' : 'Verified account update'}
        <ul>{Object.entries(labels).filter(([key]) => typeof entry.changes?.[key] === 'boolean').map(([key, label]) => <li key={key}>{label}: {entry.changes[key] ? 'Requested / on' : 'Off'}</li>)}</ul>
      </li>)}
    </ul></details>}
    {standalone && <a href="/account">Back to account</a>}
  </section>;
}
