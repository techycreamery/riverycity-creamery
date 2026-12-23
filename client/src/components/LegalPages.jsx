import React from 'react';
import Footer from './Footer';
import SiteHeader from './SiteHeader';
import { openCookieSettings } from '../lib/cookieConsent';

// Privacy Policy (/privacy) and Terms & Conditions (/terms).
// Keep these in step with how the site actually works: what checkout collects,
// the SMS program (server/lib/communications.js) and who we share data with.
const BRAND = 'Steel Barrel Creamery';
const COMPANY = 'Steel Barrel, Inc.';
const EMAIL = 'hello@steelbarrelcreamery.com';
const PHONE = '(406) 218-6410';
const PHONE_HREF = 'tel:+14062186410';
const SITE = 'steelbarrelcreamery.com';
const UPDATED = 'December 14, 2026';
const SMS_MAX = 4;

export function LegalShell({ updated = UPDATED, eyebrow, title, intro, children, openCart, cartCount }) {
  return (
    <>
      <section className="order-hero">
        <div className="section">
          <SiteHeader openCart={openCart} cartCount={cartCount} secondaryLink={{ href: '/login', label: 'Rewards' }} />
          <div className="order-page-intro">
            <span className="eyebrow">{eyebrow}</span>
            <h1>{title}</h1>
            <p>{intro}</p>
          </div>
        </div>
      </section>
      <div className="section legal-page">
        <article className="legal-body">
          <p className="legal-updated">Last updated: {updated}</p>
          {children}
        </article>
      </div>
      <Footer />
    </>
  );
}

export const Contact = () => (
  <p>
    {BRAND} ({COMPANY})
    <br />
    Missoula, Montana
    <br />
    Email: <a href={`mailto:${EMAIL}`}>{EMAIL}</a>
    <br />
    Phone: <a href={PHONE_HREF}>{PHONE}</a>
  </p>
);

