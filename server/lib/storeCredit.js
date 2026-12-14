const store = require('./store');

// Store credit: a running ledger per customer. Customers are keyed the same way as
// the Customers list: their email, or "phone:<10 digits>" when they have no email.
// Positive entries add credit (a refund, a goodwill gesture); negative ones spend it.
const ledger = store.collection('store_credit');

const cents = (value) => Math.round(Number(value || 0) * 100);

async function entriesFor(customerKey) {
  const key = String(customerKey || '').toLowerCase();
  if (!key) return [];
  return (await ledger.list({ customerKey: key })).sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

async function balanceCents(customerKey) {
  return (await entriesFor(customerKey)).reduce((sum, entry) => sum + Number(entry.amountCents || 0), 0);
}

// Every customer's balance in one pass, for the Customers list.
async function balances() {
  const totals = new Map();
  for (const entry of await ledger.list()) {
    totals.set(entry.customerKey, (totals.get(entry.customerKey) || 0) + Number(entry.amountCents || 0));
  }
  return totals;
}

async function add(customerKey, { amountCents, reason, by, orderId = '', reference = '' }) {
  const key = String(customerKey || '').toLowerCase();
  if (!key) throw Object.assign(new Error('This customer has no email or phone number to hold store credit.'), { status: 400 });
  const amount = Math.round(Number(amountCents));
  if (!Number.isFinite(amount) || amount === 0) throw Object.assign(new Error('Enter an amount.'), { status: 400 });
  if (Math.abs(amount) > 100000) throw Object.assign(new Error('Store credit changes are limited to $1,000 at a time.'), { status: 400 });
  if (amount < 0 && (await balanceCents(key)) + amount < 0) {
    throw Object.assign(new Error('That is more than their store credit balance.'), { status: 400 });
  }
  return ledger.insert({
    customerKey: key,
    amountCents: amount,
    reason: String(reason || '').trim().slice(0, 200),
    by: by || 'Staff',
    orderId: String(orderId || ''),
    reference: String(reference || ''),
    at: new Date().toISOString()
  });
}

module.exports = { entriesFor, balanceCents, balances, add, cents };
