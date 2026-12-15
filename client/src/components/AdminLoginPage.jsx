import React, { useState } from 'react';
import textLogo from '../assets/steel-barrel-lockup.svg';
import PasswordInput from './PasswordInput';
import GoogleSignInButton from './GoogleSignInButton';

function AdminLoginPage() {
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleChange = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');

    try {
      const response = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form)
      });
      const payload = await response.json().catch(() => {
        throw new Error("Can't reach the server right now. Is the API running?");
      });

      if (!response.ok) {
        throw new Error(payload.error || 'Unable to sign in.');
      }

      localStorage.setItem('riverCityAdminSession', JSON.stringify(payload));
      window.location.assign('/admin');
    } catch (submitError) {
      setError(submitError.message);
      setLoading(false);
    }
  };

  return (
    <section className="admin-shell">
      <div className="section">
        <div className="admin-login-card">
          <img className="brand-wordmark brand-lockup admin-login-logo" src={textLogo} alt="Steel Barrel Creamery" />
          <div className="admin-login-copy">
            <span className="eyebrow">Admin</span>
            <h1>Orders, customers, chats and tasks in one place.</h1>
            <p>Sign in with your Steel Barrel staff login. New users get a setup link from the owner.</p>
          </div>
          <form className="account-card admin-login-form" onSubmit={handleSubmit}>
            <GoogleSignInButton
              endpoint="/api/admin/google"
              text="signin_with"
              divider="or sign in with email"
              onSession={(session) => {
                localStorage.setItem('riverCityAdminSession', JSON.stringify(session));
                window.location.assign('/admin');
              }}
            />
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
          </form>
        </div>
      </div>
    </section>
  );
}

export default AdminLoginPage;
