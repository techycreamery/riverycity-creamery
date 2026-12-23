import React, { useEffect, useState } from 'react';
import { loadSiteConfig } from '../lib/siteAnalytics';
import { hasChosen, openCookieSettings, privacySignal, saveChoice, useCookieChoice } from '../lib/cookieConsent';
import { useDialogFocus } from '../lib/useDialogFocus';

// The two optional kinds, in the words customers see (also on the cookie policy).
export const OPTIONAL_COOKIES = [
  { key: 'visits', title: 'Our own visit counts', text: 'A random ID in your browser tells us how many people visit, which pages they use, and which version of a page works better.' },
  { key: 'google', title: 'Google Analytics', text: 'Google sets cookies and counts visits for us. We keep its advertising features switched off.' }
];

function CookieSettings({ onClose }) {
  const current = useCookieChoice();
  const [draft, setDraft] = useState({ visits: current.visits, google: current.google });
  const signal = privacySignal();
  const dialogRef = useDialogFocus(true, onClose);
  const save = (next) => {
    saveChoice(next);
    onClose();
  };
  return (
    <div className="choice-backdrop" onClick={onClose}>
      <div ref={dialogRef} tabIndex={-1} className="choice-dialog" role="dialog" aria-modal="true" aria-labelledby="cookie-settings-title" onClick={(event) => event.stopPropagation()}>
        <div className="choice-head">
          <h2 id="cookie-settings-title">Cookie settings</h2>
          <button type="button" className="cart-close" onClick={onClose} aria-label="Close"><span aria-hidden="true">×</span></button>
        </div>
        {signal ? (
          <p className="choice-signal" role="status">
            <strong>Opt-out preference signal honored.</strong> Your browser sends Global Privacy Control, so optional cookies are off and stay off.
          </p>
        ) : null}
        <div className="choice-row">
          <span>
            <strong>Needed for the site</strong>
            <span>Your cart, sign-in, checkout and these choices. The site can't work without them.</span>
          </span>
          <em>Always on</em>
        </div>
        {OPTIONAL_COOKIES.map(({ key, title, text }) => (
          <label className="choice-row" key={key}>
            <span>
              <strong>{title}</strong>
              <span>{text}</span>
            </span>
            <span className="choice-switch">
              <input type="checkbox" checked={!signal && draft[key]} disabled={signal} onChange={(event) => setDraft({ ...draft, [key]: event.target.checked })} />
              <em aria-hidden="true">{!signal && draft[key] ? 'Allowed' : 'Not allowed'}</em>
            </span>
          </label>
        ))}
        <div className="choice-actions">
          {signal ? (
            <button type="button" className="choice-button" onClick={onClose}>Close</button>
          ) : (
            <>
              <button type="button" className="choice-button" onClick={() => save({ visits: false, google: false })}>Decline all</button>
              <button type="button" className="choice-button" onClick={() => save({ visits: true, google: true })}>Accept all</button>
              <button type="button" className="choice-button" onClick={() => save(draft)}>Save my choices</button>
            </>
          )}
        </div>
        <p className="choice-more"><a href="/cookies">Read the cookie policy</a></p>
      </div>
    </div>
  );
}

// The banner (until someone chooses) and the Cookie settings window. `hidden` while
// a drawer is open, so the banner never covers the cart's buttons.
function CookieNotice({ hidden }) {
  const { chosen } = useCookieChoice();
  const [wanted, setWanted] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [box, setBox] = useState(null);

  useEffect(() => {
    if (!hasChosen()) loadSiteConfig().then((config) => setWanted(Boolean(config?.gaId) || config?.tracking !== false));
    const open = () => setSettingsOpen(true);
    window.addEventListener('sb-cookie-settings', open);
    return () => window.removeEventListener('sb-cookie-settings', open);
  }, []);

  // The cart bar, chat button and end of the page move up by the banner's height.
  useEffect(() => {
    if (!box) return undefined;
    const root = document.documentElement;
    const measure = () => root.style.setProperty('--cookie-banner', `${box.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--cookie-banner');
    };
  }, [box]);

  return (
    <>
      {wanted && !chosen && !hidden && !settingsOpen ? (
        <section className="cookie-banner" ref={setBox} aria-label="Cookies">
          <p>
            <strong>Can we count your visit?</strong> The cookies your cart and checkout need are always on. With your OK, we also use cookies to see how the site is used.{' '}
            <a href="/cookies">Cookie policy</a>
          </p>
          <div className="choice-actions">
            <button type="button" className="choice-button" onClick={() => saveChoice({ visits: false, google: false })}>Decline all</button>
            <button type="button" className="choice-button" onClick={() => saveChoice({ visits: true, google: true })}>Accept all</button>
            <button type="button" className="choice-link" onClick={openCookieSettings}>Choose</button>
          </div>
        </section>
      ) : null}
      {settingsOpen ? <CookieSettings onClose={() => setSettingsOpen(false)} /> : null}
    </>
  );
}

export default CookieNotice;
