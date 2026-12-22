// The message builder (Marketing → Message builder).
//
// 1. Built-in messages: everything the site already sends customers (order
//    confirmation, pickup reminder, sign-in links…). Each has today's wording as
//    its default; staff can change the words, or paste their own HTML email.
// 2. Automatic messages: new emails/texts staff add for one of the EVENTS below
//    (an order moves to a status, a refund, store credit, rewards…).
//
// Every message has a trigger. Some built-ins (refund, store credit, points,
// rewards) are sent by the same EVENTS staff can choose for their own, and are
// known to the queue as "built:<id>". They go through the message queue, so
// consent, STOP, quiet hours and the NOTIFICATIONS_ENABLED switch apply; they're
// worded when they send, and checked again then (a claimed reward isn't chased).
//
// Points and rewards messages are marketing: only to customers who said yes to
// marketing emails and confirmed it, with the marketing sender and unsubscribe.
//
// Words use fill-ins like {first} and {order}. Texts always end with the opt-out
// line the carriers require, whatever the wording.

const store = require('./store');
const { renderMessageEmail, escape } = require('./orderEmail');

const overrides = store.collection('message_templates');
const automations = store.collection('message_automations');

const BRAND = 'Steel Barrel Creamery';
const fail = (message, status = 400) => Object.assign(new Error(message), { status, statusCode: status });
const text = (value, max) => String(value ?? '').slice(0, max);

const ORDER_VARS = ['first', 'last', 'name', 'order', 'total', 'due', 'status', 'method', 'Method', 'when', 'address', 'items', 'link', 'payLink', 'rateLink', 'site'];

// ---- What can send a message ----
const REWARD_VARS = ['first', 'last', 'name', 'points', 'rewards', 'reward', 'rewardHow', 'next', 'plan', 'link', 'site'];
const ORDER_LINKS = { '': 'No button', link: 'Their order (account)', rateLink: 'Rate the order', payLink: 'Pay what’s due', site: 'The website' };
const EVENTS = {
  'order.status': { label: 'An order moves to a status', audience: 'The customer on the order', vars: ORDER_VARS, links: ORDER_LINKS, order: true, sms: true },
  'refund.given': { label: 'A refund is given', audience: 'The customer on the order', vars: [...ORDER_VARS, 'refund', 'refundMethod', 'refundWhen', 'refundReason'], links: ORDER_LINKS, order: true, sms: true },
  'credit.added': { label: 'Store credit is added by staff', audience: 'The customer given the credit', vars: ['first', 'last', 'name', 'credit', 'creditBalance', 'creditReason', 'link', 'site'], links: { '': 'No button', link: 'Their account', site: 'The website' }, sms: true },
  'points.available': { label: 'A customer earns points', marketing: true, vars: REWARD_VARS, links: { '': 'No button', link: 'Their rewards (account)', site: 'The website' } },
  'reward.available': { label: 'A customer reaches a reward', marketing: true, vars: REWARD_VARS, links: { '': 'No button', link: 'Their rewards (account)', site: 'The website' } },
  'rewards.reminder': { label: 'Points or rewards sit unclaimed', marketing: true, vars: REWARD_VARS, links: { '': 'No button', link: 'Their rewards (account)', site: 'The website' } }
};
const MARKETING_AUDIENCE = 'Customers who said yes to marketing emails';
const audienceOf = (event) => (EVENTS[event].marketing ? MARKETING_AUDIENCE : EVENTS[event].audience);

const whole = (value, fallback, min, max) => {
  const number = Math.round(Number(value));
  return value === '' || value == null || !Number.isFinite(number) ? fallback : Math.min(max, Math.max(min, number));
};
// When it goes out after its trigger. Reminders have their own rhythm.
function cleanTiming(event, input = {}, fallback = {}) {
  if (event === 'rewards.reminder') {
    return {
      delayMinutes: 0,
      afterDays: whole(input.afterDays, fallback.afterDays ?? 14, 1, 180),
      everyDays: whole(input.everyDays, fallback.everyDays ?? 14, 1, 180),
      maxTimes: whole(input.maxTimes, fallback.maxTimes ?? 3, 1, 12),
      include: ['any', 'claimable'].includes(input.include) ? input.include : fallback.include || 'any'
    };
  }
  const out = { delayMinutes: whole(input.delayMinutes, fallback.delayMinutes ?? 0, 0, 14 * 24 * 60) };
  if (event === 'points.available') out.gapDays = whole(input.gapDays, fallback.gapDays ?? 7, 1, 90);
  return out;
}

const minutesOf = (name, fallback) => {
  const value = Number(process.env[name]);
  return process.env[name] && Number.isFinite(value) && value >= 0 && value <= 1440 ? value : fallback;
};
const spell = (minutes) => (minutes && minutes % 60 === 0 ? `${minutes / 60} hour${minutes === 60 ? '' : 's'}` : `${minutes} minutes`);

