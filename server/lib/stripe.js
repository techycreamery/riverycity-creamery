const Stripe = require('stripe');

// Stripe's API version is pinned here, not left to the library: a new stripe
// library major moves to a newer API version, which can change what Stripe
// accepts and returns (e.g. 2026-09-30.endive drops payment_method_types on
// PaymentIntents). Move this forward on purpose, after testing checkout.
const STRIPE_API_VERSION = '2026-08-26.dahlia';

let stripeClient = null;
let testClient = null;

function getStripeClient() {
  if (testClient) return testClient;
  if (!process.env.STRIPE_SECRET_KEY) {
    return null;
  }

  if (!stripeClient) {
    stripeClient = new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: STRIPE_API_VERSION });
  }

  return stripeClient;
}

// 'live' or 'test', from the secret key. Test and live Stripe objects (products,
// prices, checkout sessions) can't see each other.
function stripeMode() {
  return /^(sk|rk)_live_/.test(String(process.env.STRIPE_SECRET_KEY || '').trim()) ? 'live' : 'test';
}

// Tests only: stand in a fake Stripe client (pass null to remove it).
function setStripeClientForTests(client) {
  testClient = client;
}

module.exports = {
  getStripeClient,
  setStripeClientForTests,
  stripeMode
};
