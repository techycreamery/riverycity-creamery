import React, { useEffect, useState } from 'react';
import textLogo from '../assets/steel-barrel-lockup.svg';
import PasswordInput from './PasswordInput';

// Opened from a staff invite link: /admin/setup?token=...
function AdminSetupPage() {
  const [token] = useState(() => new URLSearchParams(window.location.search).get('token') || '');
  const [invite, setInvite] = useState(null);
  const [form, setForm] = useState({ password: '', confirm: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!token) {
      setError('This link is missing its code. Ask the owner for a new one.');
      return;
    }
    fetch(`/api/admin/setup/${encodeURIComponent(token)}`)
      .then(async (response) => {
        const payload = await response.json().catch(() => ({ error: "Can't reach the server right now." }));
        if (!response.ok) throw new Error(payload.error);
        setInvite(payload);
      })
      .catch((loadError) => setError(loadError.message));
  }, [token]);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (form.password !== form.confirm) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/setup/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: form.password })
      });
      const payload = await response.json().catch(() => ({ error: "Can't reach the server right now." }));
      if (!response.ok) throw new Error(payload.error);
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
            <span className="eyebrow">Back office</span>
            <h1>{invite ? `Welcome, ${invite.name || invite.email}` : 'Set up your login'}</h1>
            <p>{invite ? `Choose a password for ${invite.email}. You'll use it to sign in to the back office.` : 'Checking your link...'}</p>
          </div>
          {invite ? (
            <form className="account-card admin-login-form" onSubmit={submit}>
              <label>
                Password
                <PasswordInput value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} minLength={10} autoComplete="new-password" required />
                <span className="account-helper">At least 10 characters.</span>
              </label>
              <label>
                Confirm password
                <PasswordInput value={form.confirm} onChange={(event) => setForm({ ...form, confirm: event.target.value })} minLength={10} autoComplete="new-password" required />
              </label>
              <button type="submit" className="button button-primary" disabled={loading}>
                {loading ? 'Saving...' : 'Save Password & Sign In'}
              </button>
              {error ? <p className="account-error">{error}</p> : null}
            </form>
          ) : error ? (
            <p className="account-error">{error}</p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

export default AdminSetupPage;
