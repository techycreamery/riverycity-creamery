import React, { lazy } from 'react';

// A page that loads on first visit. After a site update its old file is gone, so the
// browser reloads to get the new version (sbReload, in index.html). If that keeps
// failing, or the device is offline, the page says so instead of going blank.
function PageNotLoaded() {
  return (
    <section className="section page-not-loaded" role="alert">
      <h1>This page didn’t load</h1>
      <p>Check your connection, then try again. Anything in your cart is still there.</p>
      <button type="button" className="button button-primary" onClick={() => window.location.reload()}>Try again</button>
    </section>
  );
}

export function lazyPage(load) {
  return lazy(() => load().catch((error) => {
    console.error(error);
    // Reloading: keep the loading screen up until it happens.
    return window.sbReload?.() ? new Promise(() => {}) : { default: PageNotLoaded };
  }));
}
