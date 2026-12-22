const mongoose = require('mongoose');
const store = require('./communicationStore');
const { Preference, Suppression, Message } = require('../models/Communication');
const { VERSION, emailAddress, phoneNumber, signToken, eligible } = require('./communicationSecurity');
const schedule = require('./smsSchedule');
const { siteUrl, unsubscribeUrl, withFooter } = require('./emailFooter');
const { renderOrderEmail, renderPaymentEmail, renderScheduleEmail } = require('./orderEmail');
const { resolveDeliveryWindow } = require('../routes/deliveryWindowsRoutes');

// Dietary choices a customer ticked, so the confirmation matches what the shop makes.
function dietaryNote(item) {
  const notes = [];
  if (item.customizations?.prepacked?.glutenFree || item.customizations?.takeHomeScoops?.glutenFreeCookiesAndCream) notes.push('gluten-free');
  if (item.customizations?.prepacked?.vegan) notes.push('vegan');
  return notes.length ? ` (${notes.join(', ')})` : '';
}

// Live delivery needs the explicit switch AND persistent storage: the in-memory
// store would forget STOP opt-outs on restart. Anything else is a dry run: due
// messages are rendered and logged with status 'dry-run', and nothing is sent.
function enabled() { return process.env.NOTIFICATIONS_ENABLED === 'true' && mongoose.connection.readyState === 1; }
function preferenceLink(email) { return `${siteUrl()}/communication-preferences#token=${signToken(email)}`; }

const SMS_KINDS = ['sms', 'sms-reminder', 'sms-welcome', 'sms-marketing', 'sms-rate', 'sms-auto'];
// Kinds that wait out quiet hours. Confirmations and the opt-in confirmation
// answer something the customer just did, so they go immediately.
const QUIET_HOURS_KINDS = ['sms-reminder', 'sms-marketing', 'sms-rate', 'sms-auto'];
const BRAND = 'Steel Barrel Creamery';
const HOUR = 60 * 60 * 1000;

async function record(profile, changes, source, db = store.current()) {
  return db.prefs.record(profile.email, changes, source);
}
async function queue(data, db = store.current()) { return db.messages.queue(data); }

