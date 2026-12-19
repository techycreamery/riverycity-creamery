const crypto = require('crypto');
const auth = require('./auth');
const { formatName, formatFullName } = require('./names');
const store = require('./store');

// Customer records, one per email. A record with a password is a login account
// (Rewards sign-up); staff can also keep notes on customers who only ordered.
const customers = store.collection('customers');

const TOKEN_SECRET = () => process.env.CUSTOMER_TOKEN_SECRET || `${process.env.ADMIN_TOKEN_SECRET || 'river-city-admin-secret'}:customers`;
const SESSION_DAYS = 30;
const RESET_HOURS = 48;

function publicCustomer(customer) {
  if (!customer) return null;
  const { passwordHash, resetTokenHash, signInCode, photoId, ...rest } = customer;
  return { ...rest, photoUrl: photoId ? `/api/account/photos/${photoId}` : '', hasAccount: Boolean(passwordHash || customer.googleId), signsInWithGoogle: Boolean(customer.googleId), active: customer.active !== false };
}

function sessionFor(customer) {
  const token = auth.sign(
    { sub: customer._id, email: customer.email, kind: 'customer', expiresAt: Date.now() + SESSION_DAYS * 86400000 },
    TOKEN_SECRET()
  );
  return { token, customer: publicCustomer(customer) };
}

const findByEmail = (email) => {
  const normalized = auth.normalizeEmail(email);
  return normalized ? customers.findOne({ email: normalized }) : Promise.resolve(null);
};

async function signup({ firstName, lastName, email, phone, password }) {
  const normalized = auth.normalizeEmail(email);
  if (!auth.looksLikeEmail(normalized)) throw new Error('Enter a valid email address.');
  if (!String(firstName || '').trim()) throw new Error('Enter your first name.');
  const problem = auth.passwordProblem(password);
  if (problem) throw new Error(problem);
  const existing = await findByEmail(normalized);
  if (existing && existing.passwordHash) throw new Error('An account with that email already exists. Try logging in.');
  if (existing && existing.active === false) throw new Error('This account is turned off. Please contact the creamery.');
  const fields = {
    email: normalized,
    firstName: formatName(firstName),
    lastName: formatName(lastName || '', { lastName: true }),
    phone: String(phone || existing?.phone || '').trim(),
    passwordHash: auth.hashPassword(password),
    active: true,
    lastLoginAt: new Date().toISOString()
  };
  const saved = existing ? await customers.update(existing._id, fields) : await customers.insert({ ...fields, source: 'Sign-up' });
  return sessionFor(saved);
}

async function login(email, password) {
  const customer = await findByEmail(email);
  if (!customer || customer.active === false || !auth.checkPassword(password, customer.passwordHash)) return null;
  const updated = await customers.update(customer._id, { lastLoginAt: new Date().toISOString() });
  return sessionFor(updated);
}

// Sign in with Google: finds the customer by their confirmed Google email, or
// makes their account. An account turned off by staff stays off.
async function googleLogin(profile) {
  const existing = await findByEmail(profile.email);
  if (existing && existing.active === false) throw new Error('This account is turned off. Please contact the creamery.');
  if (existing && existing.googleId && existing.googleId !== profile.googleId) {
    throw new Error('That email is linked to a different Google account.');
  }
  const now = new Date().toISOString();
  const fields = { googleId: profile.googleId, lastLoginAt: now, active: true };
  if (existing) {
    if (!existing.firstName && profile.firstName) fields.firstName = formatName(profile.firstName);
    if (!existing.lastName && profile.lastName) fields.lastName = formatName(profile.lastName, { lastName: true });
    if (!existing.accountCreatedAt) fields.accountCreatedAt = now;
    return sessionFor(await customers.update(existing._id, fields));
  }
  return sessionFor(await customers.insert({
    ...fields,
    email: profile.email,
    firstName: formatName(profile.firstName || ''),
    lastName: formatName(profile.lastName || '', { lastName: true }),
    phone: '',
    accountCreatedAt: now,
    source: 'Google sign-in'
  }));
}

async function fromToken(token) {
  const payload = auth.verify(token, TOKEN_SECRET());
  if (!payload || payload.kind !== 'customer') return null;
  const customer = await customers.get(payload.sub);
  return customer && customer.active !== false ? customer : null;
}

