import React from 'react';
import { Contact, LegalShell } from './LegalPages';
import { DisplayControls } from './DisplayOptions';
import { openCookieSettings, privacySignal, useCookieChoice } from '../lib/cookieConsent';

// Cookie Policy (/cookies) and the accessibility statement (/accessibility).
// Keep the cookie lists in step with what the site saves: search the code for
// localStorage and sessionStorage, and see lib/cookieConsent.js.
const UPDATED = 'December 22, 2026';

const NEEDED = [
  ['Your cart, order changes and saved discount code', 'riverCityCart, steelBarrelOrderEdit, steelBarrelPendingCode', 'Until you order or clear them'],
  ['Keeping you signed in', 'steelBarrelCustomerSession, riverCityCurrentUser, riverCityAccounts', 'Until you sign out or clear your browser'],
  ['The store you picked', 'steelBarrelStore', 'Until you change it or clear your browser'],
  ['Your order confirmations on this device', 'riverCityOrderConfirmation, riverCityOrders, steelBarrelPartyOrders, sb_bought', 'Until you close the tab or clear your browser'],
  ['Order help chat', 'steelBarrelSupportChatId', 'Until you close the tab'],
  ['Your cookie choice', 'sb_consent', '12 months'],
  ['Your accessibility options', 'sb_display', 'Until you turn them off'],
  ['Current site settings, so pages load faster', 'sb_cfg', 'Until you close the tab'],
  ['Stripe, at checkout: taking payment and stopping fraud', '__stripe_mid, __stripe_sid and cookies on stripe.com', 'Up to 1 year'],
  ['Google, on sign-in pages: the "Sign in with Google" button', 'g_state and cookies on google.com', 'Up to 6 months, or set by Google']
];
const OPTIONAL = [
  ['Our own visit counts: telling visits apart and testing versions of a page', 'sb_vid, sb_sid, sb_ab, sb_ab_seen', 'Until you turn them off or clear your browser'],
  ['Google Analytics: counting visits and how pages are used', '_ga and others starting with _ga', 'Up to 2 years']
];

function CookieTable({ caption, rows }) {
  return (
    <table className="cookie-table">
      <caption>{caption}</caption>
      <thead>
        <tr><th scope="col">What it's for</th><th scope="col">Name</th><th scope="col">How long</th></tr>
      </thead>
      <tbody>
        {rows.map(([use, name, time]) => <tr key={use}><td>{use}</td><td>{name}</td><td>{time}</td></tr>)}
      </tbody>
    </table>
  );
}

export function CookiePolicyPage(props) {
  const choice = useCookieChoice();
  const allowed = [choice.visits ? 'our own visit counts' : '', choice.google ? 'Google Analytics' : ''].filter(Boolean);
  return (
    <LegalShell {...props} updated={UPDATED} eyebrow="Legal" title="Cookie Policy" intro="What we save in your browser, why, and how to say no.">
      <p>
        Cookies are small files a website saves in your browser. We also use your browser's storage, which works much the same way, so this policy calls both "cookies".
      </p>
      <div className="legal-callout">
        <p role="status">
          <strong>Your choice on this browser:</strong>{' '}
          {privacySignal()
            ? 'Opt-out preference signal honored. Your browser sends Global Privacy Control, so optional cookies are off.'
            : !choice.chosen ? 'you haven\'t chosen yet, so optional cookies are off.'
              : allowed.length ? `you allow ${allowed.join(' and ')}.` : 'optional cookies are off.'}
        </p>
        <button type="button" className="choice-button" onClick={openCookieSettings}>Change cookie settings</button>
      </div>

      <h2>Cookies the site needs</h2>
      <p>These are always on. Without them you couldn't fill a cart, sign in or pay.</p>
      <CookieTable caption="Needed cookies" rows={NEEDED} />

      <h2>Optional cookies</h2>
      <p>These stay off unless you allow them. The site works the same either way.</p>
      <CookieTable caption="Optional cookies" rows={OPTIONAL} />
      <p>
        If you don't allow our own visit counts, we still count that a page was viewed or an order was placed, but without an ID, so we can't connect one page view to
        another. Google explains how it uses information in its{' '}
        <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noreferrer">guide to sites that use its services</a>. We keep Google's
        advertising features switched off, don't use advertising cookies, and don't sell your personal information.
      </p>

      <h2>How to say no</h2>
      <ul>
        <li><strong>On this site:</strong> choose Decline all in the cookie banner, or open Cookie settings at the bottom of any page. Turning a cookie off also deletes it.</li>
        <li><strong>Automatically:</strong> turn on <a href="https://globalprivacycontrol.org" target="_blank" rel="noreferrer">Global Privacy Control</a> in your browser or an extension. We treat it as a no and won't ask.</li>
        <li><strong>In your browser:</strong> block or delete cookies in its settings. Blocking needed cookies will empty your cart and sign you out.</li>
      </ul>
      <p>Your choice covers the browser you're using now. We'll ask again after 12 months, or if we add a new kind of optional cookie.</p>

      <h2>More information</h2>
      <p>Our <a href="/privacy">Privacy Policy</a> covers everything else we collect and your choices about it. If this policy changes, we'll update the date above.</p>
      <h2>Contact us</h2>
      <Contact />
    </LegalShell>
  );
}

export function AccessibilityPage(props) {
  return (
    <LegalShell {...props} updated={UPDATED} eyebrow="For everyone" title="Accessibility" intro="Everyone should be able to order ice cream here. If something gets in your way, we'll help.">
      <h2>Make the site easier to see and use</h2>
      <p>These options change how this website looks on this browser. You get the same menu, prices and checkout, and your choices are remembered.</p>
      <DisplayControls />

      <h2>Need help ordering?</h2>
      <p>If any part of the site doesn't work for you, call or email us. We'll take your order or get you the information another way.</p>
      <Contact />

      <h2>What we aim for</h2>
      <p>
        We work toward the Web Content Accessibility Guidelines (WCAG) 2.1, Level AA. The site is built to be used with a keyboard, a screen reader or enlarged text, and
        it follows your device's reduced motion setting.
      </p>

      <h2>What we know isn't finished</h2>
      <ul>
        <li>We check the site with automated tools and by keyboard. It hasn't had a full review by people who use screen readers and other assistive technology.</li>
        <li>The card form is run by Stripe, and Google sign-in by Google. We can't change how those parts work, but we can take your order by phone.</li>
      </ul>

      <h2>Tell us about a problem</h2>
      <p>Please tell us the page you were on, what went wrong, and the browser or assistive technology you use. We'll reply and work on a fix.</p>
    </LegalShell>
  );
}