function orderRef(order) { return String(order._id).slice(-6).toUpperCase(); }
function windowText(order) {
  if (order.fulfillmentMethod === 'delivery') return order.deliveryWindow;
  const pickup = schedule.parsePickupTime(order.pickupTime);
  return pickup ? schedule.formatLocal(pickup, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : order.pickupTime;
}
function orderSummary(order) {
  return `${BRAND}: Order #${orderRef(order)} is confirmed. Total $${Number(order.total).toFixed(2)}.`;
}
function orderText(order) {
  const details = order.fulfillmentMethod === 'delivery' ? `Delivery: ${windowText(order)}` : `Pickup: ${windowText(order)}`;
  return `${orderSummary(order)} ${details}.`;
}
function orderEmailDetails(order) {
  const delivery = order.fulfillmentMethod === 'delivery';
  return {
    heading: delivery ? 'Your Delivery Details' : 'Your Pickup Details',
    when: windowText(order) || 'Time to be arranged',
    address: delivery ? order.customer?.address : undefined
  };
}
function orderEmailDetailsText(order) {
  const { heading, when, address } = orderEmailDetails(order);
  return [heading, when, address].filter(Boolean).join('\n');
}
function marketingCap() { return Number(process.env.SMS_MARKETING_MAX_PER_MONTH) || 4; }
function helpText() {
  const contact = process.env.SMS_HELP_CONTACT || process.env.PUBLIC_SITE_URL || 'our website';
  return `${BRAND}: Order updates and, if you opted in, up to ${marketingCap()} offers/mo. Help: ${contact}. Msg & data rates may apply. Reply STOP to opt out.`;
}
function marketingBody(text) { return `${BRAND}: ${String(text).trim()} Reply STOP to opt out.`; }
function smsBody(message, order) {
  switch (message.kind) {
    case 'sms': return `${orderText(order)} Reply STOP to opt out. Msg & data rates may apply.`;
    case 'sms-reminder': return order.fulfillmentMethod === 'delivery'
      ? `${BRAND}: Reminder, order #${orderRef(order)} arrives ${windowText(order)}. Please have room in the freezer! Reply STOP to opt out.`
      : `${BRAND}: Reminder, order #${orderRef(order)} is ready for pickup ${windowText(order)}. Reply STOP to opt out.`;
    case 'sms-welcome': return `${BRAND}: You're subscribed to flavor drops & offers by text, up to ${marketingCap()} msgs/mo. Msg & data rates may apply. Reply HELP for help, STOP to cancel.`;
    case 'sms-marketing': return marketingBody(message.text);
    // "How was your order?" (words set under Campaigns, filled in when queued).
    case 'sms-rate': return `${String(message.text).trim()} Reply STOP to opt out.`;
    default: throw new Error(`Unknown SMS kind ${message.kind}.`);
  }
}

// The words from the message builder (Marketing → Message builder), when there are any;
// the built-in wording above otherwise (and if the builder can't be read).
const templates = () => require('./messageTemplates');
async function templatedSms(message, order) {
  try {
    if (message.kind === 'sms-auto') {
      const automation = await templates().findMessage(message.automationId);
      if (!automation?.enabled || !automation.sms?.on) return null;
      return (await templates().renderAutomation(automation, order, { vars: message.vars })).sms;
    }
    const id = message.kind === 'sms' ? 'order-confirmed'
      : message.kind === 'sms-reminder' ? (order.fulfillmentMethod === 'delivery' ? 'reminder-delivery' : 'reminder-pickup')
      : message.kind === 'sms-welcome' ? 'sms-welcome' : '';
    if (!id) return smsBody(message, order);
    const template = await templates().getBuiltIn(id);
    if (!template.changed) return smsBody(message, order);
    const vars = id === 'sms-welcome' ? { max: marketingCap() } : await templates().orderVars(order);
    const body = templates().fill(template.sms.text, vars);
    return message.kind === 'sms' ? `${templates().smsWithOptOut(body)}${/data rates/i.test(body) ? '' : ' Msg & data rates may apply.'}`
      : templates().smsWithOptOut(body, { welcome: id === 'sms-welcome' });
  } catch (error) {
    if (message.kind === 'sms-auto') throw error;
    return smsBody(message, order);
  }
}

// Which built-in message a queued one is, for those staff can turn off.
function builtInFor(message, order) {
  if (['email', 'sms'].includes(message.kind)) return 'order-confirmed';
  if (message.kind === 'sms-reminder') return order?.fulfillmentMethod === 'delivery' ? 'reminder-delivery' : 'reminder-pickup';
  return '';
}

const queueing = new Set();
async function queueOrder(order, db = store.current()) {
  const id = String(order._id);
  if (queueing.has(id)) return;
  queueing.add(id);
  try { await queueOrderMessages(order, db); } finally { queueing.delete(id); }
}
async function queueOrderMessages(order, db) {
  const email = emailAddress(order.customer.email);
  const phone = phoneNumber(order.customer.phone);
  const consent = order.communicationConsent || {};
  const source = `checkout:${order._id}`;
  let profile = await db.prefs.get(email);
  const hadMarketingSms = !!profile?.marketingSms;
  if (!profile) {
    try {
      profile = await db.prefs.create({ email, phone,
        orderEmail: consent.orderEmail !== false, orderSms: consent.orderSms === true,
        marketingSms: consent.marketingSms === true && !!phone,
        marketingPending: consent.marketingEmail === true,
        history: [{ at: order.createdAt, source, version: VERSION, changes: consent }]
      });
    } catch (error) { if (error.code !== 11000) throw error; profile = await db.prefs.get(email); }
  } else if (!profile.history.some(h => h.source === source)) {
    // Checkout never silently reverses an existing opt-out of email. Ticking a text
    // box at checkout is a fresh, express SMS consent for that number; a phone-wide
    // STOP still wins because sends check the suppression list.
    const changes = {};
    if (consent.orderEmail === false) changes.orderEmail = false;
    if (consent.orderSms === false) changes.orderSms = false;
    if (consent.orderSms === true) changes.orderSms = true;
    if (consent.marketingSms === true && phone) Object.assign(changes, { marketingSms: true, phone });
    if (consent.marketingEmail === true && !profile.marketingEmail) changes.marketingPending = true;
    profile = await record(profile, changes, source, db);
  }
  const notificationKey = order.paymentIntentId || orderIdOf(order);
  const created = new Date(order.createdAt || Date.now());
  await queue({ key: `order:${notificationKey}:email`, orderId: orderIdOf(order), email, kind: 'email', category: 'transactional' }, db);
  if (consent.marketingEmail === true && !profile.marketingEmail) {
    await queue({ key: `order:${notificationKey}:verify`, orderId: orderIdOf(order), email, kind: 'access', category: 'transactional' }, db);
  }
  if (consent.orderSms === true && phone) {
    await queue({ key: `order:${notificationKey}:sms`, orderId: orderIdOf(order), email, phone, kind: 'sms', category: 'transactional', expiresAt: new Date(created.getTime() + 2 * HOUR) }, db);
    const plan = schedule.reminderPlan(order, resolveDeliveryWindow);
    const reminder = { key: `order:${notificationKey}:sms-reminder`, orderId: orderIdOf(order), email, phone, kind: 'sms-reminder', category: 'transactional' };
    if (plan.skip) await queue({ ...reminder, status: 'suppressed', reason: plan.skip }, db);
    else await queue({ ...reminder, sendAfter: plan.sendAfter, expiresAt: plan.expiresAt }, db);
  }
  if (consent.marketingSms === true && phone && !hadMarketingSms) {
    await queue({ key: `order:${notificationKey}:sms-welcome`, orderId: orderIdOf(order), email, phone, kind: 'sms-welcome', category: 'marketing', expiresAt: new Date(created.getTime() + 2 * HOUR) }, db);
  }
  await db.orders.markQueued(order._id);
}
function orderIdOf(order) { return String(order._id); }

function emailSender(purpose = 'orders') {
  const { SENDGRID_FROM_EMAIL, SENDGRID_FROM_EMAIL_ORDERS, SENDGRID_FROM_EMAIL_MARKETING, SENDGRID_FROM_EMAIL_SUPPORT } = process.env;
  const roles = { orders: SENDGRID_FROM_EMAIL_ORDERS, marketing: SENDGRID_FROM_EMAIL_MARKETING, support: SENDGRID_FROM_EMAIL_SUPPORT };
  if (!Object.hasOwn(roles, purpose)) throw new Error('Unknown email purpose.');
  return roles[purpose]?.trim() || SENDGRID_FROM_EMAIL?.trim() || '';
}
function emailConfigured(purpose) {
  return Boolean(process.env.SENDGRID_API_KEY?.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailSender(purpose)));
}

