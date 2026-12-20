const Stripe = require('stripe');

// Stripe's API version is pinned here, not left to the library: a new stripe
// library major moves to a newer API version, which can change what Stripe
// accepts and returns. Move it forward on purpose, after testing checkout, and
// keep the website's @stripe/stripe-js on the matching release (10 = endive).
const STRIPE_API_VERSION = '2026-12-16.endive';

// Website checkout takes cards only (Apple Pay, Google Pay and Link are card
// payments). Since endive, a PaymentIntent can't list payment_method_types;
// payment methods come from a Stripe "payment method configuration" instead.
// Other methods (Klarna, Cash App, bank debits...) send the customer to another
// site, which checkout doesn't support.
const CHECKOUT_CONFIGURATION_NAME = 'Steel Barrel checkout (cards only)';
const CHECKOUT_METHODS = ['card', 'apple_pay', 'google_pay', 'link'];
// Used only if the configuration can't be found or made (e.g. a restricted key):
// every other PaymentIntent payment method type, as of 2026-12.
const NON_CARD_TYPES = ['acss_debit', 'affirm', 'afterpay_clearpay', 'alipay', 'alma', 'amazon_pay', 'au_becs_debit', 'bacs_debit', 'bancontact', 'billie', 'bizum', 'blik', 'boleto', 'cashapp', 'crypto', 'customer_balance', 'eps', 'fpx', 'giropay', 'grabpay', 'ideal', 'kakao_pay', 'klarna', 'konbini', 'kr_card', 'mb_way', 'mobilepay', 'multibanco', 'naver_pay', 'nz_bank_account', 'oxxo', 'p24', 'pay_by_bank', 'payco', 'paynow', 'paypal', 'paypay', 'payto', 'pix', 'promptpay', 'revolut_pay', 'samsung_pay', 'satispay', 'scalapay', 'sepa_debit', 'sequra', 'sofort', 'sunbit', 'swish', 'twint', 'upi', 'us_bank_account', 'vipps', 'wechat_pay', 'wero', 'zip'];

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

const configurationByMode = {};

// Finds (or, the first time, makes) the cards-only payment method configuration.
// STRIPE_PAYMENT_METHOD_CONFIGURATION can name one made in the Stripe Dashboard.
async function checkoutConfiguration(stripe) {
  const chosen = String(process.env.STRIPE_PAYMENT_METHOD_CONFIGURATION || '').trim();
  if (chosen) return chosen;
  const mode = stripeMode();
  if (!configurationByMode[mode]) {
    configurationByMode[mode] = (async () => {
      const existing = await stripe.paymentMethodConfigurations.list({ limit: 100 });
      const found = existing.data.find((entry) => entry.name === CHECKOUT_CONFIGURATION_NAME && entry.active);
      if (found) return found.id;
      // Every method the account's default configuration knows about, turned off
      // unless checkout supports it.
      const base = existing.data.find((entry) => entry.is_default) || existing.data[0] || {};
      const methods = Object.keys(base).filter((key) => base[key] && typeof base[key] === 'object' && 'display_preference' in base[key]);
      const params = { name: CHECKOUT_CONFIGURATION_NAME };
      for (const method of new Set([...methods, ...CHECKOUT_METHODS])) {
        params[method] = { display_preference: { preference: CHECKOUT_METHODS.includes(method) ? 'on' : 'off' } };
      }
      const made = await stripe.paymentMethodConfigurations.create(params);
      console.log(`Stripe: made the "${CHECKOUT_CONFIGURATION_NAME}" payment method configuration (${mode}).`);
      return made.id;
    })().catch((error) => {
      delete configurationByMode[mode];
      throw error;
    });
  }
  return configurationByMode[mode];
}

// What to add to stripe.paymentIntents.create so website checkout is cards only.
// allow_redirects 'never' also keeps out anything that would send the customer
// to another site, and lets a card payment be confirmed without a return page.
async function cardOnlyPaymentParams(stripe) {
  const noRedirects = { automatic_payment_methods: { enabled: true, allow_redirects: 'never' } };
  try {
    return { ...noRedirects, payment_method_configuration: await checkoutConfiguration(stripe) };
  } catch (error) {
    console.warn(`Stripe: couldn't use a cards-only payment method configuration (${error.message}); excluding other methods instead.`);
    return { ...noRedirects, excluded_payment_method_types: NON_CARD_TYPES };
  }
}

// Tests only: stand in a fake Stripe client (pass null to remove it).
function setStripeClientForTests(client) {
  testClient = client;
  Object.keys(configurationByMode).forEach((key) => delete configurationByMode[key]);
}

module.exports = {
  STRIPE_API_VERSION,
  cardOnlyPaymentParams,
  getStripeClient,
  setStripeClientForTests,
  stripeMode
};
