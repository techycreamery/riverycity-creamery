const express = require('express');
const crypto = require('crypto');
const mongoose = require('mongoose');
const { Preference, Suppression, Message } = require('../models/Communication');
const { emailAddress, verifyToken, verifyTwilio, verifySendGrid, VERSION } = require('../lib/communicationSecurity');
const { enabled, emailConfigured, record, queue, handleInboundSms } = require('../lib/communications');
const commStore = require('../lib/communicationStore');
const smsDelivery = require('../lib/smsDelivery');
const mailingList = require('../lib/store').collection('mailing_list');
const router = express.Router();
const requests = new Map();
function rateLimit(req, res, next) {
  const now = Date.now();
  for (const [key, value] of requests) if (value.until < now) requests.delete(key);
  const key = req.ip;
  const entry = requests.get(key) || { count: 0, until: now + 10 * 60 * 1000 };
  if (++entry.count > 5 || requests.size > 10000) return res.status(429).json({ error: 'Please wait before requesting another link.' });
  requests.set(key, entry); next();
}
function ready(req, res, next) {
  if (mongoose.connection.readyState !== 1) return res.status(503).json({ error: 'Communication preferences need a connected database. Please try again later.' });
  next();
}
function authenticate(req, res, next) {
  const token = verifyToken((req.headers.authorization || '').replace(/^Bearer /, ''));
  if (!token) return res.status(401).json({ error: 'This link has expired or is invalid. Request a new secure link.' });
  req.contactEmail = token.email; next();
}
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(() => res.status(500).json({ error: 'Unable to update communications. Please try again.' }));
function publicPreference(profile) {
  return { email: profile.email, orderEmail: profile.orderEmail, orderSms: profile.orderSms, marketingSms: !!profile.marketingSms,
    marketingEmail: profile.marketingEmail, marketingPending: profile.marketingPending,
    emailBlocked: profile.emailBlocked, marketingBlocked: profile.marketingBlocked,
    updatedAt: profile.updatedAt, history: profile.history.slice(-20).reverse() };
}
// Keep manually composed BCC campaigns in sync with email opt-outs. A person
// who opted in to texts stays on the text list.
async function removeMarketingEmail(email) {
  for (const entry of await mailingList.list({ email })) {
    if (!entry.emailOptIn) continue;
    const patch = { emailOptIn: false, unsubscribedAt: new Date().toISOString() };
    if (!entry.smsOptIn) patch.status = 'Unsubscribed';
    await mailingList.update(entry._id, patch);
  }
}

router.post('/unsubscribe', wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const token = verifyToken((req.headers.authorization || '').replace(/^Bearer /, ''), 'unsubscribe');
  if (!token) return res.status(401).json({ error: 'This unsubscribe link has expired or is invalid. Please request a new preferences link.' });
  const scope = req.body?.scope;
  if (!['orders', 'marketing', 'both'].includes(scope)) return res.status(400).json({ error: 'Choose which emails to stop.' });
  if (process.env.MONGODB_URI && mongoose.connection.readyState !== 1) {
    return res.status(503).json({ error: 'Preferences are temporarily unavailable. Please try again.' });
  }
  const db = commStore.current();
  const changes = {};
  if (scope !== 'marketing') changes.orderEmail = false;
  if (scope !== 'orders') Object.assign(changes, { marketingEmail: false, marketingPending: false });
  const email = token.email;
  const source = 'unsubscribe:' + scope;
  let profile = await db.prefs.get(email);
  if (!profile) {
    try {
      profile = await db.prefs.create({ email, ...changes, history: [{ at: new Date(), source, version: VERSION, changes }] });
    } catch (error) {
      if (error.code !== 11000) throw error;
      profile = await db.prefs.get(email);
    }
  }
  if (Object.keys(changes).some(key => profile[key] !== false) ||
      !profile.history.some(entry => entry.source === source)) {
    await record(profile, changes, source, db);
  }
  if (scope !== 'orders') await removeMarketingEmail(email);
  res.json({ unsubscribed: scope });
}));

