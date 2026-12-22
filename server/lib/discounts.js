// Discount codes: what each one takes off, and the math. Amounts are in cents
// inside this file; codes are stored with dollar values for easy editing.
const mongoose = require('mongoose');
const crypto = require('crypto');
const DiscountCode = require('../models/DiscountCode');

class DiscountError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 400;
    this.code = 'DISCOUNT_CODE';
  }
}

// Item types a "category" discount can target, and the products in each.
const CATEGORIES = {
  'take-home': { label: 'Pints, quarts and half gallons', productIds: ['take-home', 'prepackaged'] },
  cakes: { label: 'Ice cream cakes', productIds: ['ice-cream-cake'] },
  'party-boxes': { label: 'Party boxes', productIds: ['party-box'] },
  'ice-cream-boxes': { label: 'Ice cream boxes', productIds: ['ice-cream-boxes'] },
  sandwiches: { label: 'Ice cream sandwiches', productIds: ['ice-cream-sandwiches'] },
  scoops: { label: 'Take-home scoops', productIds: ['take-home-scoops'] },
  cones: { label: 'Waffle cones', productIds: ['homemade-waffle-cones', 'cones-toppings'] },
  drinks: { label: 'Drinks, floats and affogato', productIds: ['drinks-floats', 'drinks', 'floats', 'affogato'] }
};

// Products an "item" discount can target (the take-home product can be narrowed by flavor and size).
const PRODUCTS = {
  'take-home': 'Pint, quart or half gallon',
  'ice-cream-cake': 'Ice cream cake',
  'party-box': 'Party in a box',
  'ice-cream-sandwiches': 'Ice cream sandwiches (6 pack)',
  'ice-cream-boxes': 'Ice cream box',
  'take-home-scoops': 'Take-home scoops',
  'homemade-waffle-cones': 'Waffle cones',
  'drinks-floats': 'Drinks and floats',
  affogato: 'Affogato'
};

function categoryOf(productId) {
  if (String(productId).startsWith('addon:')) return 'add-ons';
  return Object.keys(CATEGORIES).find((key) => CATEGORIES[key].productIds.includes(productId)) || null;
}

function sameText(a, b) {
  return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
}

function itemMatches(benefit, item) {
  if (benefit.target === 'category') return categoryOf(item.productId) === benefit.category;
  if (benefit.target !== 'item') return false;
  const productMatches = benefit.productId === item.productId ||
    (benefit.productId === 'take-home' && item.productId === 'prepackaged');
  if (!productMatches) return false;
  if (benefit.flavor && !sameText(benefit.flavor, item.flavor)) return false;
  if (benefit.size && !sameText(benefit.size, String(item.size || '').split(' · ').pop())) return false;
  return true;
}

function dollars(cents) {
  return `$${(cents / 100).toFixed(2).replace(/\.00$/, '')}`;
}

function benefitLabel(benefit) {
  const off = benefit.type === 'percent' ? `${benefit.value}% off` : `${dollars(Math.round(benefit.value * 100))} off`;
  if (benefit.target === 'delivery') {
    return benefit.type === 'percent' && benefit.value >= 100 ? 'Free delivery' : `${off} delivery`;
  }
  if (benefit.target === 'order') return `${off} your order`;
  const each = benefit.type === 'amount' ? ' each' : '';
  if (benefit.target === 'category') return `${off}${each} ${CATEGORIES[benefit.category]?.label.toLowerCase() || benefit.category}`;
  const name = [benefit.flavor, benefit.size, PRODUCTS[benefit.productId] || benefit.productId].filter(Boolean).join(' ');
  return `${off}${each} ${name}`;
}

