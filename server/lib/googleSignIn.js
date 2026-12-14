const { OAuth2Client } = require('google-auth-library');
const auth = require('./auth');

// "Sign in with Google": the browser gets a signed ID token from Google, and we
// check its signature, audience and expiry here before trusting the email in it.
// Set GOOGLE_CLIENT_ID (an OAuth "Web application" client) to turn it on.
// GOOGLE_STAFF_DOMAIN (for example steelbarrelcreamery.com) limits back-office
// Google sign-in to accounts in your Google Workspace.

const clientId = () => String(process.env.GOOGLE_CLIENT_ID || '').trim();
const staffDomain = () => String(process.env.GOOGLE_STAFF_DOMAIN || '').trim().toLowerCase();
let client = null;
let clientFor = '';

function enabled() {
  return Boolean(clientId());
}

// Tests can swap in a fake checker.
let verifier = async (credential) => {
  if (!client || clientFor !== clientId()) {
    client = new OAuth2Client(clientId());
    clientFor = clientId();
  }
  const ticket = await client.verifyIdToken({ idToken: credential, audience: clientId() });
  return ticket.getPayload();
};

class GoogleError extends Error {
  constructor(message, status = 401) {
    super(message);
    this.status = status;
  }
}

async function verify(credential) {
  if (!enabled()) throw new GoogleError('Google sign-in is not set up yet.', 503);
  if (!credential || typeof credential !== 'string') throw new GoogleError('Google sign-in did not finish. Please try again.', 400);
  let payload;
  try {
    payload = await verifier(credential);
  } catch {
    throw new GoogleError('Google could not confirm that sign-in. Please try again.');
  }
  if (!payload || !payload.email || payload.email_verified !== true) {
    throw new GoogleError('That Google account does not have a confirmed email address.');
  }
  return {
    googleId: String(payload.sub),
    email: auth.normalizeEmail(payload.email),
    firstName: payload.given_name || '',
    lastName: payload.family_name || '',
    picture: payload.picture || '',
    domain: String(payload.hd || '').toLowerCase()
  };
}

function checkStaffDomain(profile) {
  const domain = staffDomain();
  if (domain && profile.domain !== domain) {
    throw new GoogleError(`Use your @${domain} Google account to sign in to the back office.`, 403);
  }
}

function publicConfig() {
  return { clientId: enabled() ? clientId() : null };
}

module.exports = {
  enabled,
  verify,
  checkStaffDomain,
  publicConfig,
  GoogleError,
  _setVerifier: (fn) => { verifier = fn; }
};