// ---- Built-in messages (defaults are the wording used before the builder) ----
const BUILT_IN = {
  'order-confirmed': {
    name: 'Order confirmed',
    trigger: 'An order is placed and paid', timing: 'Right away', audience: 'The customer on the order (the text only if they said yes to order texts)',
    vars: ORDER_VARS,
    email: { subject: 'Your Steel Barrel order is confirmed', headline: 'Your order is in!', text: 'Hi {first}, thanks for choosing Steel Barrel Creamery.\nWe can’t wait to sweeten your day.' },
    sms: { text: 'Steel Barrel Creamery: Order #{order} is confirmed. Total {total}. {Method}: {when}.' },
    note: 'The email always includes the order, the pickup or delivery details and a "Manage your order" button.'
  },
  'reminder-pickup': {
    name: 'Pickup reminder (text)',
    trigger: 'A pickup time is coming up', timing: () => `${spell(minutesOf('SMS_PICKUP_REMINDER_MINUTES', 60))} before pickup, never overnight`, audience: 'Customers who said yes to order texts',
    vars: ORDER_VARS,
    sms: { text: 'Steel Barrel Creamery: Reminder, order #{order} is ready for pickup {when}.' }
  },
  'reminder-delivery': {
    name: 'Delivery reminder (text)',
    trigger: 'A delivery window is coming up', timing: () => `${spell(minutesOf('SMS_DELIVERY_REMINDER_MINUTES', 120))} before delivery, never overnight`, audience: 'Customers who said yes to order texts',
    vars: ORDER_VARS,
    sms: { text: 'Steel Barrel Creamery: Reminder, order #{order} arrives {when}. Please have room in the freezer!' }
  },
  'sms-welcome': {
    name: 'Texts welcome',
    trigger: 'Someone signs up for offers by text', timing: 'Right away', audience: 'The person who signed up', locked: 'Phone carriers require this message, so it can’t be turned off.',
    vars: ['max'],
    sms: { text: "Steel Barrel Creamery: You're subscribed to flavor drops & offers by text, up to {max} msgs/mo. Msg & data rates may apply." },
    note: 'Carriers require "Reply HELP for help, STOP to cancel." It is added if your wording leaves it out.'
  },
  'pay-rest': {
    name: 'Pay the rest',
    trigger: 'A customer changes an order online and owes more', timing: 'Right away', audience: 'The customer on the order',
    vars: ORDER_VARS,
    email: { subject: 'Pay the rest of order #{order}', text: "Hi {first}, thanks for updating order #{order}. There's {due} left to pay. We'll start making it once it's paid: {payLink}" }
  },
  'signin-link': {
    name: 'Account sign-in link',
    trigger: 'A customer asks for a link to their account', timing: 'Right away', audience: 'The person asking', locked: 'Customers can’t sign in without it, so it can’t be turned off.',
    vars: ['link'],
    email: { subject: 'Your Steel Barrel Creamery account link', text: 'Tap to open your account. The link works for one hour: {link}' },
    sms: { text: 'Steel Barrel Creamery: tap to open your account (works for 1 hour): {link}' }
  },
  'signin-code': {
    name: 'App sign-in code',
    trigger: 'A customer signs in on the phone app', timing: 'Right away', audience: 'The person signing in', locked: 'Customers can’t sign in without it, so it can’t be turned off.',
    vars: ['code', 'link'],
    email: { subject: 'Your Steel Barrel sign-in code: {code}', text: 'Your sign-in code is {code}. Type it into the Steel Barrel app. It works for 15 minutes.\n\nOn a computer instead? This link opens your account on the website for one hour: {link}' },
    sms: { text: 'Steel Barrel Creamery: your sign-in code is {code}. It works for 15 minutes.' }
  },
  'password-reset': {
    name: 'Password reset',
    trigger: 'A customer asks to reset their password', timing: 'Right away', audience: 'The person asking', locked: 'Customers can’t reset a password without it, so it can’t be turned off.',
    vars: ['link'],
    email: { subject: 'Reset your Steel Barrel Creamery password', text: "Here's a link to set a new password. It works once, for 48 hours: {link}" }
  },
  // Sent by an EVENT, the same way as the messages staff add.
  'refund-given': {
    name: 'Refund',
    event: 'refund.given',
    note: 'A refund given as store credit sends this message only, not the store credit one too.',
    email: { on: true, subject: 'Your refund for order #{order}', headline: 'Your refund', text: 'Hi {first},\n\nWe’ve refunded {refund} for order #{order} {refundMethod}. {refundWhen}\n\nQuestions? Just reply to this email.', includeOrder: false, buttonLink: 'link', buttonLabel: 'See your order' },
    sms: { on: false, text: 'Steel Barrel Creamery: We refunded {refund} for order #{order} {refundMethod}.' }
  },
  'store-credit-added': {
    name: 'Store credit',
    event: 'credit.added',
    note: 'Not sent when credit is spent or taken away, or when it comes from a refund or a reward (those have their own messages).',
    email: { on: true, subject: 'You have {credit} in store credit', headline: 'A little something for you', text: 'Hi {first},\n\nWe’ve added {credit} of store credit to your account. Your balance is {creditBalance}.\n\nSign in before you check out and it comes off your total.', buttonLink: 'link', buttonLabel: 'Open my account' },
    sms: { on: false, text: 'Steel Barrel Creamery: We added {credit} of store credit to your account. Your balance is {creditBalance}.' }
  },
  'points-available': {
    name: 'Points available',
    event: 'points.available',
    enabled: false,
    timing: { delayMinutes: 1440, gapDays: 7 },
    note: 'If the same order also reaches a reward and "New reward available" is on, only that one is sent.',
    email: { on: true, subject: 'You have {points}', headline: 'Your points are adding up', text: 'Hi {first},\n\nYou have {points}.\n\n{rewards}\n{next}\n\nLog in to your account to see them and claim your rewards.', buttonLink: 'link', buttonLabel: 'Log in to claim' }
  },
  'reward-available': {
    name: 'New reward available',
    event: 'reward.available',
    enabled: false,
    timing: { delayMinutes: 0 },
    email: { on: true, subject: 'You’ve earned a reward: {reward}', headline: 'You earned a reward', text: 'Hi {first},\n\nYour new reward: {reward}.\n\n{rewardHow}', buttonLink: 'link', buttonLabel: 'Log in to claim' }
  },
  'rewards-reminder': {
    name: 'Unclaimed rewards reminder',
    event: 'rewards.reminder',
    enabled: false,
    timing: { afterDays: 14, everyDays: 14, maxTimes: 3, include: 'any' },
    note: 'It stops as soon as they claim or use what’s waiting.',
    email: { on: true, subject: 'Don’t forget your rewards, {first}', headline: 'Something’s waiting for you', text: 'Hi {first},\n\nYou still have {points} on your account.\n\n{rewards}\n{next}\n\nLog in to your account to claim what’s yours.', buttonLink: 'link', buttonLabel: 'Log in to claim' }
  }
};
const BUILT = 'built:'; // how the queue names a built-in sent by an event

