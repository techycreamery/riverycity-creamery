const crypto = require('crypto');

// Password hashing (scrypt) and signed tokens shared by staff and customer logins.

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function checkPassword(password, stored) {
  if (!stored || !String(stored).includes(':')) return false;
  const [salt, hash] = String(stored).split(':');
  const expected = Buffer.from(hash, 'hex');
  const actual = crypto.scryptSync(String(password || ''), salt, 64);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function passwordProblem(password) {
  const text = String(password || '');
  if (text.length < 10) return 'Use at least 10 characters for the password.';
  if (text.length > 200) return 'That password is too long.';
  return '';
}

// One-time links (invites, password resets, payment and scheduling links) carry a
// random token; only its SHA-256 is stored where it grants a login.
function newToken() {
  return crypto.randomBytes(24).toString('base64url');
}

function sha256(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}

function sign(payload, secret) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

function verify(token, secret) {
  const [encoded, signature] = String(token || '').split('.');
  if (!encoded || !signature) return null;
  const expected = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  // timingSafeEqual throws on different lengths, so check length first.
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (payload.expiresAt && Date.now() > payload.expiresAt) return null;
    return payload;
  } catch {
    return null;
  }
}

function bearer(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : '';
}

// Links in messages point at the site the admin is using (so local testing gets
// local links), falling back to PUBLIC_SITE_URL.
function siteBase(req) {
  const origin = req && req.get && req.get('origin');
  if (origin && /^https?:\/\/[^/]+$/.test(origin)) return origin;
  return String(process.env.PUBLIC_SITE_URL || 'https://steelbarrelcreamery.com').replace(/\/+$/, '');
}

const normalizeEmail = (email) => String(email || '').trim().toLowerCase();
const looksLikeEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || ''));

module.exports = { hashPassword, checkPassword, passwordProblem, newToken, sha256, sign, verify, bearer, siteBase, normalizeEmail, looksLikeEmail };
