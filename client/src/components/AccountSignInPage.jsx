import React, { useEffect, useState } from 'react';
import Footer from './Footer';
import SiteHeader from './SiteHeader';
import { accountRequest, saveCustomerSession } from './customerSession';

// Where an emailed sign-in link lands ("Manage your order", or "Email me a
// sign-in link" on the login page).
function AccountSignInPage({ openCart, cartCount = 0 }) {
  const [error, setError] = useState('');

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('token') || '';
    // Keep the token out of the address bar and history once read.
    window.history.replaceState({}, '', '/account/signin');
    accountRequest('/email-link/verify', { method: 'POST', body: { token } })
      .then((session) => {
        saveCustomerSession(session);
        window.location.replace('/account');
      })
      .catch((verifyError) => setError(verifyError.message));
  }, []);

  return (
    <>
      <section className="account-hero">
        <div className="section">
          <SiteHeader openCart={openCart} cartCount={cartCount} />
          <div className="account-page-grid">
            <div className="account-card">
              <h2>{error ? "That link didn't work" : 'Signing you in...'}</h2>
              {error ? (
                <>
                  <p className="account-error">{error}</p>
                  <a className="button button-primary" href="/account/link">
                    Get a new link
                  </a>
                </>
              ) : null}
            </div>
          </div>
        </div>
      </section>
      <Footer />
    </>
  );
}

export default AccountSignInPage;