// Every placeholder means something; unknown ones are left as typed so mistakes show.
function fill(template, vars, { html = false } = {}) {
  return String(template ?? '').replace(/\{(\w+)\}/g, (match, key) => {
    if (!(key in vars)) return match;
    const value = vars[key] ?? '';
    return html ? escape(value) : String(value);
  });
}

const STOP_LINE = 'Reply STOP to opt out.';
function smsWithOptOut(body, { welcome = false } = {}) {
  let out = String(body || '').trim();
  if (welcome) {
    if (!/\bHELP\b/.test(out)) out += ' Reply HELP for help, STOP to cancel.';
    else if (!/\bSTOP\b/.test(out)) out += ` ${STOP_LINE}`;
    return out;
  }
  return /\bSTOP\b/.test(out) ? out : `${out} ${STOP_LINE}`;
}

// ---- Built-ins: read and change ----
function cleanEmail(input = {}, fallback = {}) {
  const mode = input.mode === 'html' ? 'html' : 'text';
  const out = {
    subject: text(input.subject ?? fallback.subject, 200).trim(),
    headline: text(input.headline ?? fallback.headline ?? '', 120).trim(),
    text: text(input.text ?? fallback.text, 6000).trim(),
    mode,
    html: mode === 'html' ? text(input.html, 200000) : ''
  };
  if (!out.subject) throw fail('Give the email a subject.');
  if (mode === 'html' && !out.html.trim()) throw fail('Paste the email HTML, or switch back to writing it.');
  if (mode === 'text' && !out.text) throw fail('Write the email.');
  return out;
}
// An event message's email also has a button and can show the order.
function cleanEventEmail(event, input = {}, fallback = {}) {
  const links = EVENTS[event].links;
  const buttonLink = input.buttonLink ?? fallback.buttonLink ?? '';
  return {
    on: true,
    ...cleanEmail(input, fallback),
    includeOrder: Boolean(EVENTS[event].order) && (input.includeOrder ?? fallback.includeOrder ?? true) !== false,
    buttonLabel: text(input.buttonLabel ?? fallback.buttonLabel, 40).trim(),
    buttonLink: links[buttonLink] !== undefined ? buttonLink : ''
  };
}
function cleanSms(input = {}, fallback = {}) {
  const out = { text: text(input.text ?? fallback.text, 600).trim() };
  if (!out.text) throw fail('Write the text message.');
  return out;
}

const wordsOf = (part) => (part ? JSON.stringify([part.subject || '', part.headline || '', part.text || '', part.mode || 'text', part.html || '', part.on !== false, part.buttonLink || '', part.buttonLabel || '', Boolean(part.includeOrder)]) : '');

