import React, { useEffect } from 'react';
import DragonKnightScene from './DragonKnightScene';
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
          <div className="not-found">
            <div className="not-found-text">
              <span className="eyebrow">Page not found · 404</span>
              <h1>This page went pfft.</h1>
              <p>Our knight looked everywhere for it. All they found was a dragon, and now the scoop is gone too.</p>
              <div className="not-found-actions">
                <a className="button button-primary" href="/order">Get another scoop</a>
                <a className="account-inline-link" href="/">Go to the home page</a>
              </div>
            </div>
            <DragonKnightScene className="not-found-scene" />
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}

export default NotFoundPage;
