const auth = require('./auth');
const customers = require('./customers');
const storeCredit = require('./storeCredit');

// A signed-in customer's store credit, used at website checkout. Credit is kept
// per email, or per phone ("phone:<10 digits>") for customers without one, so an
// account can hold credit under its email and under a phone it proved is its own.
const fail = (message, status = 400, code) => Object.assign(new Error(message), { status, statusCode: status, code });

// Stripe won't charge a card less than 50 cents, so credit never leaves less than that.
const CARD_MINIMUM_CENTS = 50;

function keysFor(customer) {
  if (!customer) return [];
  const keys = [];
  if (customer.email) keys.push(auth.normalizeEmail(customer.email));
  const phone = String(customer.verifiedPhone || '');
  if (phone.length === 10) keys.push(`phone:${phone}`);
  return keys;
}

async function balanceCents(customer) {
  let total = 0;
  for (const key of keysFor(customer)) total += Math.max(0, await storeCredit.balanceCents(key));
  return total;
}

// The signed-in customer, from the Authorization header (null when signed out).
async function fromRequest(req) {
  const token = auth.bearer(req);
  return token ? customers.fromToken(token) : null;
}

async function byId(id) {
  if (!id) return null;
  const customer = await customers.customers.get(String(id));
  return customer && customer.active !== false ? customer : null;
}

// How much credit goes on an order of totalCents: all of it, or as much as they have,
// leaving at least 50 cents for the card when the card pays the rest.
function amountToApply(balance, totalCents) {
  const total = Math.max(0, Math.round(totalCents));
  let applied = Math.min(Math.max(0, balance), total);
  const left = total - applied;
  if (left > 0 && left < CARD_MINIMUM_CENTS) applied = Math.max(0, total - CARD_MINIMUM_CENTS);
  return applied;
}

// What checkout should show and charge. useCredit: the customer chose to use it.
async function forCheckout(req, totalCents) {
  const customer = await fromRequest(req);
  if (!customer) return { customer: null, available: 0, applied: 0 };
  const available = await balanceCents(customer);
  const applied = req.body?.useStoreCredit ? amountToApply(available, totalCents) : 0;
  return { customer, available, applied };
}

// Take amountCents of the customer's credit, from their email's balance first.
// All or nothing: if they no longer have enough, whatever was taken goes back.
async function spend(customer, amountCents, { reason, orderId = '', reference = '' }) {
  let left = Math.round(amountCents);
  const taken = [];
  try {
    for (const key of keysFor(customer)) {
      if (left <= 0) break;
      const take = Math.min(Math.max(0, await storeCredit.balanceCents(key)), left);
      if (take <= 0) continue;
      await storeCredit.add(key, { amountCents: -take, reason, by: 'Customer', orderId, reference });
      taken.push({ key, amountCents: take });
      left -= take;
    }
    if (left > 0) throw fail('Your store credit balance changed. Check out again to see what is left.', 409, 'STORE_CREDIT_CHANGED');
  } catch (error) {
    await giveBack(taken, 'Returned: checkout did not finish');
    throw error;
  }
  return taken;
}

async function giveBack(taken, reason) {
  for (const entry of taken) {
    await storeCredit.add(entry.key, { amountCents: entry.amountCents, reason, by: 'Customer' }).catch((error) => {
      console.error('Could not return store credit:', entry.key, entry.amountCents, error.message);
    });
  }
}

module.exports = { keysFor, balanceCents, fromRequest, byId, amountToApply, forCheckout, spend, giveBack, CARD_MINIMUM_CENTS };
