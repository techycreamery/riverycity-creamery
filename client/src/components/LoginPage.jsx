import React, { useState } from 'react';
import Footer from './Footer';
import SiteHeader from './SiteHeader';
import { accountRequest, migrateBrowserAccount, saveCustomerSession } from './customerSession';
import PasswordInput from './PasswordInput';
import GoogleSignInButton from './GoogleSignInButton';

function LoginPage({ openCart, cartCount = 0 }) {
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');

  const handleChange = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  };

  const [loading, setLoading] = useState(false);
  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);

    try {
      let session;
      try {
        session = await accountRequest('/login', { method: 'POST', body: form });
      } catch (loginError) {
        // An account made before accounts moved to the server may still be in this browser.
        session = loginError.status === 401 ? await migrateBrowserAccount(form.email, form.password).catch(() => null) : null;
        if (!session) throw loginError;
      }
      saveCustomerSession(session);
      window.location.assign(`/account${window.location.hash === '#rewards' ? '#rewards' : ''}`);
    } catch (submitError) {
      setError(submitError.message);
      setLoading(false);
    }
  };


  return (
    <>
      <section className="account-hero">
        <div className="section">
          <SiteHeader openCart={openCart} cartCount={cartCount} />
          <div className="account-page-grid">
            <div className="account-page-copy">
              <span className="eyebrow">Customer Login</span>
              <h1>Sign in to see orders, rewards, and subscriptions.</h1>
              <p>
                Use your Steel Barrel account to reorder favorites, check loyalty status,
                and manage your standing dessert habits.
              </p>
            </div>
            <form className="account-card" onSubmit={handleSubmit}>
              <h2>Login</h2>
              <GoogleSignInButton endpoint="/api/account/google" text="signin_with" divider="or sign in with email" onSession={(session) => { saveCustomerSession(session); window.location.assign(`/account${window.location.hash === '#rewards' ? '#rewards' : ''}`); }} />
              <label>
                Email
                <input type="email" name="email" value={form.email} onChange={handleChange} required />
              </label>
              <label>
                Password
                <PasswordInput name="password" value={form.password} onChange={handleChange} required />
              </label>
              <button type="submit" className="button button-primary" disabled={loading}>
                {loading ? 'Signing In...' : 'Sign In'}
              </button>
              {error ? <p className="account-error">{error}</p> : null}
              <div className="account-email-link">
                <p className="account-helper">Ordered with us before?</p>
                <a className="button button-secondary" href="/account/link">
                  Send me an account link
                </a>
              </div>
              <p className="account-helper">
                <a href="/reset-password">Forgot your password?</a>
              </p>
              <p className="account-helper">
                New here? <a href="/signup">Create an account</a>.
              </p>
            </form>
          </div>
        </div>
      </section>
      <Footer />
    </>
  );
}

export default LoginPage;
