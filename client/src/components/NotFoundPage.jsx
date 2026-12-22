import React, { useEffect } from 'react';
import Footer from './Footer';
import SiteHeader from './SiteHeader';

// Any address the site doesn't have (a mistyped or old link).
function NotFoundPage({ openCart, cartCount = 0 }) {
  // Every address is answered by the same page, so tell search engines to skip this one.
  useEffect(() => {
    const tag = document.createElement('meta');
    tag.name = 'robots';
    tag.content = 'noindex';
    document.head.append(tag);
    return () => tag.remove();
  }, []);

  return (
    <>
      <main className="account-hero">
        <div className="section">
          <SiteHeader openCart={openCart} cartCount={cartCount} />
          <div className="account-page-grid">
            <div className="account-card">
              <h1>We can’t find that page.</h1>
              <p>The link may be old or mistyped. The ice cream is still here.</p>
              <a className="button button-primary" href="/order">See the menu</a>
              <a className="account-inline-link" href="/">Go to the home page</a>
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}

export default NotFoundPage;
