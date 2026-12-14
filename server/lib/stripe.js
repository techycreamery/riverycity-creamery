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

// Tests only: stand in a fake Stripe client (pass null to remove it).
function setStripeClientForTests(client) {
  testClient = client;
}

module.exports = {
  getStripeClient,
  setStripeClientForTests
};
