import React, { useState } from 'react';
import { useSlot } from '../lib/siteAnalytics';
import { rememberCode, pendingCode } from './checkoutPerks';

// An offer shown across the site by an A/B test (Reports → A/B tests), or by the
// winning version of one. With a code, "Use it" saves it for checkout.
const HIDDEN_ON = /^\/(admin|live-orders|party-orders|checkout|order-complete|pay|schedule|rate)(\/|$)/;

function OfferBanner({ pathname }) {
  const offer = useSlot('site.offer', null);
  const [used, setUsed] = useState(false);
  const [closed, setClosed] = useState(false);
  if (!offer || closed || HIDDEN_ON.test(pathname || '')) return null;
  const applied = used || (offer.code && pendingCode() === offer.code);
  return (
    <div className="offer-banner" role="region" aria-label="Offer">
      <span>{offer.text}</span>
      {offer.code ? (
        applied
          ? <strong className="offer-banner-applied">Code {offer.code} saved for checkout ✓</strong>
          : <button type="button" className="offer-banner-use" onClick={() => setUsed(rememberCode(offer.code))}>Use code {offer.code}</button>
      ) : null}
      <button type="button" className="offer-banner-close" onClick={() => setClosed(true)} aria-label="Hide this offer">×</button>
    </div>
  );
}

export default OfferBanner;
