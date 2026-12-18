import React, { useState } from 'react';
import Footer from './Footer';
import SiteHeader from './SiteHeader';
import { accountRequest, saveCustomerSession } from './customerSession';
import PasswordInput from './PasswordInput';

// Without a link: ask for a reset link by email. With ?token=... (a link from the
// creamery): choose a new password.
function ResetPasswordPage({ openCart, cartCount = 0 }) {
  const [token] = useState(() => new URLSearchParams(window.location.search).get('token') || '');
  const [form, setForm] = useState({ email: '', newPassword: '', confirmPassword: '' });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleChange = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  };

  const requestLink = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);
    try {
      await accountRequest('/reset-request', { method: 'POST', body: { email: form.email } });
      setMessage(
        "If there's an account for that email, we'll send it a reset link. If it doesn't arrive, email hello@steelbarrelcreamery.com and we'll send you one."
      );
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };

  const setNewPassword = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    if (form.newPassword !== form.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const session = await accountRequest('/reset', { method: 'POST', body: { token, password: form.newPassword } });
      saveCustomerSession(session);
      window.location.assign('/account');
    } catch (resetError) {
      setError(resetError.message);
      setLoading(false);
    }
  };

  return (
    <>
      <section className="account-hero">
        <div className="section">
          <SiteHeader openCart={openCart} cartCount={cartCount} secondaryLink={{ href: '/login', label: 'Login' }} />
          <div className="account-page-grid">
            <div className="account-page-copy">
              <span className="eyebrow">Password Reset</span>
              <h1>{token ? 'Choose a new password.' : 'Reset your account password.'}</h1>
              <p>
                {token
                  ? 'Pick a new password for your Steel Barrel account. You will be signed in right after.'
                  : "Enter your account email and we'll send you a link to choose a new password."}
              </p>
            </div>
            {token ? (
              <form className="account-card" onSubmit={setNewPassword}>
                <h2>New Password</h2>
                <label>
                  New Password
                  <PasswordInput name="newPassword" value={form.newPassword} onChange={handleChange} minLength={10} autoComplete="new-password" required />
                  <span className="account-helper">At least 10 characters.</span>
                </label>
                <label>
                  Confirm Password
                  <PasswordInput name="confirmPassword" value={form.confirmPassword} onChange={handleChange} minLength={10} autoComplete="new-password" required />
                </label>
                <button type="submit" className="button button-primary" disabled={loading}>
                  {loading ? 'Saving...' : 'Save Password'}
                </button>
                {error ? <p className="account-error">{error}</p> : null}
              </form>
            ) : (
              <form className="account-card" onSubmit={requestLink}>
                <h2>Reset Password</h2>
                <label>
                  Email
                  <input type="email" name="email" value={form.email} onChange={handleChange} required />
                </label>
                <button type="submit" className="button button-primary" disabled={loading}>
                  {loading ? 'Sending...' : 'Send Reset Link'}
                </button>
                {message ? <p className="account-success">{message}</p> : null}
                {error ? <p className="account-error">{error}</p> : null}
                <p className="account-helper">
                  Remembered it? <a href="/login">Back to login</a>.
                </p>
              </form>
            )}
          </div>
        </div>
      </section>
      <Footer />
    </>
  );
}

export default ResetPasswordPage;