function orderConfirmation(order, links) {
  const items = order.items.map(item => ({
    name: item.name, flavor: item.flavor, size: item.size, quantity: item.quantity,
    price: item.price, dietaryNote: dietaryNote(item)
  }));
  const { reference, _id, createdAt, customer, fulfillmentMethod, subtotal, deliveryFee,
    discounts, discountTotal, total, paymentStatus, amountPaid, refundedAmount } = order;
  return renderOrderEmail({ reference, _id, createdAt, customer, fulfillmentMethod, items,
    subtotal, deliveryFee, discounts, discountTotal, total, paymentStatus, amountPaid, refundedAmount }, orderEmailDetails(order), links);
}

// "Manage your order": signs them in to their account (made for them when they
// ordered) for 14 days, where they can see and change the order.
async function manageLink(order) {
  try {
    const customers = require('./customers');
    const record = await customers.findByEmail(order?.customer?.email);
    if (!record || record.active === false) return undefined;
    return `${siteUrl()}/account/signin?token=${encodeURIComponent(customers.emailLinkToken(record, { hours: 24 * 14 }))}`;
  } catch {
    return undefined;
  }
}

// Branded HTML for the payment-link and scheduling-link emails staff send from an order.
// `message` is the note staff wrote; its link becomes the button.
function linkEmail(kind, order, link, message, links = {}) {
  const render = kind === 'payment-link' ? renderPaymentEmail : renderScheduleEmail;
  return render(order, orderEmailDetails(order), { ...links, link, message });
}