async function getBuiltIn(id) {
  const base = BUILT_IN[id];
  if (!base) return null;
  const saved = (await overrides.get(id)) || {};
  const email = base.email ? { mode: 'text', html: '', ...base.email, ...(saved.email || {}) } : null;
  const sms = base.sms ? { ...base.sms, ...(saved.sms || {}) } : null;
  const event = base.event || '';
  const enabled = base.locked ? true : saved.enabled ?? base.enabled ?? true;
  const settings = event ? cleanTiming(event, { ...base.timing, ...(saved.timing || {}) }) : {};
  return {
    id,
    name: base.name,
    event,
    marketing: Boolean(event && EVENTS[event].marketing),
    trigger: event ? EVENTS[event].label : base.trigger,
    timing: event ? timingText({ event, ...settings }) : typeof base.timing === 'function' ? base.timing() : base.timing,
    audience: event ? audienceOf(event) : base.audience,
    locked: base.locked || '',
    enabled,
    ...settings,
    note: base.note || '',
    vars: event ? EVENTS[event].vars : base.vars,
    // Whether the words differ from the originals (not whether it's on, or when it goes).
    changed: wordsOf(email) !== wordsOf(base.email && { mode: 'text', html: '', ...base.email }) || wordsOf(sms) !== wordsOf(base.sms),
    updatedAt: saved.updatedAt || '',
    updatedBy: saved.updatedBy || '',
    email,
    sms,
    defaults: { email: base.email || null, sms: base.sms || null }
  };
}
async function listBuiltIns() {
  return Promise.all(Object.keys(BUILT_IN).map(getBuiltIn));
}
async function putOverride(id, doc) {
  // Replaced whole, so words that were reset don't linger.
  if (await overrides.get(id)) await overrides.remove(id);
  if (Object.keys(doc).length) await overrides.insert({ _id: id, ...doc });
}
async function saveBuiltIn(id, input = {}, by = 'Staff') {
  const base = BUILT_IN[id];
  if (!base) throw fail('That message was not found.', 404);
  const current = await getBuiltIn(id);
  const doc = { updatedAt: new Date().toISOString(), updatedBy: by };
  if (!base.locked) doc.enabled = input.enabled === undefined ? current.enabled : Boolean(input.enabled);
  if (base.event) {
    doc.timing = cleanTiming(base.event, input, current);
    // A channel left out of the request (like switching the message on from the list) stays as it was.
    if (!input.email) doc.email = current.email;
    else doc.email = input.email.on === false ? { ...current.email, on: false } : cleanEventEmail(base.event, input.email, current.email);
    if (base.sms && !input.sms) doc.sms = current.sms;
    else if (base.sms) doc.sms = input.sms.on ? { on: true, ...cleanSms(input.sms, current.sms) } : { ...current.sms, on: false };
    if (!doc.email.on && !doc.sms?.on) throw fail('Keep the email or the text on. To stop this message, turn it off instead.');
  } else {
    if (base.email) doc.email = input.email ? cleanEmail(input.email, base.email) : current.email;
    if (base.sms) doc.sms = input.sms ? cleanSms(input.sms, base.sms) : current.sms;
  }
  await putOverride(id, doc);
  return getBuiltIn(id);
}
// Back to the original words. Whether it's on, and when it goes, stay as they were.
async function resetBuiltIn(id) {
  if (!BUILT_IN[id]) throw fail('That message was not found.', 404);
  const saved = await overrides.get(id);
  if (saved) {
    const { enabled, timing } = saved;
    await putOverride(id, { ...(enabled === undefined ? {} : { enabled }), ...(timing ? { timing } : {}) });
  }
  return getBuiltIn(id);
}
const builtInOn = async (id) => (await getBuiltIn(id))?.enabled !== false;

// The words for a built-in, filled in. { subject, headline, text, html? } and/or sms.
async function wordsFor(id, vars) {
  const template = await getBuiltIn(id);
  if (!template) throw new Error(`Unknown message ${id}.`);
  const out = {};
  if (template.email) {
    out.subject = fill(template.email.subject, vars);
    out.headline = fill(template.email.headline, vars);
    out.text = fill(template.email.text, vars);
    out.html = template.email.mode === 'html' ? fill(template.email.html, vars, { html: true }) : '';
  }
  if (template.sms) out.sms = fill(template.sms.text, vars);
  return out;
}

// ---- Order fill-ins ----
const site = () => String(process.env.PUBLIC_SITE_URL || 'https://steelbarrelcreamery.com').replace(/\/+$/, '');
const money = (value) => `$${Number(value || 0).toFixed(2)}`;
function dueOf(order) {
  const paid = Math.max(0, Number(order.amountPaid || 0) - Number(order.refundedAmount || 0));
  return Math.max(0, Math.round((Number(order.total || 0) - paid) * 100) / 100);
}
async function orderVars(order, { manageLink } = {}) {
  const communications = require('./communications');
  const delivery = order.fulfillmentMethod === 'delivery';
  const due = dueOf(order);
  let rateLink = '';
  try {
    rateLink = require('./ratingRequests').linkFor(order);
  } catch {
    rateLink = '';
  }
  return {
    first: order.customer?.firstName || 'there',
    last: order.customer?.lastName || '',
    name: order.customer?.fullName || [order.customer?.firstName, order.customer?.lastName].filter(Boolean).join(' '),
    order: order.reference || String(order._id).slice(-6).toUpperCase(),
    total: money(order.total),
    due: money(due),
    status: require('./orders').STATUS_LABELS?.[order.status] || order.status || '',
    method: delivery ? 'delivery' : 'pickup',
    Method: delivery ? 'Delivery' : 'Pickup',
    when: communications.windowText(order) || 'a time we’ll confirm',
    address: delivery ? order.customer?.address || '' : 'Steel Barrel Creamery, Missoula, MT',
    items: (order.items || []).map((item) => `${item.quantity} × ${[item.flavor, item.size || item.name].filter(Boolean).join(' ')}`).join(', '),
    link: manageLink ?? ((await communications.manageLink(order)) || `${site()}/account`),
    payLink: due > 0 && order.paymentToken ? `${site()}/pay/${order.paymentToken}` : '',
    rateLink,
    site: site()
  };
}