async function updateProfile(id, { firstName, lastName, phone }) {
  const patch = {};
  if (firstName !== undefined) patch.firstName = formatName(firstName);
  if (lastName !== undefined) patch.lastName = formatName(lastName, { lastName: true });
  if (phone !== undefined) patch.phone = String(phone).trim();
  return publicCustomer(await customers.update(id, patch));
}

// A one-time link to set a new password. Staff send it from the admin; customers
// can also ask for one, which is emailed once email sending is switched on.
async function newResetLink(id) {
  const customer = await customers.get(id);
  if (!customer) throw new Error('Customer not found.');
  const token = auth.newToken();
  await customers.update(id, { resetTokenHash: auth.sha256(token), resetExpiresAt: new Date(Date.now() + RESET_HOURS * 3600000).toISOString() });
  return { customer: publicCustomer(customer), token };
}

async function resetPassword(token, password) {
  const customer = token ? await customers.findOne({ resetTokenHash: auth.sha256(token) }) : null;
  if (!customer || new Date(customer.resetExpiresAt) < new Date()) throw new Error('This link has expired or was already used. Ask the creamery for a new one.');
  if (customer.active === false) throw new Error('This account is turned off. Please contact the creamery.');
  const problem = auth.passwordProblem(password);
  if (problem) throw new Error(problem);
  const updated = await customers.update(customer._id, {
    passwordHash: auth.hashPassword(password),
    resetTokenHash: null,
    resetExpiresAt: null,
    lastLoginAt: new Date().toISOString()
  });
  return sessionFor(updated);
}

// Staff edits. Creates a record for a customer who has only ordered.
async function upsertByEmail(email, changes) {
  const normalized = auth.normalizeEmail(email);
  if (!auth.looksLikeEmail(normalized)) throw new Error('Enter a valid email address.');
  const existing = await findByEmail(normalized);
  const patch = {};
  ['firstName', 'lastName', 'phone', 'notes'].forEach((key) => {
    if (changes[key] !== undefined) patch[key] = String(changes[key]).trim();
  });
  if (patch.firstName !== undefined) patch.firstName = formatName(patch.firstName);
  if (patch.lastName !== undefined) patch.lastName = formatName(patch.lastName, { lastName: true });
  if (changes.active !== undefined) patch.active = Boolean(changes.active);
  if (changes.tags !== undefined) patch.tags = require('./tags').cleanTags(changes.tags);
  const saved = existing ? await customers.update(existing._id, patch) : await customers.insert({ email: normalized, active: true, source: 'Staff', ...patch });
  return publicCustomer(saved);
}

const phoneDigits = (phone) => String(phone || '').replace(/\D/g, '').slice(-10);

// Customers who only gave a phone number (phone and walk-in orders) are kept by phone.
async function findByPhoneOnly(phone) {
  const digits = phoneDigits(phone);
  if (digits.length !== 10) return null;
  return (await customers.list()).find((record) => !record.email && phoneDigits(record.phone) === digits) || null;
}

async function upsertByPhone(phone, changes) {
  const digits = phoneDigits(phone);
  if (digits.length !== 10) throw new Error('Enter a 10-digit phone number.');
  const existing = await findByPhoneOnly(digits);
  const patch = {};
  ['firstName', 'lastName', 'notes'].forEach((key) => {
    if (changes[key] !== undefined) patch[key] = String(changes[key]).trim();
  });
  if (patch.firstName !== undefined) patch.firstName = formatName(patch.firstName);
  if (patch.lastName !== undefined) patch.lastName = formatName(patch.lastName, { lastName: true });
  if (changes.phone !== undefined && phoneDigits(changes.phone).length === 10) patch.phone = String(changes.phone).trim();
  if (changes.tags !== undefined) patch.tags = require('./tags').cleanTags(changes.tags);
  // Adding an email turns them into a regular (email) customer.
  const email = auth.normalizeEmail(changes.email);
  if (email) {
    if (!auth.looksLikeEmail(email)) throw new Error('Enter a valid email address.');
    if (await findByEmail(email)) throw new Error('Another customer already has that email.');
    patch.email = email;
  }
  const saved = existing
    ? await customers.update(existing._id, patch)
    : await customers.insert({ email: '', phone: String(changes.phone || digits).trim(), active: true, source: 'Staff', ...patch });
  return publicCustomer(saved);
}