// `rich(links)` may return { html, attachments } to send alongside the plain text.
async function sendEmail(email, subject, text, purpose = 'orders', order = null, rich = null, confirmationWords = null) {
  // Preserve the original boolean marketing argument for existing callers.
  if (typeof purpose === 'boolean') purpose = purpose ? 'marketing' : 'orders';
  if (!emailConfigured(purpose)) throw new Error('Email sender is not configured.');
  const unsubscribe = unsubscribeUrl(email, purpose);
  const payload = {
    personalizations: [{ to: [{ email }] }], from: { email: emailSender(purpose), name: BRAND }, subject,
    content: [{ type: 'text/plain', value: withFooter(text, purpose, unsubscribe) }]
  };
  if (purpose === 'orders' && order) {
    const { html, attachments } = confirmationWords?.html ? { html: confirmationWords.html, attachments: [] }
      : orderConfirmation(order, { unsubscribe, preferences: preferenceLink(email), manage: await manageLink(order), ...(confirmationWords || {}) });
    payload.content.push({ type: 'text/html', value: html });
    payload.attachments = attachments;
  } else if (rich) {
    let preferences;
    try { preferences = preferenceLink(email); } catch { preferences = undefined; }
    const { html, attachments } = await rich({ unsubscribe, preferences });
    payload.content.push({ type: 'text/html', value: html });
    payload.attachments = attachments;
  }
  if (purpose === 'marketing') {
    const group = Number(process.env.SENDGRID_MARKETING_GROUP_ID);
    if (!Number.isInteger(group) || group <= 0 || !process.env.BUSINESS_POSTAL_ADDRESS) throw new Error('Marketing group and postal address are required.');
    payload.asm = { group_id: group };
  }
  const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.SENDGRID_API_KEY.trim()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload), redirect: 'error', signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error(`SendGrid rejected request (${response.status}).`);
  return response.headers.get('x-message-id') || '';
}
// Sends through the Messaging Service (production). TWILIO_FROM_NUMBER is only a
// fallback for Twilio test credentials, which reject MessagingServiceSid; use the
// magic number +15005550006 there.
// Marketing texts use TWILIO_MARKETING_MESSAGING_SERVICE_SID when set, so marketing
// can move to its own 10DLC campaign and number without code changes.
async function sendSms(phone, text, category = 'transactional') {
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_FROM_NUMBER: from } = process.env;
  const service = (category === 'marketing' && process.env.TWILIO_MARKETING_MESSAGING_SERVICE_SID) || process.env.TWILIO_MESSAGING_SERVICE_SID;
  const keySid = process.env.TWILIO_API_KEY_SID;
  const keySecret = process.env.TWILIO_API_KEY_SECRET;
  const username = keySid || sid;
  const password = keySid ? keySecret : token;
  if (!/^AC[0-9a-fA-F]{32}$/.test(sid || '') || !password || !(service || from) || !phone) throw new Error('SMS sender or recipient is not configured.');
  const params = new URLSearchParams({ To: phone, Body: text });
  if (service) params.set('MessagingServiceSid', service); else params.set('From', from);
  // Delivery reports come back to /api/communications/twilio/status (see smsDelivery.js).
  if (/^https:\/\//.test(require('./smsDelivery').statusUrl())) params.set('StatusCallback', require('./smsDelivery').statusUrl());
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params, signal: AbortSignal.timeout(15000)
  });
  const body = await response.json();
  if (!response.ok) throw new Error(`Twilio rejected request (${response.status}, code ${body.code || 'unknown'}).`);
  return body.sid;
}