// ---- Automatic messages ----
const LINKS = ORDER_LINKS;

const delayText = (minutes) => {
  if (!minutes) return 'Right away';
  if (minutes % 1440 === 0) return `${minutes / 1440} day${minutes === 1440 ? '' : 's'} later`;
  return `${spell(minutes)} later`;
};
const days = (count) => (count === 1 ? 'day' : `${count} days`);
// "1 day later, at most once every 7 days"
function timingText(message) {
  if (message.event === 'rewards.reminder') {
    return `After ${message.afterDays} day${message.afterDays === 1 ? '' : 's'}, then every ${days(message.everyDays)}, up to ${message.maxTimes} time${message.maxTimes === 1 ? '' : 's'}`;
  }
  return `${delayText(message.delayMinutes)}${message.event === 'points.available' ? `, at most once every ${days(message.gapDays)}` : ''}`;
}
function describeAutomation(entry) {
  const { STATUS_LABELS } = require('./orders');
  const event = EVENTS[entry.event] ? entry.event : 'order.status';
  const only = entry.fulfillment && entry.fulfillment !== 'any' ? ` (${entry.fulfillment} only)` : '';
  return {
    ...entry,
    marketing: Boolean(EVENTS[event].marketing),
    trigger: event === 'order.status' ? `An order moves to ${STATUS_LABELS?.[entry.status] || entry.status}${only}` : `${EVENTS[event].label}${only}`,
    timing: timingText({ ...cleanTiming(event, entry), event }),
    audience: audienceOf(event)
  };
}

function cleanAutomation(input = {}) {
  const name = text(input.name, 80).trim();
  if (!name) throw fail('Give the message a name.');
  const event = EVENTS[input.event] ? input.event : 'order.status';
  const { STATUSES } = require('./orders');
  if (event === 'order.status' && !STATUSES.includes(input.status)) throw fail('Choose the status that sends it.');
  const emailOn = Boolean(input.email?.on);
  const smsOn = Boolean(input.sms?.on) && Boolean(EVENTS[event].sms);
  if (!emailOn && !smsOn) throw fail(EVENTS[event].sms ? 'Turn on the email, the text, or both.' : 'Turn on the email. Rewards messages go by email only.');
  return {
    name,
    enabled: input.enabled !== false,
    event,
    status: event === 'order.status' ? input.status : '',
    fulfillment: EVENTS[event].order && ['pickup', 'delivery'].includes(input.fulfillment) ? input.fulfillment : 'any',
    ...cleanTiming(event, input),
    email: emailOn ? cleanEventEmail(event, input.email) : { on: false },
    sms: smsOn ? { on: true, ...cleanSms(input.sms) } : { on: false }
  };
}

const listAutomations = async () => (await automations.list()).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
async function saveAutomation(id, input, by = 'Staff') {
  const clean = cleanAutomation(input);
  const now = new Date().toISOString();
  if (id) {
    if (!(await automations.get(id))) throw fail('That message was not found.', 404);
    return automations.update(id, { ...clean, updatedAt: now, updatedBy: by });
  }
  return automations.insert({ ...clean, createdAt: now, createdBy: by, updatedAt: now });
}
async function removeAutomation(id) {
  if (!(await automations.get(id))) throw fail('That message was not found.', 404);
  await automations.remove(id);
  return { removed: true };
}

// Empty fill-ins leave no gaps behind.
const tidy = (value) => String(value).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/ {2,}/g, ' ').trim();

// Marketing email has to carry a working unsubscribe link and the shop's postal
// address, pasted HTML included. SendGrid swaps its own unsubscribe tag in, so the
// tag must not be HTML-escaped.
function marketingHtml(html, unsubscribe = '') {
  let out = String(html);
  if (unsubscribe) out = out.split(escape(unsubscribe)).join(unsubscribe);
  const address = String(process.env.BUSINESS_POSTAL_ADDRESS || '').trim();
  const missing = [];
  if (address && !out.includes(escape(address))) missing.push(escape(address));
  if (unsubscribe && !out.includes(unsubscribe)) missing.push(`<a href="${unsubscribe}">Unsubscribe</a>`);
  if (!missing.length) return out;
  const footer = `<p style="margin:0;padding:18px;text-align:center;font-family:Arial,sans-serif;font-size:12px;line-height:18px;color:#4a6573;">${missing.join('<br>')}</p>`;
  return /<\/body>/i.test(out) ? out.replace(/<\/body>/i, (tag) => `${footer}${tag}`) : `${out}${footer}`;
}