// ---- Accounts made behind the scenes from orders ----
// Each customer who orders gets a record (no password). They sign in with an
// emailed link, and can set a password later with "Forgot password".
const orderContact = (order) => {
  const customer = order?.customer || {};
  return {
    email: auth.normalizeEmail(customer.email),
    firstName: formatName(customer.firstName || ''),
    lastName: formatName(customer.lastName || '', { lastName: true }),
    phone: String(customer.phone || '').trim()
  };
};

async function ensureForOrder(order) {
  const contact = orderContact(order);
  if (contact.email && auth.looksLikeEmail(contact.email)) {
    const existing = await findByEmail(contact.email);
    if (existing) {
      const fill = {};
      ['firstName', 'lastName', 'phone'].forEach((key) => {
        if (!existing[key] && contact[key]) fill[key] = contact[key];
      });
      return Object.keys(fill).length ? customers.update(existing._id, fill) : existing;
    }
    return customers.insert({ ...contact, active: true, source: 'Order', accountCreatedAt: new Date().toISOString() });
  }
  if (phoneDigits(contact.phone).length === 10 && !(await findByPhoneOnly(contact.phone))) {
    return customers.insert({ ...contact, email: '', active: true, source: 'Order', accountCreatedAt: new Date().toISOString() });
  }
  return null;
}

// Makes the accounts for everyone who ordered before this existed. Safe to run again.
async function syncFromOrders(orderList) {
  const records = await customers.list();
  const emails = new Set(records.map((record) => auth.normalizeEmail(record.email)).filter(Boolean));
  const phones = new Set(records.filter((record) => !record.email).map((record) => phoneDigits(record.phone)).filter(Boolean));
  let made = 0;
  // Oldest first, so the account carries the details from their first order.
  const sorted = [...orderList].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  for (const order of sorted) {
    const contact = orderContact(order);
    if (contact.email && auth.looksLikeEmail(contact.email)) {
      if (emails.has(contact.email)) continue;
      emails.add(contact.email);
    } else {
      const digits = phoneDigits(contact.phone);
      if (digits.length !== 10 || phones.has(digits)) continue;
      phones.add(digits);
      contact.email = '';
    }
    await customers.insert({ ...contact, active: true, source: 'Order', accountCreatedAt: new Date().toISOString() });
    made += 1;
  }
  return made;
}

// ---- Signing in with a link sent by email or text ----
// A signed link, so nothing needs saving. Short-lived when they ask for one;
// longer in order emails, so "Manage your order" keeps working.
// via 'email': the link went to the account's email. via 'sms': to its phone,
// and signing in with it proves they have that phone (their orders placed with
// that number then show in the account).
const LINK_KIND = 'customer-email-link';

function linkToken(customer, { hours = 1, via = 'email' } = {}) {
  const payload = { sub: customer._id, kind: LINK_KIND, via, expiresAt: Date.now() + hours * 3600000 };
  if (via === 'sms') payload.phone = phoneDigits(customer.phone);
  else payload.email = customer.email;
  return auth.sign(payload, TOKEN_SECRET());
}
const emailLinkToken = (customer, options = {}) => linkToken(customer, { ...options, via: 'email' });

async function signInWithLink(token) {
  const payload = auth.verify(String(token || ''), TOKEN_SECRET());
  if (!payload || payload.kind !== LINK_KIND || !(payload.expiresAt > Date.now())) {
    throw new Error('This sign-in link has expired. Ask for a new one.');
  }
  const customer = await customers.get(payload.sub);
  const viaText = payload.via === 'sms';
  const stillMatches = viaText
    ? customer && phoneDigits(customer.phone).length === 10 && phoneDigits(customer.phone) === payload.phone
    : customer && auth.normalizeEmail(customer.email) === auth.normalizeEmail(payload.email);
  if (!stillMatches) throw new Error('This sign-in link is no longer valid. Ask for a new one.');
  if (customer.active === false) throw new Error('This account is turned off. Please contact the creamery.');
  return finishSignIn(customer, viaText);
}

