const crypto = require('crypto');
const VERSION = 'communications-v1';
const emailAddress = value => String(value || '').trim().toLowerCase();
function phoneNumber(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 10) digits = `1${digits}`;
  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : '';
}
function equal(a, b) {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function secret() {
  const value = process.env.COMMUNICATION_TOKEN_SECRET;
  if (!value || value.length < 32) throw new Error('Communication token secret must be configured.');
  return value;
}
function signToken(email, purpose = 'preferences', expires = 60 * 60 * 1000) {
  const data = Buffer.from(JSON.stringify({ email: emailAddress(email), purpose, exp: Date.now() + expires })).toString('base64url');
  return `${data}.${crypto.createHmac('sha256', secret()).update(data).digest('base64url')}`;
}
function verifyToken(token, purpose = 'preferences') {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 2 || !equal(parts[1], crypto.createHmac('sha256', secret()).update(parts[0]).digest('base64url'))) return null;
    const data = JSON.parse(Buffer.from(parts[0], 'base64url'));
    return data.purpose === purpose && data.exp > Date.now() && data.email ? data : null;
  } catch { return null; }
}
function verifyTwilio(url, params, signature, token = process.env.TWILIO_AUTH_TOKEN) {
  if (!token || !url || Object.values(params).some(v => typeof v !== 'string')) return false;
  const data = url + Object.keys(params).sort().map(k => k + params[k]).join('');
  return equal(signature, crypto.createHmac('sha1', token).update(data).digest('base64'));
}
function verifySendGrid(raw, timestamp, signature, publicKey = process.env.SENDGRID_WEBHOOK_PUBLIC_KEY) {
  try {
    if (!publicKey || !/^\d+$/.test(timestamp || '') || Math.abs(Date.now() / 1000 - Number(timestamp)) > 600) return false;
    const key = crypto.createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' });
    return crypto.verify('sha256', Buffer.concat([Buffer.from(timestamp), raw]), key, Buffer.from(signature || '', 'base64'));
  } catch { return false; }
}
function choices(input = {}) {
  // Order texts and marketing texts are separate consents; both default off.
  return { orderEmail: input.orderEmail !== false, orderSms: input.orderSms === true, marketingEmail: input.marketingEmail === true, marketingSms: input.marketingSms === true, version: VERSION };
}
function eligible(profile, kind, smsBlocked = false) {
  // A refund or store credit notice is about their own money: someone who never set
  // preferences still gets it; anyone who turned order emails off doesn't.
  if (kind === 'notice-email' && !profile) return true;
  if (!profile) return false;
  if (['sms', 'sms-reminder', 'sms-rate', 'sms-auto'].includes(kind)) return !!profile.orderSms && !smsBlocked;
  if (['sms-welcome', 'sms-marketing'].includes(kind)) return !!profile.marketingSms && !smsBlocked;
  if (['marketing', 'auto-marketing'].includes(kind)) return profile.marketingEmail && !!profile.verifiedAt && !profile.emailBlocked && !profile.marketingBlocked;
  if (kind === 'access') return !profile.emailBlocked;
  return profile.orderEmail && !profile.emailBlocked;
}
module.exports = { VERSION, emailAddress, phoneNumber, signToken, verifyToken, verifyTwilio, verifySendGrid, choices, eligible };
