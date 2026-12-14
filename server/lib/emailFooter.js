const { signToken } = require('./communicationSecurity');

function siteUrl() {
  const url = new URL(process.env.PUBLIC_SITE_URL);
  if (url.protocol !== 'https:') throw new Error('PUBLIC_SITE_URL must use HTTPS.');
  return url.origin;
}

// This token can only turn off email. It never grants access to an account or
// its preference history. A mail scanner opening the link cannot change consent.
const unsubscribeByEmail = 'mailto:hello@steelbarrelcreamery.com?subject=Unsubscribe';
function unsubscribeUrl(email, purpose) {
  if (purpose === 'marketing') return '<%asm_group_unsubscribe_raw_url%>';
  if (!email || !process.env.PUBLIC_SITE_URL || !process.env.COMMUNICATION_TOKEN_SECRET) return unsubscribeByEmail;
  const token = signToken(email, 'unsubscribe', 365 * 24 * 60 * 60 * 1000);
  const type = purpose === 'orders' ? 'orders' : 'marketing';
  return `${siteUrl()}/communication-preferences#unsubscribe=${token}&type=${type}`;
}

function withFooter(text, purpose, url) {
  const address = purpose === 'marketing' && process.env.BUSINESS_POSTAL_ADDRESS;
  const label = purpose === 'support' ? 'Unsubscribe from optional emails' : 'Unsubscribe';
  return [text.trimEnd(), '', ...(address ? [address] : []), label + ': ' + url].join('\n');
}

module.exports = { siteUrl, unsubscribeByEmail, unsubscribeUrl, withFooter };
