const Stripe = require('stripe');

let stripeClient = null;
let testClient = null;

function getStripeClient() {
  if (testClient) return testClient;
  if (!process.env.STRIPE_SECRET_KEY) {
    return null;
  }

  if (!stripeClient) {
    stripeClient = new Stripe(process.env.STRIPE_SECRET_KEY);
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