// Checks and cleans a code definition from the admin. Throws DiscountError.
function validateDefinition(input = {}) {
  const code = String(input.code || '').trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code)) {
    throw new DiscountError('Codes are 3 to 32 letters, numbers, dashes or underscores.');
  }
  const benefits = Array.isArray(input.benefits) ? input.benefits : [];
  if (!benefits.length) throw new DiscountError('Add at least one discount to the code.');
  const cleanBenefits = benefits.map((benefit = {}) => {
    const target = benefit.target;
    const type = benefit.type;
    const value = Number(benefit.value);
    if (!['delivery', 'order', 'category', 'item'].includes(target)) throw new DiscountError('Choose what each discount applies to.');
    if (!['percent', 'amount'].includes(type)) throw new DiscountError('Choose percent or dollar amount for each discount.');
    if (!Number.isFinite(value) || value <= 0) throw new DiscountError('Each discount needs a value above 0.');
    if (type === 'percent' && value > 100) throw new DiscountError('A percent discount can be at most 100%.');
    if (type === 'amount' && value > 10000) throw new DiscountError('A dollar discount can be at most $10,000.');
    const clean = { target, type, value: Math.round(value * 100) / 100 };
    if (target === 'category') {
      if (!CATEGORIES[benefit.category]) throw new DiscountError('Choose which type of item the discount applies to.');
      clean.category = benefit.category;
    }
    if (target === 'item') {
      if (!PRODUCTS[benefit.productId]) throw new DiscountError('Choose which item the discount applies to.');
      clean.productId = benefit.productId;
      if (benefit.flavor) clean.flavor = String(benefit.flavor).trim();
      if (benefit.size) clean.size = String(benefit.size).trim();
    }
    return clean;
  });
  const parseDate = (value, what) => {
    if (!value) return undefined;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw new DiscountError(`The ${what} date isn't valid.`);
    return date;
  };
  const startsAt = parseDate(input.startsAt, 'start');
  const endsAt = parseDate(input.endsAt, 'end');
  if (startsAt && endsAt && endsAt <= startsAt) throw new DiscountError('The end date must be after the start date.');
  const maxUses = input.maxUses === '' || input.maxUses === undefined || input.maxUses === null ? undefined : Number(input.maxUses);
  if (maxUses !== undefined && (!Number.isInteger(maxUses) || maxUses < 1)) throw new DiscountError('Maximum uses must be a whole number of at least 1.');
  const minSubtotal = input.minSubtotal === '' || input.minSubtotal === undefined || input.minSubtotal === null ? undefined : Number(input.minSubtotal);
  if (minSubtotal !== undefined && (!Number.isFinite(minSubtotal) || minSubtotal < 0)) throw new DiscountError('Minimum order must be 0 or more.');
  // Who may use it: emails and/or phone numbers, one per line (the admin form sends
  // them together as allowedEmails; phones are kept apart as 10 digits).
  const listOf = (value) => (Array.isArray(value) ? value : String(value || '').split(/[\n,;]+/));
  const entries = [...listOf(input.allowedEmails), ...listOf(input.allowedPhones)].map((entry) => String(entry).trim()).filter(Boolean);
  const allowedEmails = [];
  const allowedPhones = [];
  for (const entry of entries) {
    if (entry.includes('@')) {
      const email = entry.replace(/\s+/g, '').toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new DiscountError(`"${entry}" isn't a valid email.`);
      allowedEmails.push(email);
    } else {
      const digits = phoneDigits(entry);
      if (!digits) throw new DiscountError(`"${entry}" isn't a valid email or 10-digit phone number.`);
      allowedPhones.push(digits);
    }
  }
  return {
    code,
    description: String(input.description || '').trim().slice(0, 200),
    active: input.active !== false,
    startsAt,
    endsAt,
    maxUses,
    minSubtotal,
    allowedEmails: [...new Set(allowedEmails)],
    allowedPhones: [...new Set(allowedPhones)],
    benefits: cleanBenefits
  };
}