export function PrivacyPolicyPage({ openCart, cartCount = 0 }) {
  return (
    <LegalShell
      eyebrow="Legal"
      title="Privacy Policy"
      updated="December 22, 2026"
      intro={`How ${BRAND} collects, uses and protects your information.`}
      openCart={openCart}
      cartCount={cartCount}
    >
      <p>
        This Privacy Policy explains how {BRAND}, operated by {COMPANY} ("{BRAND}", "we", "us" or "our"), collects, uses and shares information when you visit{' '}
        {SITE}, place an order, create a Rewards account, sign up for our email or text messages, subscribe to a plan, or contact us.
      </p>

      <h2>Information we collect</h2>
      <h3>Information you give us</h3>
      <ul>
        <li>
          <strong>Contact details:</strong> your name, email address and mobile phone number.
        </li>
        <li>
          <strong>Order details:</strong> what you order, cake messages and special requests, pickup times, and for delivery your street address, ZIP code and delivery
          window.
        </li>
        <li>
          <strong>Account details:</strong> if you create a Rewards account, your login email and password. Passwords are stored in scrambled (hashed) form; we can't see
          them.
        </li>
        <li>
          <strong>Sign in with Google:</strong> if you choose to sign in with your Google account, Google shares your name, email address and profile picture with us,
          and confirms that your email address is verified. We use these only to create and sign in to your account. We don't receive your Google password or access to
          anything else in your Google account. Google's use of your information is described in the{' '}
          <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">
            Google Privacy Policy
          </a>
          .
        </li>
        <li>
          <strong>Refunds and store credit:</strong> refunds we issue and any store credit balance, with the reason and the order it relates to.
        </li>
        <li>
          <strong>Communication choices:</strong> whether you agreed to order emails, order texts, marketing emails and marketing texts, and when and how you agreed or opted
          out.
        </li>
        <li>
          <strong>Messages:</strong> what you send us through the order support chat, by email or by text, including replies such as STOP or HELP.
        </li>
        <li>
          <strong>Sign-up sheets:</strong> if you join our list in person, the name, email and phone number you write down.
        </li>
      </ul>
      <h3>Payment information</h3>
      <p>
        Card payments are handled by our payment processor, Stripe. Your full card number goes directly to Stripe and is never stored on our systems. We receive limited
        details such as the payment amount, status and the last four digits of your card. Stripe's use of your information is described in the{' '}
        <a href="https://stripe.com/privacy" target="_blank" rel="noreferrer">
          Stripe Privacy Policy
        </a>
        .
      </p>
      <h3>Information collected automatically</h3>
      <p>
        Like most websites, our servers record basic technical information such as your IP address, browser type and the pages you request. Your shopping cart and login
        are saved in your browser's local storage so they're still there when you come back. Our fonts load from Google, which receives your IP address to deliver them.
      </p>
      <p>
        We count page views, items added to carts and orders placed. Only if you allow it, we also keep a random ID in your browser so we can tell visits apart, and
        load Google Analytics, which sets cookies and collects details such as the pages you view, your device and your approximate location. You can say no and still
        use the whole site. Our <a href="/cookies">Cookie Policy</a> lists every cookie, and{' '}
        <button type="button" className="choice-link" onClick={openCookieSettings}>Cookie settings</button> changes your choice anytime. We don't use advertising
        cookies or sell browsing data.
      </p>

      <h3>Global Privacy Control and Do Not Track</h3>
      <p>
        If your browser sends a Global Privacy Control signal, we treat it as a no to all optional cookies and don't load Google Analytics. There is no agreed standard
        for the older "Do Not Track" setting, so we don't respond to it. Google, if you allow Google Analytics, may recognize your browser over time and across other
        websites that use its services; we keep its advertising features switched off.
      </p>

      <h2>How we use your information</h2>
      <ul>
        <li>To take, prepare, deliver and confirm your orders, and to contact you about them.</li>
        <li>To process payments, refunds and subscription renewals.</li>
        <li>To send order confirmations and pickup or delivery reminders by email or text, if you chose to receive them.</li>
        <li>To send news about flavors, offers and events by email or text, only if you opted in to marketing.</li>
        <li>To run your Rewards account and apply discount codes and perks.</li>
        <li>To answer questions and help with orders through chat, email, text or phone.</li>
        <li>To keep the site secure, prevent fraud and misuse, and fix problems.</li>
        <li>To meet legal, tax and accounting requirements.</li>
      </ul>

      <h2>Text messages (SMS)</h2>
      <p>
        If you give us your mobile number and choose to receive texts, we use it to send the messages you agreed to: order texts (confirmations and reminders) and, only if
        you separately opted in, marketing texts. We keep a record of your consent and opt-outs. You can reply STOP to any text to stop receiving them, or HELP for help.
        See the SMS Terms in our <a href="/terms#sms">Terms &amp; Conditions</a> for details.
      </p>
      <p className="legal-callout">
        <strong>We do not sell or share your SMS opt-in data or personal information with third parties for marketing purposes.</strong> Text messaging originator opt-in
        data and consent are never shared with any third parties, except the service providers who deliver our messages for us.
      </p>

      <h2>How we share information</h2>
      <p>We share personal information only with service providers that help us run {BRAND}, and only as needed for them to do that work:</p>
      <ul>
        <li>
          <strong>Stripe</strong>, to process payments and subscriptions.
        </li>
        <li>
          <strong>Twilio and SendGrid</strong>, to deliver our text messages and emails.
        </li>
        <li>
          <strong>Google</strong>, to confirm who you are if you choose Sign in with Google, to find delivery addresses and plan delivery routes, and, only if you
          allow it, to count visits with Google Analytics.
        </li>
        <li>
          <strong>Website hosting and database providers</strong>, to run the site and store order records.
        </li>
      </ul>
      <p>
        These providers may only use your information to provide their services to us. We may also share information if required by law, to protect the rights and safety
        of our customers, staff or business, or as part of a sale or transfer of the business (in which case this policy would continue to apply to your information).
      </p>
      <p>We do not sell your personal information.</p>

      <h2>Your choices</h2>
      <ul>
        <li>
          <strong>Texts:</strong> reply STOP to any message to opt out, or START to opt back in.
        </li>
        <li>
          <strong>Emails:</strong> use the unsubscribe link in any marketing email.
        </li>
        <li>
          <strong>Cookies:</strong> allow or refuse optional cookies in Cookie settings, at the bottom of every page.
        </li>
        <li>
          <strong>Preferences:</strong> change your email and text choices anytime from your account or the link in our messages.
        </li>
        <li>
          <strong>Your data:</strong> email us to ask for a copy of your information, to correct it, or to delete your account. We may keep order and payment records we're
          required to keep for tax and accounting.
        </li>
      </ul>

      <h2>How long we keep information</h2>
      <p>
        We keep order records for as long as needed for our business and for tax and accounting requirements. We keep your contact details and communication choices
        while you're a customer or on our lists, and records of opt-outs so we keep honoring them.
      </p>

      <h2>Security</h2>
      <p>
        We protect your information with measures such as encrypted connections, hashed passwords and limited staff access. No system is perfectly secure, so please use a
        strong password and contact us if you think your account has been misused.
      </p>

      <h2>Children</h2>
      <p>Our website and messages are meant for adults. We don't knowingly collect personal information from children under 13.</p>

      <h2>Changes to this policy</h2>
      <p>If we change this policy, we'll post the new version here and update the date above. Important changes will also be shared by email or on the site.</p>

      <h2>Contact us</h2>
      <Contact />
    </LegalShell>
  );
}

