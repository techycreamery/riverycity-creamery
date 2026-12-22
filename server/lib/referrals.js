// Referral codes: part of the rewards plans (Marketing → Rewards). A plan with a
// "bringing in a friend" way to earn gives every customer in it a code to pass on.
// A friend types it in the discount code box; when their order is completed the
// person whose code it is earns points in that plan (see rewards.js).
//
// One code per customer, whichever plans are running:
//   reward_referral_codes { _id: customerKey, customerKey, code }
// An order placed with one keeps { code, benefit } in `referral` (never who it
// belongs to: the friend can see their own order).
const crypto = require('crypto');
const store = require('./store');
const discounts = require('./discounts');
const launch = require('./launch');

const codes = store.collection('reward_referral_codes');
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I/L
const cents = (value) => Math.round(Number(value || 0) * 100);
const dollars = (amount) => `$${Number(amount).toFixed(2).replace(/\.00$/, '')}`;
const mailOf = (value) => String(value || '').trim().toLowerCase();
const refuse = (message) => new discounts.DiscountError(message);
const rewards = () => require('./rewards');

async function find(code) {
  const wanted = String(code || '').trim().toUpperCase();
  return wanted ? codes.findOne({ code: wanted }) : null;
}

async function newCode(firstName) {
  const name = String(firstName || '').normalize('NFD').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 10) || 'FRIEND';
  for (let tries = 0; tries < 20; tries += 1) {
    const code = `${name}-${Array.from({ length: 4 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('')}`;
    if (code !== launch.PARTY_NIGHT.code && !(await find(code)) && !(await discounts.findCode(code))) return code;
  }
  throw new Error('A referral code could not be made. Please try again.');
}

// A customer's own code, made the first time it's needed. keys: see rewards.keysForCustomer.
async function codeFor(keys, firstName = '') {
  for (const key of keys) {
    const saved = await codes.get(key);
    if (saved) return saved.code;
  }
  const code = await newCode(firstName);
  let failed = null;
  try {
    await codes.insert({ _id: keys[0], customerKey: keys[0], code });
  } catch (error) {
    failed = error;
  }
  // Read back: another request may have made theirs at the same moment, and the first one stays.
  const saved = await codes.get(keys[0]);
  if (!saved) throw failed;
  return saved.code;
}

// The running referral offers a customer can pass on: [{ plan, rule }].
async function offersOf(customerKey, { storeId = '', at = new Date() } = {}) {
  const { date } = rewards().shopDate(at);
  const offers = [];
  for (const plan of await rewards().listPlans()) {
    const rule = (plan.earn || []).find((entry) => entry.type === 'referral');
    if (rule && rewards().runningOn(plan, date) && (await rewards().inPlan(plan, customerKey, { storeId }))) offers.push({ plan, rule });
  }
  return offers;
}

// Every email and phone known to be this customer's, from their account and orders.
async function contactsOf(customerKey, orders) {
  const customers = require('./customers');
  const byPhone = customerKey.startsWith('phone:');
  const person = byPhone ? await customers.findByPhoneOnly(customerKey.slice(6)) : await customers.findByEmail(customerKey);
  const emails = new Set([byPhone ? '' : customerKey, mailOf(person?.email)].filter(Boolean));
  const phones = new Set([byPhone ? customerKey.slice(6) : '', discounts.phoneDigits(person?.phone), discounts.phoneDigits(person?.verifiedPhone)].filter(Boolean));
  for (const { customer } of orders) {
    const phone = discounts.phoneDigits(customer?.phone);
    if (phone && emails.has(mailOf(customer?.email))) phones.add(phone);
  }
  return { emails, phones };
}