// Signing in with a link or code proves they own that email or phone.
async function finishSignIn(customer, viaText, extra = {}) {
  const now = new Date().toISOString();
  const changes = { lastLoginAt: now, ...extra };
  if (viaText) Object.assign(changes, { verifiedPhone: phoneDigits(customer.phone), phoneVerifiedAt: now });
  else changes.emailConfirmedAt = customer.emailConfirmedAt || now;
  return sessionFor(await customers.update(customer._id, changes));
}

// ---- Sign-in codes (the phone app) ----
// The app can't open the emailed or texted link, so the same message carries a
// 6-digit code to type in. It works for 15 minutes and allows 5 tries; asking
// again replaces it. Only a keyed hash of it is stored.
const CODE_MINUTES = 15;
const CODE_TRIES = 5;
const codeHash = (customerId, code) => crypto.createHmac('sha256', TOKEN_SECRET()).update(`${customerId}:${code}`).digest('hex');

async function newSignInCode(customer, { via = 'email' } = {}) {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await customers.update(customer._id, {
    signInCode: {
      hash: codeHash(customer._id, code),
      via,
      contact: via === 'sms' ? phoneDigits(customer.phone) : auth.normalizeEmail(customer.email),
      expiresAt: Date.now() + CODE_MINUTES * 60000,
      tries: 0
    }
  });
  return code;
}

async function signInWithCode({ email, phone, code } = {}) {
  const wrong = 'That code is wrong or has expired. Ask for a new one.';
  const normalized = auth.normalizeEmail(email);
  const digits = phoneDigits(phone);
  const via = normalized ? 'email' : 'sms';
  const contact = normalized || digits;
  if (!contact) throw new Error('Enter your email or phone number.');
  // Whichever account holds a live code for this email or phone.
  const record = (await customers.list()).find((entry) => entry.signInCode && entry.signInCode.via === via && entry.signInCode.contact === contact);
  const saved = record?.signInCode;
  if (!saved || !(saved.expiresAt > Date.now()) || saved.tries >= CODE_TRIES) throw new Error(wrong);
  const given = String(code || '').replace(/\D/g, '');
  const ok = given.length === 6 && crypto.timingSafeEqual(Buffer.from(codeHash(record._id, given)), Buffer.from(saved.hash));
  if (!ok) {
    await customers.update(record._id, { signInCode: { ...saved, tries: saved.tries + 1 } });
    throw new Error(saved.tries + 1 >= CODE_TRIES ? 'Too many wrong tries. Ask for a new code.' : wrong);
  }
  // Still theirs? (The email or phone could have changed since the code was sent.)
  const stillMatches = via === 'sms' ? phoneDigits(record.phone) === contact : auth.normalizeEmail(record.email) === contact;
  if (!stillMatches) throw new Error(wrong);
  if (record.active === false) throw new Error('This account is turned off. Please contact the creamery.');
  return finishSignIn(record, via === 'sms', { signInCode: null });
}

// "Send me an account link": finds the account for an email or phone number, or
// makes one, so anyone can get in (and see orders placed with that email or phone).
async function accountForContact({ email, phone } = {}) {
  const normalized = auth.normalizeEmail(email);
  if (normalized) {
    if (!auth.looksLikeEmail(normalized)) throw new Error('Enter a valid email address.');
    const existing = await findByEmail(normalized);
    if (existing) return existing;
    return customers.insert({ email: normalized, firstName: '', lastName: '', phone: '', active: true, source: 'Account link', accountCreatedAt: new Date().toISOString() });
  }
  const digits = phoneDigits(phone);
  if (digits.length !== 10) throw new Error('Enter a 10-digit phone number.');
  // An account that already has this number (from an order or their profile);
  // one with an email first, since that is where their orders usually are.
  const matches = (await customers.list()).filter((record) => phoneDigits(record.phone) === digits);
  const existing = matches.find((record) => record.email) || matches[0];
  if (existing) return existing;
  return customers.insert({ email: '', firstName: '', lastName: '', phone: digits, active: true, source: 'Account link', accountCreatedAt: new Date().toISOString() });
}

module.exports = { ensureForOrder, syncFromOrders, newSignInCode, signInWithCode, linkToken, emailLinkToken, signInWithLink, accountForContact, customers, publicCustomer, findByEmail, findByPhoneOnly, upsertByPhone, phoneDigits, signup, login, googleLogin, fromToken, updateProfile, newResetLink, resetPassword, upsertByEmail };