router.post('/request-access', rateLimit, ready, wrap(async (req, res) => {
  if (!enabled() || !emailConfigured('support') || !(process.env.COMMUNICATION_TOKEN_SECRET?.length >= 32)) return res.status(503).json({ error: 'Secure email links are not configured yet.' });
  const email = emailAddress(req.body?.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return res.status(400).json({ error: 'Enter a valid email address.' });
  await Preference.updateOne({ email }, { $setOnInsert: { email } }, { upsert: true });
  const bucket = Math.floor(Date.now() / 600000);
  await queue({ key: `access:${crypto.createHash('sha256').update(email).digest('hex')}:${bucket}`, email, kind: 'access' });
  res.json({ message: 'If email delivery is available for this address, a secure link will arrive shortly.' });
}));
router.get('/preferences', ready, authenticate, wrap(async (req, res) => {
  const profile = await Preference.findOne({ email: req.contactEmail });
  if (!profile) return res.status(404).json({ error: 'No preference record found.' });
  const smsBlocked = !!await Suppression.findOne({ phone: profile.phone, blocked: true });
  res.set('Cache-Control', 'no-store').json({ ...publicPreference(profile), smsBlocked });
}));
router.patch('/preferences', ready, authenticate, wrap(async (req, res) => {
  const profile = await Preference.findOne({ email: req.contactEmail });
  if (!profile) return res.status(404).json({ error: 'No preference record found.' });
  const changes = {};
  for (const key of ['orderEmail', 'orderSms', 'marketingEmail']) {
    if (typeof req.body?.[key] !== 'boolean') return res.status(400).json({ error: 'Provide all three communication preferences.' });
    changes[key] = req.body[key];
  }
  // Marketing texts are optional here so older clients keep working; they can be turned off or on.
  if (typeof req.body?.marketingSms === 'boolean') changes.marketingSms = req.body.marketingSms;
  const smsBlocked = !!await Suppression.findOne({ phone: profile.phone, blocked: true });
  if ((changes.orderSms || changes.marketingSms) && smsBlocked) return res.status(409).json({ error: 'Reply START to our text number before enabling order texts.' });
  if ((changes.orderEmail && profile.emailBlocked) || (changes.marketingEmail && (profile.emailBlocked || profile.marketingBlocked))) {
    return res.status(409).json({ error: 'Email is suppressed by the provider. Use the preferences link in a previous email or contact us to resolve it first.' });
  }
  changes.verifiedAt = new Date(); changes.marketingPending = false;
  const updated = await record(profile, changes, 'verified-account');
  if (!changes.marketingEmail && (profile.marketingEmail || profile.marketingPending)) await removeMarketingEmail(profile.email);
  res.set('Cache-Control', 'no-store').json({ ...publicPreference(updated), smsBlocked });
}));
// Inbound SMS webhook (Messaging Service → Incoming Messages). Every request must
// carry a valid X-Twilio-Signature for the exact public URL; anything else is 403.
// Works without MongoDB (dry run), recording keywords in the in-memory store.
function xml(text) { return text.replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c])); }
router.post('/twilio', express.urlencoded({ extended: false, limit: '64kb' }), wrap(async (req, res) => {
  if (!verifyTwilio(process.env.TWILIO_INBOUND_WEBHOOK_URL, req.body, req.get('X-Twilio-Signature'))) return res.sendStatus(403);
  if (process.env.TWILIO_ACCOUNT_SID && req.body.AccountSid && req.body.AccountSid !== process.env.TWILIO_ACCOUNT_SID) return res.sendStatus(403);
  const { reply } = await handleInboundSms(req.body);
  res.type('text/xml').send(reply ? `<Response><Message>${xml(reply)}</Message></Response>` : '<Response/>');
}));
// Delivery reports for texts (Messaging Service → Delivery Status Callback). Signed by
// Twilio for the exact public URL, like the inbound webhook above.
router.post('/twilio/status', express.urlencoded({ extended: false, limit: '64kb' }), wrap(async (req, res) => {
  if (!verifyTwilio(smsDelivery.statusUrl(), req.body, req.get('X-Twilio-Signature'))) return res.sendStatus(403);
  if (process.env.TWILIO_ACCOUNT_SID && req.body.AccountSid && req.body.AccountSid !== process.env.TWILIO_ACCOUNT_SID) return res.sendStatus(403);
  await smsDelivery.applyReport(req.body);
  res.sendStatus(204);
}));
router.post('/sendgrid', ready, wrap(async (req, res) => {
  if (!verifySendGrid(req.rawBody || Buffer.alloc(0), req.get('X-Twilio-Email-Event-Webhook-Timestamp'), req.get('X-Twilio-Email-Event-Webhook-Signature'))) return res.sendStatus(403);
  if (!Array.isArray(req.body) || req.body.length > 1000) return res.sendStatus(400);
  for (const event of req.body) {
    const email = emailAddress(event.email);
    const changes = {};
    if (['unsubscribe', 'spamreport'].includes(event.event)) Object.assign(changes, { emailBlocked: true, marketingEmail: false, orderEmail: false });
    if (event.event === 'group_unsubscribe' && Number(event.asm_group_id) === Number(process.env.SENDGRID_MARKETING_GROUP_ID)) Object.assign(changes, { marketingBlocked: true, marketingEmail: false });
    // Provider resubscription alone never grants marketing consent in our records.
    if (Object.keys(changes).length && email && event.sg_event_id) {
      const source = `sendgrid:${event.sg_event_id}`;
      await Preference.updateOne({ email }, { $setOnInsert: { email } }, { upsert: true });
      await Preference.updateOne({ email, 'history.source': { $ne: source } }, { $set: changes, $push: { history: { at: new Date(), source, version: VERSION, changes } } });
      if (changes.marketingEmail === false) await removeMarketingEmail(email);
    }
    if (event.sg_message_id && ['delivered', 'bounce', 'dropped', 'deferred'].includes(event.event)) {
      await Message.updateMany({ providerId: String(event.sg_message_id).split('.')[0] }, { $set: { deliveryStatus: event.event } });
    }
  }
  res.sendStatus(204);
}));
module.exports = router;