function emailContent(message, order, live) {
  let link;
  try { link = preferenceLink(message.email); }
  catch (error) { if (live) throw error; link = '[preferences link: set PUBLIC_SITE_URL and COMMUNICATION_TOKEN_SECRET]'; }
  if (message.kind === 'access') return {
    subject: `Manage your ${BRAND} communication preferences`,
    text: `Open this secure link to view or change your preferences and confirm a marketing email subscription. Nothing is subscribed until you save. This link expires in one hour.\n\n${link}\n\nIf you did not request this, ignore this email.`
  };
  if (message.kind === 'marketing') return { subject: message.subject, text: `${message.text}\n\nManage preferences: ${link}` };
  if (message.kind === 'rate-email') return { subject: message.subject, text: `${message.text}\n\nManage your communication preferences: ${link}` };
  return {
    subject: `Your ${BRAND} order is confirmed`,
    text: order ? [
      orderSummary(order),
      order.items.map(i => `${i.quantity} × ${i.name}${i.flavor ? ` — ${i.flavor}` : ''}${dietaryNote(i)}`).join('\n'),
      orderEmailDetailsText(order),
      `Manage your communication preferences: ${link}`
    ].filter(Boolean).join('\n\n') : ''
  };
}

// Checks consent and suppressions immediately before sending, then sends (live)
// or records the exact text that would have been sent (dry run).
async function processMessage(message, db = store.current(), live = enabled(), now = new Date()) {
  const done = set => db.messages.update(message._id, set);
  const suppress = reason => done({ status: 'suppressed', reason });
  const isSms = SMS_KINDS.includes(message.kind);
  if (isSms && QUIET_HOURS_KINDS.includes(message.kind) && schedule.inQuietHours(now)) {
    return done({ status: 'queued', sendAfter: schedule.nextAllowedTime(now), reason: 'quiet-hours' });
  }
  if (message.expiresAt && new Date(message.expiresAt) < now) return suppress('expired');
  const profile = await db.prefs.get(message.email);
  const blocked = isSms && !!(await db.suppressions.get(phoneNumber(message.phone) || message.phone))?.blocked;
  if (!eligible(profile, message.kind, blocked)) return suppress(blocked ? 'phone-opted-out' : 'no-consent');
  const order = message.orderId ? await db.orders.get(message.orderId) : null;
  const askingToRate = ['rate-email', 'sms-rate'].includes(message.kind);
  if (askingToRate) {
    // Asked after pickup or delivery, whether it was paid online or at the counter.
    if (!order || order.status !== 'Completed') return suppress('order-unavailable');
    if (await require('./ratingRequests').fullyRated(order)) return suppress('already-rated');
  } else if (message.event && message.event !== 'order.status') {
    // Refunds, store credit and rewards: worded from how things are now, and not
    // sent if there's nothing left to say (the reward was claimed).
    if (message.event === 'refund.given' && !order) return suppress('order-unavailable');
    const { vars, skip } = await templates().eventVars(message, order);
    if (skip) return suppress(skip);
    message.vars = vars;
  } else if (message.automationId) {
    // Automatic messages from the builder: only while the order is still at the
    // status that sent it (a "ready" text is wrong once it's been picked up).
    if (!order) return suppress('order-unavailable');
    if (message.wantStatus && order.status !== message.wantStatus) return suppress('status-changed');
  } else if (message.orderId && (!order || order.paymentStatus !== 'succeeded')) return suppress('order-unavailable');
  if (order && message.event !== 'refund.given' && /cancel|refund/i.test(order.status || '') && !(message.automationId && message.wantStatus === order.status)) return suppress('order-cancelled');
  if (order?.paymentTestMode && process.env.NOTIFICATIONS_ALLOW_TEST !== 'true') return suppress('test-payment');
  if (['sms', 'sms-reminder', 'sms-rate'].includes(message.kind) && order.communicationConsent?.orderSms !== true) return suppress('no-consent');

  const builtIn = builtInFor(message, order);
  if (builtIn && !(await templates().builtInOn(builtIn))) return suppress('message-removed');

  if (isSms) {
    const body = await templatedSms(message, order);
    if (!body) return suppress('message-removed');
    if (!live) return done({ status: 'dry-run', body, sentAt: now });
    const providerId = await sendSms(message.phone, body, message.category);
    return done({ status: 'accepted', body, providerId, acceptedAt: new Date(), sentAt: new Date() });
  }
  if (['auto-email', 'notice-email', 'auto-marketing'].includes(message.kind)) {
    const automation = await templates().findMessage(message.automationId);
    if (!automation?.enabled || !automation.email?.on) return suppress('message-removed');
    const { vars } = message;
    const audience = message.kind === 'auto-marketing' ? 'marketing' : 'orders';
    const words = await templates().renderAutomation(automation, order, { vars });
    if (!live) return done({ status: 'dry-run', subject: words.subject, body: withFooter(words.text, audience, unsubscribeUrl(message.email, audience)), sentAt: now });
    const providerId = await sendEmail(message.email, words.subject, words.text, audience, null,
      (links) => templates().renderAutomation(automation, order, { vars, links }).then((out) => ({ html: out.html, attachments: out.attachments })));
    return done({ status: 'accepted', subject: words.subject, providerId, acceptedAt: new Date() });
  }
  let { subject, text } = emailContent(message, order, live);
  const purpose = message.kind === 'marketing' ? 'marketing' : message.kind === 'access' ? 'support' : 'orders';
  // The order confirmation's subject and opening words can be changed in the builder.
  let confirmationWords = null;
  if (message.kind === 'email' && order) {
    try {
      const template = await templates().getBuiltIn('order-confirmed');
      if (template.changed) {
        const vars = await templates().orderVars(order);
        subject = templates().fill(template.email.subject, vars);
        confirmationWords = { headline: templates().fill(template.email.headline, vars), introText: templates().fill(template.email.text, vars),
          html: template.email.mode === 'html' ? templates().fill(template.email.html, vars, { html: true }) : '' };
      }
    } catch { confirmationWords = null; }
  }
  if (!live) return done({ status: 'dry-run', subject, body: withFooter(text, purpose, unsubscribeUrl(message.email, purpose)), sentAt: now });
  const providerId = await sendEmail(message.email, subject, text, purpose, order, null, confirmationWords);
  return done({ status: 'accepted', providerId, acceptedAt: new Date() });
}