// Renders an automatic message (or a draft from the editor) for one order.
async function renderAutomation(automation, order, options = {}) {
  const event = EVENTS[automation.event] ? automation.event : 'order.status';
  const showOrder = Boolean(order && automation.email?.includeOrder && EVENTS[event].order);
  const vars = options.vars || (await orderVars(order, options));
  const out = { subject: '', text: '', html: '', attachments: [], sms: '' };
  if (automation.email?.on) {
    out.subject = fill(automation.email.subject, vars);
    out.text = tidy(fill(automation.email.text, vars));
    if (automation.email.mode === 'html') {
      out.html = fill(automation.email.html, vars, { html: true });
    } else {
      const link = automation.email.buttonLink ? vars[automation.email.buttonLink] : '';
      const communications = require('./communications');
      const rendered = renderMessageEmail({
        subject: out.subject,
        headline: fill(automation.email.headline, vars) || out.subject,
        text: out.text,
        button: link ? { label: automation.email.buttonLabel || 'Open', link } : null,
        order: showOrder ? order : null,
        details: showOrder ? communications.orderEmailDetails(order) : null
      }, options.links || {});
      out.html = rendered.html;
      out.attachments = rendered.attachments;
    }
    if (EVENTS[event].marketing) out.html = marketingHtml(out.html, options.links?.unsubscribe);
  }
  if (automation.sms?.on && EVENTS[event].sms) out.sms = smsWithOptOut(tidy(fill(automation.sms.text, vars)));
  return out;
}

// ---- Sending ----
// A message by the id the queue knows it by: "built:<id>", or a staff-made one's id.
async function findMessage(id) {
  if (String(id).startsWith(BUILT)) {
    const found = await getBuiltIn(String(id).slice(BUILT.length));
    return found?.event ? { ...found, _id: id, fulfillment: 'any' } : null;
  }
  return (await automations.get(id)) || null;
}
// Everything switched on for an event: built in and staff made.
async function messagesFor(event) {
  const built = (await listBuiltIns()).filter((entry) => entry.event === event).map((entry) => ({ ...entry, _id: `${BUILT}${entry.id}`, fulfillment: 'any' }));
  return [...built, ...(await listAutomations()).filter((entry) => entry.event === event).map((entry) => ({ ...entry, ...cleanTiming(event, entry) }))].filter((entry) => entry.enabled);
}

const db = () => require('./communicationStore').current();
const phoneOf = (value) => require('./communicationSecurity').phoneNumber(value);
const methodOf = (order) => (order.fulfillmentMethod === 'delivery' ? 'delivery' : 'pickup');
const DAY = 86400000;

// Queues one message's email and text. `ref` names what happened, so the same
// thing never sends twice. Returns how many were queued.
async function queueMessage(entry, { ref, email, phone = '', order = null, customerKey = '', data = null, wantStatus = '', now = new Date() }) {
  if (!email) return 0;
  const { marketing } = EVENTS[entry.event];
  let sendAfter = new Date(now.getTime() + (entry.delayMinutes || 0) * 60000);
  // Marketing emails arrive at a decent hour.
  if (marketing) sendAfter = require('./smsSchedule').nextAllowedTime(sendAfter);
  const base = {
    orderId: order ? String(order._id) : undefined, email, category: marketing ? 'marketing' : 'transactional', automationId: String(entry._id),
    event: entry.event, customerKey, data, wantStatus, sendAfter, expiresAt: new Date(sendAfter.getTime() + 2 * DAY)
  };
  let count = 0;
  if (entry.email?.on) {
    await db().messages.queue({ ...base, key: `auto:${entry._id}:${ref}:email`, kind: marketing ? 'auto-marketing' : entry.event === 'order.status' ? 'auto-email' : 'notice-email', subject: entry.name });
    count += 1;
  }
  if (entry.sms?.on && phone && EVENTS[entry.event].sms) {
    await db().messages.queue({ ...base, key: `auto:${entry._id}:${ref}:sms`, kind: 'sms-auto', phone });
    count += 1;
  }
  return count;
}

// A message problem never undoes the refund, credit or reward it is about.
const safely = (what, fn) => async (...args) => {
  try {
    return await fn(...args);
  } catch (error) {
    console.error(`Could not queue ${what} messages:`, error.message);
    return 0;
  }
};

const orderContact = (order) => ({
  email: String(order.customer?.email || '').trim().toLowerCase(),
  phone: order.communicationConsent?.orderSms === true ? phoneOf(order.customer?.phone) : ''
});

const onOrderEvent = safely('automatic', async (event, order, { previousStatus } = {}) => {
  if (event === 'order.status' && previousStatus === order.status) return 0;
  let count = 0;
  for (const entry of await messagesFor(event)) {
    if (event === 'order.status' && entry.status !== order.status) continue;
    if (entry.fulfillment !== 'any' && entry.fulfillment !== methodOf(order)) continue;
    const tag = event === 'order.status' ? order.status : 'created';
    count += await queueMessage(entry, { ref: `${order._id}:${tag}`, order, ...orderContact(order), wantStatus: event === 'order.status' ? order.status : '' });
  }
  return count;
});