// Whether a friend may use a code on an order now (or could when it was placed).
// Returns the offers that count, or throws a DiscountError the friend can read.
async function check(referrer, { email, phone, storeId = '', subtotalCents = 0, orderId = '', placedAt = null }) {
  let offers = await offersOf(referrer.customerKey, { storeId });
  if (!offers.length) throw refuse("That code isn't active right now.");
  const mail = mailOf(email);
  const digits = discounts.phoneDigits(phone);
  if (!mail && !digits) throw refuse('Enter your email or phone number, then apply your friend’s code again.');
  const all = await require('./orders').list();
  const own = await contactsOf(referrer.customerKey, all);
  if (own.emails.has(mail) || own.phones.has(digits)) throw refuse('That’s your own code. Give it to a friend to use on their order.');
  const orderedBefore = all.some((order) => String(order._id) !== String(orderId) && order.status !== 'Cancelled'
    && (!placedAt || new Date(order.createdAt) < new Date(placedAt))
    && ((mail && mailOf(order.customer?.email) === mail) || (digits && discounts.phoneDigits(order.customer?.phone) === digits)));
  if (orderedBefore) offers = offers.filter(({ rule }) => !rule.firstOrderOnly);
  if (!offers.length) throw refuse('That code is for a first order, and you’ve ordered with us before.');
  const least = Math.min(...offers.map(({ rule }) => Number(rule.minSubtotal || 0)));
  offers = offers.filter(({ rule }) => subtotalCents >= cents(rule.minSubtotal));
  if (!offers.length) throw refuse(`That code needs an order of ${dollars(least)} or more.`);
  return offers;
}

// ---- What the friend gets ----
const benefitText = (benefit) => (benefit ? `${benefit.type === 'percent' ? `${benefit.value}%` : dollars(benefit.value)} off` : '');
const offCents = (benefit, subtotalCents) => (benefit
  ? Math.min(subtotalCents, benefit.type === 'percent' ? Math.round((subtotalCents * benefit.value) / 100) : cents(benefit.value))
  : 0);
const best = (offers, subtotalCents) => offers.map(({ rule }) => rule.friend).filter(Boolean)
  .sort((a, b) => offCents(b, subtotalCents) - offCents(a, subtotalCents))[0] || null;

// For orderPayload's pricing: null when it isn't a referral code.
// kept: the order already has it (an edit), so it's only priced again.
// paid: the card was already charged with it, so nothing may block saving the
// order: whichever offer gives the total that was charged is used.
async function forPricing({ code, kept = false, existing = null, paid = false, chargedCents = null, feeCents = 0, subtotalCents, ...who }) {
  if (kept && existing?.code === code) return priced(code, existing.benefit, subtotalCents);
  const referrer = await find(code);
  if (!referrer) return null;
  if (paid) {
    const offered = (await rewards().listPlans()).flatMap((plan) => plan.earn || []).map((rule) => rule.friend).filter(Boolean);
    const charged = [null, ...offered].find((benefit) => subtotalCents + feeCents - offCents(benefit, subtotalCents) === chargedCents);
    return priced(code, charged || null, subtotalCents);
  }
  return priced(code, best(await check(referrer, { ...who, subtotalCents }), subtotalCents), subtotalCents);
}
function priced(code, benefit, subtotalCents) {
  const amount = offCents(benefit, subtotalCents);
  return { code, benefit: benefit || null, lines: amount ? [{ label: `From a friend: ${benefitText(benefit)}`, amount }] : [], cents: amount };
}

// ---- When the friend's order is completed ----
// { referrerKey, offers } if the order still counts, or null. Checked again here:
// the email may have changed at checkout, and the plan may have ended.
async function forOrder(order) {
  if (!order.referral?.code || order.refundStatus === 'refunded') return null;
  const referrer = await find(order.referral.code);
  if (!referrer) return null;
  try {
    const offers = await check(referrer, {
      email: order.customer?.email, phone: order.customer?.phone, storeId: order.storeId,
      subtotalCents: cents(order.subtotal), orderId: order._id, placedAt: order.createdAt
    });
    return { referrerKey: referrer.customerKey, offers };
  } catch (error) {
    if (error instanceof discounts.DiscountError) return null;
    throw error;
  }
}

// For the account page and the customer's record: their code and what it's worth,
// or null while no plan has a referral offer for them.
async function summaryFor(keys, { firstName = '' } = {}) {
  if (!keys.length) return null;
  const offers = await offersOf(keys[0]);
  if (!offers.length) return null;
  return {
    code: await codeFor(keys, firstName),
    offers: offers.map(({ plan, rule }) => ({
      plan: plan.name,
      you: rewards().referralEarns(rule, plan.unit),
      friend: benefitText(rule.friend),
      firstOrderOnly: rule.firstOrderOnly,
      minSubtotal: rule.minSubtotal || 0
    })),
    friends: await rewards().referredCount(keys)
  };
}

module.exports = { find, codeFor, check, forPricing, forOrder, summaryFor };