// ---- Inbound SMS keywords (STOP / START / HELP) ----
const STOP_WORDS = ['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'OPTOUT', 'REVOKE'];
const START_WORDS = ['START', 'UNSTOP'];
const HELP_WORDS = ['HELP', 'INFO'];
// `body` must already be signature-verified. Returns the reply text, if any.
async function handleInboundSms(body, db = store.current()) {
  const phone = phoneNumber(body.From);
  const word = String(body.Body || '').trim().toUpperCase();
  // OptOutType is present when Twilio (Advanced Opt-Out) matched and answered the keyword.
  const twilioHandled = ['STOP', 'START', 'HELP'].includes(body.OptOutType);
  const event = twilioHandled ? body.OptOutType
    : STOP_WORDS.includes(word) ? 'STOP' : START_WORDS.includes(word) ? 'START' : HELP_WORDS.includes(word) ? 'HELP' : null;
  if (!phone || !event || !body.MessageSid) return { event, reply: null };
  if (event !== 'HELP') {
    const source = `twilio:${body.MessageSid}`;
    const existing = await db.suppressions.get(phone);
    if (!existing?.history?.some(h => h.source === source)) {
      await db.suppressions.set(phone, event === 'STOP', source);
      // STOP is phone-wide: carriers require it to end every program on that number.
      // START lifts the block but does not re-enable texts the customer turned off.
      if (event === 'STOP') await db.prefs.updateByPhone(phone, { orderSms: false, marketingSms: false }, source);
    }
  }
  // Twilio already answers STOP/START itself, and HELP when Advanced Opt-Out is on.
  return { event, reply: event === 'HELP' && !twilioHandled ? helpText() : null };
}

// ---- Marketing SMS campaigns ----
async function smsAudience(db = store.current()) {
  const [profiles, blocked] = await Promise.all([db.prefs.smsMarketingAudience(), db.suppressions.blockedPhones()]);
  const blockedSet = new Set(blocked);
  const byPhone = new Map();
  for (const profile of profiles) {
    const phone = phoneNumber(profile.phone);
    if (phone && !blockedSet.has(phone) && !byPhone.has(phone)) byPhone.set(phone, profile);
  }
  return byPhone;
}
async function queueSmsCampaign({ campaignId, text }, db = store.current(), now = new Date()) {
  const audience = await smsAudience(db);
  const sendAfter = schedule.nextAllowedTime(now);
  const expiresAt = new Date(sendAfter.getTime() + 24 * HOUR);
  const body = marketingBody(text);
  for (const [phone, profile] of audience) {
    await db.messages.queue({ key: `sms-campaign:${campaignId}:${phone}`, email: profile.email, phone, kind: 'sms-marketing', category: 'marketing', campaignId: String(campaignId), text, body, sendAfter, expiresAt });
  }
  return { queued: audience.size, sendAfter, body };
}

// Reminders for unclaimed rewards: looked for once an hour, only while sending is on.
let remindedAt = 0;
async function remind() {
  if (!enabled() || Date.now() - remindedAt < HOUR) return;
  remindedAt = Date.now();
  await templates().remindUnclaimed();
}

let running = false;
async function tick() {
  if (running) return;
  running = true;
  const db = store.current();
  try {
    for (const order of await db.orders.unqueued()) await queueOrder(order, db);
    await remind();
    const live = enabled();
    for (let i = 0; i < 20; i++) {
      // A crash leaves 'sending' for manual reconciliation; never blindly retry an
      // ambiguous provider response.
      const message = await db.messages.claimDue(new Date());
      if (!message) break;
      try { await processMessage(message, db, live); }
      catch (error) { await db.messages.update(message._id, { status: 'failed', error: error.message }); }
    }
  } catch { console.error('Communication queue needs attention; check database connectivity and configuration.'); }
  finally { running = false; }
}
// Queue an order's messages right away instead of waiting for the next scan.
function notifyOrder(order) {
  queueOrder(order).then(tick).catch(() => console.error('Order notifications could not be queued; the worker will retry.'));
}
async function startWorker() {
  if (mongoose.connection.readyState === 1) {
    try { await Promise.all([Preference.init(), Suppression.init(), Message.init()]); }
    catch { console.error('Communication indexes could not be initialized; notifications are stopped.'); return; }
  } else {
    console.warn('Notifications: no database, so messages are queued in memory as a dry run only.');
  }
  const timer = setInterval(tick, 10000); timer.unref(); void tick();
}
module.exports = {
  enabled, siteUrl, manageLink, windowText, templatedSms, record, queue, queueOrder, notifyOrder, orderText, orderEmailDetails, orderEmailDetailsText,
  smsBody, helpText, emailSender, emailConfigured, orderConfirmation, linkEmail, sendEmail, sendSms,
  processMessage, handleInboundSms, smsAudience, queueSmsCampaign, tick, startWorker, SMS_KINDS
};