// refund: the entry just saved on the order { at, amountCents, method, reason }.
const onRefund = safely('refund', async (order, refund) => {
  let count = 0;
  for (const entry of await messagesFor('refund.given')) {
    if (entry.fulfillment !== 'any' && entry.fulfillment !== methodOf(order)) continue;
    count += await queueMessage(entry, { ref: `${order._id}:refund:${refund.at}`, order, ...orderContact(order), data: { amountCents: refund.amountCents, method: refund.method, reason: refund.reason } });
  }
  return count;
});

// credit: the ledger entry staff just added.
const onStoreCredit = safely('store credit', async (credit) => {
  const email = String(credit.customerKey || '');
  if (!(credit.amountCents > 0) || email.startsWith('phone:')) return 0;
  const profile = await db().prefs.get(email);
  let count = 0;
  for (const entry of await messagesFor('credit.added')) {
    count += await queueMessage(entry, { ref: `credit:${credit._id}`, email, phone: profile?.orderSms ? phoneOf(profile.phone) : '', customerKey: email, data: { amountCents: credit.amountCents, reason: credit.reason } });
  }
  return count;
});

async function wantsMarketing(email) {
  return require('./communicationSecurity').eligible(await db().prefs.get(email), 'auto-marketing');
}

// A customer earned points. levelIds: rewards now theirs to claim; issued: rewards
// handed out by themselves. `ref` names what earned them.
const onRewards = safely('rewards', async ({ planId, customerKey, ref, levelIds = [], issued = [] }) => {
  if (!customerKey || customerKey.startsWith('phone:')) return 0;
  const reached = levelIds.length || issued.length;
  const rewardMessages = reached ? await messagesFor('reward.available') : [];
  const pointsMessages = rewardMessages.length ? [] : await messagesFor('points.available');
  if (!rewardMessages.length && !pointsMessages.length) return 0;
  if (!(await wantsMarketing(customerKey))) return 0;
  const base = { ref: `${planId}:${customerKey}:${ref}`, email: customerKey, customerKey };
  let count = 0;
  for (const entry of rewardMessages) count += await queueMessage(entry, { ...base, data: { planId, levelIds, issuedIds: issued.map((given) => String(given._id)) } });
  for (const entry of pointsMessages) {
    const [last] = await db().messages.list({ automationId: String(entry._id), customerKey }, 1);
    if (last && Date.now() - new Date(last.createdAt).getTime() < entry.gapDays * DAY) continue;
    count += await queueMessage(entry, { ...base, data: { planId } });
  }
  return count;
});

// Looks for points and rewards left unclaimed, and reminds. Run every hour by the
// message worker, only while sending is on (so nothing is used up in a dry run).
const remindUnclaimed = safely('reminder', async (now = new Date()) => {
  const messages = await messagesFor('rewards.reminder');
  if (!messages.length) return 0;
  const rewards = require('./rewards');
  let count = 0;
  for (const customerKey of await rewards.customersWithRewards()) {
    if (customerKey.startsWith('phone:') || !(await wantsMarketing(customerKey))) continue;
    const waiting = await rewards.unclaimedFor(customerKey, now);
    for (const entry of messages) {
      const since = entry.include === 'claimable' ? waiting.claimableSince : waiting.since;
      if (!since || now - new Date(since) < entry.afterDays * DAY) continue;
      const sent = (await db().messages.list({ automationId: String(entry._id), customerKey }, 50)).filter((message) => new Date(message.createdAt) >= new Date(since));
      if (sent.length >= entry.maxTimes) continue;
      if (sent.length && now - new Date(sent[0].createdAt) < entry.everyDays * DAY) continue;
      count += await queueMessage(entry, { ref: `${customerKey}:${new Date(since).toISOString()}:${sent.length + 1}`, email: customerKey, customerKey, data: { include: entry.include }, now });
    }
  }
  return count;
});

// ---- Fill-ins for refunds, credit and rewards ----
const REFUND_WORDS = {
  card: ['back to your card', 'It usually shows up within 5 to 10 business days.'],
  cash: ['in cash', ''],
  check: ['by check', ''],
  venmo: ['through Venmo', ''],
  'store-credit': ['as store credit', 'It’s on your account now, ready for your next order.'],
  other: ['the way we arranged', '']
};
async function personVars(customerKey) {
  const customers = require('./customers');
  const orders = require('./orders');
  let person = await customers.findByEmail(customerKey);
  if (!person?.firstName) {
    person = (await orders.list()).filter((order) => String(order.customer?.email || '').toLowerCase() === customerKey)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0]?.customer || person;
  }
  return { first: person?.firstName || 'there', last: person?.lastName || '', name: [person?.firstName, person?.lastName].filter(Boolean).join(' ') };
}
const bullets = (title, list) => (list.length ? `${title}\n${list.map((entry) => `• ${entry}`).join('\n')}` : '');
const countOf = (count, unit) => (count === 1 ? unit.replace(/s$/, '') : unit);
const amountOf = (plan) => `${plan.balance} ${countOf(plan.balance, plan.unit)}`;