// Whether a code can be used right now by this customer. Throws DiscountError.
// paid: the customer already paid with this code (it was checked when the payment was
// set up), so nothing about it may now block saving their order.
// A US phone number as 10 digits, or '' if it isn't one.
function phoneDigits(value) {
  const digits = String(value || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return digits.length === 10 ? digits : '';
}

// Whether the code is limited to certain people, and whether this email or phone is one of them.
function restricted(definition) {
  return Boolean(definition.allowedEmails?.length || definition.allowedPhones?.length);
}
function belongsTo(definition, { email, phone } = {}) {
  const mail = String(email || '').trim().toLowerCase();
  const digits = phoneDigits(phone);
  return (Boolean(mail) && (definition.allowedEmails || []).includes(mail)) || (Boolean(digits) && (definition.allowedPhones || []).includes(digits));
}

// Whether a code can be used right now, ignoring who and how much.
function isOpen(definition, now = new Date()) {
  if (!definition?.active) return false;
  if (definition.startsAt && now < new Date(definition.startsAt)) return false;
  if (definition.endsAt && now > new Date(definition.endsAt)) return false;
  if (definition.maxUses && (definition.timesUsed || 0) >= definition.maxUses) return false;
  return true;
}

function assertUsable(definition, { email, phone, subtotalCents, now = new Date(), paid = false }) {
  if (!definition) throw new DiscountError('That code isn\'t valid.');
  if (paid) return;
  if (!definition.active) throw new DiscountError('That code isn\'t valid.');
  if (definition.startsAt && now < new Date(definition.startsAt)) throw new DiscountError('That code isn\'t valid right now.');
  if (definition.endsAt && now > new Date(definition.endsAt)) throw new DiscountError('That code has expired.');
  if (definition.maxUses && (definition.timesUsed || 0) >= definition.maxUses) throw new DiscountError('That code has been used up.');
  if (restricted(definition) && !belongsTo(definition, { email, phone })) {
    if (!email && !phoneDigits(phone)) throw new DiscountError('Enter the email or phone number this code was sent to, then apply it again.');
    throw new DiscountError('That code belongs to a different email or phone number.');
  }
  if (definition.minSubtotal && subtotalCents < Math.round(definition.minSubtotal * 100)) {
    throw new DiscountError(`That code needs an order of ${dollars(Math.round(definition.minSubtotal * 100))} or more.`);
  }
}

// The discount a code gives on a priced order. items carry price (dollars) and quantity.
// Item and type discounts come first, then cart-total discounts on what's left, then delivery.
function calculateDiscount(definition, items, deliveryFeeCents) {
  const remaining = items.map((item) => Math.round(item.price * 100) * item.quantity);
  const lines = [];
  let deliveryOff = 0;

  for (const benefit of definition.benefits) {
    let off = 0;
    if (benefit.target === 'category' || benefit.target === 'item') {
      items.forEach((item, index) => {
        if (!itemMatches(benefit, item) || remaining[index] <= 0) return;
        const lineOff = benefit.type === 'percent'
          ? Math.round((remaining[index] * benefit.value) / 100)
          : Math.round(benefit.value * 100) * item.quantity;
        const applied = Math.min(lineOff, remaining[index]);
        remaining[index] -= applied;
        off += applied;
      });
    }
    if (off > 0) lines.push({ label: benefitLabel(benefit), amount: off });
  }

  for (const benefit of definition.benefits.filter((b) => b.target === 'order')) {
    const base = remaining.reduce((sum, cents) => sum + cents, 0);
    if (base <= 0) continue;
    const off = Math.min(base, benefit.type === 'percent' ? Math.round((base * benefit.value) / 100) : Math.round(benefit.value * 100));
    // Spread the cut across lines so later discounts see what's left.
    let left = off;
    remaining.forEach((cents, index) => {
      const share = index === remaining.length - 1 ? left : Math.min(left, Math.round((off * cents) / base));
      remaining[index] -= share;
      left -= share;
    });
    if (off > 0) lines.push({ label: benefitLabel(benefit), amount: off });
  }

  for (const benefit of definition.benefits.filter((b) => b.target === 'delivery')) {
    const base = deliveryFeeCents - deliveryOff;
    if (base <= 0) continue;
    const off = Math.min(base, benefit.type === 'percent' ? Math.round((base * benefit.value) / 100) : Math.round(benefit.value * 100));
    deliveryOff += off;
    if (off > 0) lines.push({ label: benefitLabel(benefit), amount: off });
  }

  return { lines, totalCents: lines.reduce((sum, line) => sum + line.amount, 0) };
}

// ---- storage: MongoDB when connected, otherwise in memory (local development) ----

const memoryCodes = new Map();

function connected() {
  return mongoose.connection.readyState === 1;
}

async function findCode(code) {
  const key = String(code || '').trim().toUpperCase();
  if (!key) return null;
  if (connected()) return DiscountCode.findOne({ code: key }).lean();
  return memoryCodes.get(key) || null;
}

async function listCodes() {
  if (connected()) return DiscountCode.find().sort({ createdAt: -1 }).lean();
  return [...memoryCodes.values()].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

async function createCode(input) {
  const clean = validateDefinition(input);
  if (await require('./referrals').find(clean.code)) throw new DiscountError(`${clean.code} is a customer's referral code. Choose another name.`);
  if (await findCode(clean.code)) throw new DiscountError(`A code named ${clean.code} already exists.`);
  if (connected()) return (await new DiscountCode(clean).save()).toObject();
  const saved = { _id: crypto.randomUUID(), ...clean, timesUsed: 0, createdAt: new Date(), updatedAt: new Date() };
  memoryCodes.set(clean.code, saved);
  return saved;
}

async function updateCode(code, input) {
  const existing = await findCode(code);
  if (!existing) {
    const error = new DiscountError('That code no longer exists.');
    error.statusCode = 404;
    throw error;
  }
  // The admin form sends emails and phones together in allowedEmails: then it replaces both lists.
  const people = input.allowedEmails !== undefined && input.allowedPhones === undefined ? { allowedPhones: [] } : {};
  const clean = validateDefinition({ ...existing, ...people, ...input, code: existing.code });
  if (connected()) {
    const optional = ['startsAt', 'endsAt', 'maxUses', 'minSubtotal'];
    const unset = Object.fromEntries(optional.filter((field) => clean[field] === undefined).map((field) => [field, 1]));
    const set = Object.fromEntries(Object.entries(clean).filter(([, value]) => value !== undefined));
    return DiscountCode.findOneAndUpdate({ code: existing.code }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { returnDocument: 'after' }).lean();
  }
  const saved = { ...existing, ...clean, updatedAt: new Date() };
  memoryCodes.set(existing.code, saved);
  return saved;
}

async function recordUse(code) {
  const key = String(code || '').trim().toUpperCase();
  if (!key) return;
  if (connected()) {
    await DiscountCode.updateOne({ code: key }, { $inc: { timesUsed: 1 } });
    return;
  }
  const existing = memoryCodes.get(key);
  if (existing) existing.timesUsed = (existing.timesUsed || 0) + 1;
}

function discountOptions() {
  return {
    categories: Object.entries(CATEGORIES).map(([id, { label }]) => ({ id, label })),
    products: Object.entries(PRODUCTS).map(([id, label]) => ({ id, label }))
  };
}

// Codes set aside for this customer (by email or phone) that can be used now.
async function codesFor({ email, phone }) {
  if (!email && !phoneDigits(phone)) return [];
  const now = new Date();
  return (await listCodes()).filter((code) => restricted(code) && belongsTo(code, { email, phone }) && isOpen(code, now));
}

module.exports = {
  codesFor,
  phoneDigits,
  CATEGORIES,
  PRODUCTS,
  DiscountError,
  assertUsable,
  benefitLabel,
  calculateDiscount,
  categoryOf,
  createCode,
  discountOptions,
  findCode,
  listCodes,
  recordUse,
  updateCode,
  validateDefinition,
  _memoryCodes: memoryCodes
};
