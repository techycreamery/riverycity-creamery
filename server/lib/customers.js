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
  const { passwordHash, resetTokenHash, ...rest } = customer;
  return { ...rest, hasAccount: Boolean(passwordHash || customer.googleId), signsInWithGoogle: Boolean(customer.googleId), active: customer.active !== false };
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

module.exports = { customers, publicCustomer, findByEmail, findByPhoneOnly, upsertByPhone, phoneDigits, signup, login, googleLogin, fromToken, updateProfile, newResetLink, resetPassword, upsertByEmail };
