import React, { useState } from 'react';
import './referralCode.css';

// A customer's referral code with Copy and Share, on their account page and on
// their record in the back office. referral: see summaryFor in server/lib/referrals.js.
function shareText({ code, offers }) {
  const friend = offers.find((offer) => offer.friend);
  const what = friend ? ` and get ${friend.friend}${friend.firstOrderOnly ? ' your first order' : ''}` : '';
  return `Try Steel Barrel Creamery! Use my code ${code} at checkout${what}: ${window.location.origin}/order?code=${encodeURIComponent(code)}`;
}

function ReferralCode({ referral, staff = false }) {
  const [note, setNote] = useState('');
  if (!referral) return null;
  const copy = async (text, done) => {
    try {
      await navigator.clipboard.writeText(text);
      setNote(done);
    } catch {
      setNote(`Couldn’t copy. The code is ${referral.code}.`);
    }
  };
  const share = async () => {
    const text = shareText(referral);
    if (!navigator.share) return copy(text, 'Message copied. Paste it to a friend.');
    try {
      await navigator.share({ text });
    } catch {
      // closed without sharing
    }
    return undefined;
  };
  return (
    <div className="referral-code">
      <strong>{staff ? 'Referral code' : 'Give a friend your code'}</strong>
      <div className="referral-code-row">
        <code>{referral.code}</code>
        <button type="button" onClick={() => copy(referral.code, 'Code copied.')}>Copy</button>
        <button type="button" onClick={staff ? () => copy(shareText(referral), 'Message copied.') : share}>{staff ? 'Copy a message to send' : 'Share'}</button>
      </div>
      <ul>
        {referral.offers.map((offer) => (
          <li key={offer.plan}>
            {staff ? 'They earn' : 'You earn'} {offer.you} ({offer.plan}).
            {offer.friend ? ` The friend gets ${offer.friend}.` : ''}
            {offer.minSubtotal ? ` On orders of $${offer.minSubtotal} or more.` : ''}
          </li>
        ))}
      </ul>
      {referral.friends ? <span>{referral.friends} friend order{referral.friends === 1 ? '' : 's'} so far.</span> : null}
      <span role="status">{note}</span>
    </div>
  );
}

export default ReferralCode;
