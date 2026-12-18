import React, { useState } from 'react';
import Footer from './Footer';
import SiteHeader from './SiteHeader';
import { accountRequest } from './customerSession';

// "Send me an account link": a sign-in link by email or text. Everyone who has
// ordered already has an account; an email or phone without one gets one.
function AccountLinkPage({ openCart, cartCount = 0 }) {
  const [via, setVia] = useState('email');
  const [value, setValue] = useState('');
  const [state, setState] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    const entered = value.trim();
    if (via === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(entered)) {
      setError('Enter a valid email address.');
      return;
    }
    if (via === 'text' && entered.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '').length !== 10) {
      setError('Enter a 10-digit phone number.');
      return;
    }
    setState('sending');
    try {
      await accountRequest('/link', { method: 'POST', body: via === 'email' ? { email: entered } : { phone: entered } });
      setSentTo(entered);
      setState('sent');
    } catch (sendError) {
      setError(sendError.message);
      setState('');
    }
  };

  const choose = (next) => {
    setVia(next);
    setValue('');
    setError('');
    setState('');
  };

  return (
    <>
      <section className="account-hero">
        <div className="section">
          <SiteHeader openCart={openCart} cartCount={cartCount} />
          <div className="account-page-grid">
            <div className="account-page-copy">
              <span className="eyebrow">Your Account</span>
              <h1>Ordered with us before?</h1>
              <p>
                You already have an account. We'll send you a link that signs you straight in, where you can see and change
                your orders. No password needed.
              </p>
            </div>
            <form className="account-card" onSubmit={submit}>
              <h2>Send me an account link</h2>
              <div className="account-link-choice" role="group" aria-label="How to send the link">
                <button type="button" className={via === 'email' ? 'is-active' : ''} aria-pressed={via === 'email'} onClick={() => choose('email')}>
                  Email me
                </button>
                <button type="button" className={via === 'text' ? 'is-active' : ''} aria-pressed={via === 'text'} onClick={() => choose('text')}>
                  Text me
                </button>
              </div>
              {via === 'email' ? (
                <label>
                  Email
                  <input type="email" autoComplete="email" value={value} onChange={(event) => setValue(event.target.value)} required />
                </label>
              ) : (
                <label>
                  Mobile phone
                  <input type="tel" autoComplete="tel" inputMode="tel" value={value} onChange={(event) => setValue(event.target.value)} required />
                </label>
              )}
              {via === 'text' ? <p className="account-helper">One text with your link. Msg &amp; data rates may apply.</p> : null}
              <button type="submit" className="button button-primary" disabled={state === 'sending'}>
                {state === 'sending' ? 'Sending...' : via === 'email' ? 'Email my link' : 'Text my link'}
              </button>
              {error ? <p className="account-error">{error}</p> : null}
              {state === 'sent' ? (
                <p className="account-helper" role="status">
                  Your link is on its way to {sentTo}. It works for one hour. Use the email or phone you ordered with to see your orders.
                </p>
              ) : null}
              <p className="account-helper">
                Have a password? <a href="/login">Sign in</a>.
              </p>
            </form>
          </div>
        </div>
      </section>
      <Footer />
    </>
  );
}

export default AccountLinkPage;