export function TermsPage({ openCart, cartCount = 0 }) {
  return (
    <LegalShell
      eyebrow="Legal"
      title="Terms & Conditions"
      intro={`The terms for ordering from ${BRAND} and receiving our messages.`}
      openCart={openCart}
      cartCount={cartCount}
    >
      <p>
        These Terms &amp; Conditions ("Terms") apply to your use of {SITE} and to orders, subscriptions, accounts and messages from {BRAND}, operated by {COMPANY} ("
        {BRAND}", "we", "us" or "our"). By using the site, placing an order or signing up for our messages, you agree to these Terms and to our{' '}
        <a href="/privacy">Privacy Policy</a>.
      </p>

      <h2>Orders</h2>
      <ul>
        <li>Placing an order is an offer to buy. Your order is confirmed when we send a confirmation or your order is accepted in our system.</li>
        <li>Prices are shown in U.S. dollars and may change without notice. The price charged is the one shown at checkout.</li>
        <li>
          We may refuse or cancel an order, for example if an item is out of stock, a price was listed in error, or we can't fill it for the time you chose. If we cancel a
          paid order, we'll refund it.
        </li>
        <li>Photos are for illustration. Handmade ice cream, cakes and toppings may look a little different from the pictures.</li>
      </ul>

      <h2>Pickup and delivery</h2>
      <ul>
        <li>Please pick up your order at the time you chose. Ice cream is perishable, and orders not picked up within the same day may not be held.</li>
        <li>Delivery is available to the ZIP codes listed at checkout, in the delivery window you choose. Someone should be available to receive it and freeze it right away.</li>
        <li>Delivery fees are shown at checkout. Times are our best estimate and may change because of weather, traffic or other things outside our control.</li>
      </ul>

      <h2>Payment, cancellations and refunds</h2>
      <ul>
        <li>Payments are processed securely by Stripe. Some orders may be saved first and paid later through a payment link we send you.</li>
        <li>
          To change or cancel an order, contact us as soon as possible. Custom cakes and other made-to-order items may not be cancellable once we've started making them.
        </li>
        <li>
          If something is wrong with your order, let us know within 24 hours with your order number, and we'll make it right with a replacement, credit or refund.
        </li>
        <li>
          Refunds go back to the original payment method. Card refunds are sent through Stripe and usually appear on your statement within 5–10 business days, depending
          on your bank. If you agree, we can give the refund as store credit instead.
        </li>
      </ul>

      <h2>Store credit</h2>
      <p>
        Store credit can be used toward future orders with {BRAND}. It has no cash value, can't be exchanged for cash or transferred to someone else, and isn't
        refundable, except where the law requires. It doesn't expire unless we tell you otherwise when we issue it. Store credit is tied to the email address or
        phone number on your orders; ask us at checkout or pickup to apply it. We may remove store credit that was issued by mistake or obtained through fraud.
      </p>

      <h2>Discount codes and Rewards</h2>
      <p>
        Discount codes and Rewards perks have no cash value, can't be combined unless we say so, and may have limits, conditions or expiration dates. We may change or end
        a promotion at any time, and may cancel codes that are misused.
      </p>

      <h2>Subscriptions</h2>
      <p>
        Subscription plans renew automatically and are charged to your card at the price and frequency shown when you sign up, until you cancel. You can cancel anytime
        by contacting us or through the link in your subscription emails; cancellation takes effect at the end of the current billing period. Payments already made for a
        billing period aren't refunded unless required by law. If we change a plan's price, we'll tell you before it applies to you.
      </p>

      <h2>Allergens and food safety</h2>
      <p>
        Our products are made in a kitchen that handles milk, eggs, wheat, soy, peanuts and tree nuts. We can't guarantee any product is free of allergens, even
        gluten-free or vegan options. If you have a food allergy, please ask us before ordering. Keep ice cream frozen and enjoy it promptly.
      </p>

      <h2>Your account</h2>
      <p>
        Keep your login details private and tell us if you think someone else has used your account. We may suspend accounts that are used for fraud or misuse of the
        site or promotions.
      </p>

      <section id="sms" className="legal-section-sms">
        <h2>SMS Terms</h2>
        <p>
          <strong>Program:</strong> {BRAND} Text Messages. {BRAND} offers two kinds of text messages, each with its own opt-in:
        </p>
        <ul>
          <li>
            <strong>Order texts:</strong> order confirmations and pickup or delivery reminders for orders where you choose "Text me order updates" at checkout. Usually
            about 2 messages per order.
          </li>
          <li>
            <strong>Marketing texts:</strong> new flavors, offers and events, if you choose "Text me new flavors and offers" or join by signing our list. Recurring
            automated messages, up to {SMS_MAX} per month. Marketing texts are not sent between 9 PM and 8 AM.
          </li>
        </ul>
        <ul>
          <li>
            <strong>Message and data rates may apply.</strong> Message frequency varies.
          </li>
          <li>
            <strong>To opt out,</strong> reply STOP to any message. You'll receive one final message confirming you've been unsubscribed, and no further texts unless you
            reply START or sign up again.
          </li>
          <li>
            <strong>For help,</strong> reply HELP to any message, email <a href={`mailto:${EMAIL}`}>{EMAIL}</a> or call <a href={PHONE_HREF}>{PHONE}</a>.
          </li>
          <li>Consent to receive texts is not a condition of purchase.</li>
          <li>Carriers are not liable for delayed or undelivered messages.</li>
          <li>
            You must be the account holder for the mobile number you provide, or have the account holder's permission. If you change or give up your number, please reply
            STOP first or let us know.
          </li>
          <li>
            Your information is handled as described in our <a href="/privacy">Privacy Policy</a>. We do not sell or share your SMS opt-in data or personal information with
            third parties for marketing purposes.
          </li>
        </ul>
      </section>

      <h2>Emails</h2>
      <p>
        If you choose to receive emails, we'll send order updates and, if you opted in, news and offers. Every marketing email has an unsubscribe link, and you can change
        your choices anytime.
      </p>

      <h2>Use of the website</h2>
      <p>
        Don't misuse the site: no attempts to break in, overload it, scrape it, or place fake or fraudulent orders. The {BRAND} name, logo, photos and content belong to{' '}
        {COMPANY} and may not be used without our permission.
      </p>

      <h2>Limitation of liability</h2>
      <p>
        The site is provided "as is". To the fullest extent allowed by law, {COMPANY} is not liable for indirect or consequential damages, and our total liability for any
        claim related to an order is limited to the amount you paid for that order. Nothing in these Terms limits rights you have under law that can't be waived.
      </p>

      <h2>Governing law</h2>
      <p>These Terms are governed by the laws of the State of Montana. Any dispute will be handled in the state or federal courts located in Missoula County, Montana.</p>

      <h2>Changes to these Terms</h2>
      <p>We may update these Terms from time to time. We'll post the new version here and update the date above. Using the site after a change means you accept it.</p>

      <h2>Contact us</h2>
      <Contact />
    </LegalShell>
  );
}