// The fill-ins for a message as things are now: { vars }, or { skip: reason } when
// it no longer makes sense (the reward was claimed, the credit spent).
async function eventVars({ event, data, customerKey }, order, options = {}) {
  if (event === 'refund.given') {
    const [refundMethod, refundWhen] = REFUND_WORDS[data?.method] || REFUND_WORDS.other;
    return { vars: { ...(await orderVars(order, options)), refund: money((data?.amountCents || 0) / 100), refundMethod, refundWhen, refundReason: data?.reason || '' } };
  }
  const person = await personVars(customerKey);
  if (event === 'credit.added') {
    const balance = await require('./storeCredit').balanceCents(customerKey);
    if (balance <= 0) return { skip: 'claimed' };
    return { vars: { ...person, credit: money(data.amountCents / 100), creditBalance: money(balance / 100), creditReason: data.reason || '', link: `${site()}/account`, site: site() } };
  }
  const waiting = await require('./rewards').unclaimedFor(customerKey);
  const mine = data?.planId ? waiting.plans.filter((plan) => plan.planId === data.planId) : waiting.plans;
  const codes = data?.planId ? waiting.codes.filter((code) => code.planId === data.planId) : waiting.codes;
  const claimable = mine.flatMap((plan) => plan.claimable);
  let reward = [...claimable, ...codes].map((entry) => entry.title);
  let rewardHow = '';
  if (event === 'reward.available') {
    const levels = claimable.filter((level) => (data.levelIds || []).includes(level.id));
    const given = (await require('./rewards').issuedByIds(data.issuedIds || [])).filter((entry) => entry.kind === 'credit' || codes.some((code) => code.code === entry.code));
    if (!levels.length && !given.length) return { skip: 'claimed' };
    reward = [...levels, ...given].map((entry) => entry.title);
    rewardHow = [
      levels.length ? 'Log in to your account to claim it.' : '',
      given.some((entry) => entry.kind === 'credit') ? 'The store credit is already on your account. Log in before you check out to use it.' : '',
      given.some((entry) => entry.code) ? `Your code: ${given.filter((entry) => entry.code).map((entry) => entry.code).join(', ')}. You’ll also find it in your account when you log in.` : ''
    ].filter(Boolean).join('\n\n');
  } else {
    const ready = claimable.length + codes.length;
    if (!ready && (data?.include === 'claimable' || !mine.some((plan) => plan.balance > 0))) return { skip: 'claimed' };
  }
  const withPoints = mine.filter((plan) => plan.balance > 0);
  const next = withPoints.find((plan) => plan.next);
  return {
    vars: {
      ...person,
      points: withPoints.length ? withPoints.map((plan) => amountOf(plan) + (withPoints.length > 1 ? ` in ${plan.name}` : '')).join(' and ') : 'rewards',
      rewards: bullets('Ready for you:', [...claimable.map((level) => level.title), ...codes.map((code) => `${code.title} (code ${code.code})`)]),
      reward: [...new Set(reward)].join(' and '),
      rewardHow,
      next: next ? `Only ${next.next.toGo} more ${countOf(next.next.toGo, next.unit)} until ${next.next.title}.` : '',
      plan: mine.map((plan) => plan.name).join(', '),
      link: `${site()}/account#rewards`,
      site: site()
    }
  };
}

// Made-up but typical fill-ins, for the preview.
async function sampleVars(event, order, options = {}) {
  if (event === 'refund.given') return (await eventVars({ event, data: { amountCents: Math.round(Number(order.total || 12.5) * 100), method: 'card', reason: 'Melted on the way home' } }, order, options)).vars;
  const base = { first: order.customer?.firstName || 'Sam', last: order.customer?.lastName || '', name: [order.customer?.firstName, order.customer?.lastName].filter(Boolean).join(' '), site: site() };
  if (event === 'credit.added') return { ...base, credit: '$5.00', creditBalance: '$12.50', creditReason: 'Sorry about the wait', link: `${site()}/account` };
  if (!EVENTS[event]?.marketing) return orderVars(order, options);
  return { ...base, points: '120 points', rewards: bullets('Ready for you:', ['$5 store credit']), reward: '$5 store credit', rewardHow: 'Log in to your account to claim it.', next: 'Only 80 more points until Free pint.', plan: 'Scoop Club', link: `${site()}/account#rewards` };
}

// For the email preview in the back office: inline pictures as data URLs.
function inlineImages(html, attachments = []) {
  let out = html;
  for (const file of attachments) out = out.split(`cid:${file.content_id}`).join(`data:${file.type};base64,${file.content}`);
  return out;
}

module.exports = {
  BUILT_IN, EVENTS, LINKS, ORDER_VARS, fill, smsWithOptOut,
  getBuiltIn, listBuiltIns, saveBuiltIn, resetBuiltIn, builtInOn, wordsFor, orderVars,
  cleanAutomation, listAutomations, describeAutomation, saveAutomation, removeAutomation, renderAutomation, inlineImages,
  findMessage, eventVars, sampleVars, onOrderEvent, onRefund, onStoreCredit, onRewards, remindUnclaimed
};
