// The message builder (Marketing → Message builder).
//
// 1. Built-in messages: everything the site already sends customers (order
//    confirmation, pickup reminder, sign-in links…). Each has today's wording as
//    its default; staff can change the words, or paste their own HTML email.
// 2. Automatic messages: new emails/texts staff add for an order event (placed,
//    or moved to a status), optionally only for pickup or delivery, after a delay.
//    (Order statuses: Paid, In Progress, Ready, Out for Delivery, Completed…)
//    They go through the message queue, so consent, STOP, quiet hours and the
//    NOTIFICATIONS_ENABLED switch apply; they're worded when they send, so the
//    latest words and the order as it is then are used.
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

// ---- Built-in messages (defaults are the wording used before the builder) ----
const BUILT_IN = {
  'order-confirmed': {
    name: 'Order confirmed',
    when: 'Right after an order is placed and paid',
    vars: ORDER_VARS,
    email: { subject: 'Your Steel Barrel order is confirmed', headline: 'Your order is in!', text: 'Hi {first}, thanks for choosing Steel Barrel Creamery.\nWe can’t wait to sweeten your day.' },
    sms: { text: 'Steel Barrel Creamery: Order #{order} is confirmed. Total {total}. {Method}: {when}.' },
    note: 'The email always includes the order, the pickup or delivery details and a "Manage your order" button.'
  },
  'reminder-pickup': {
    name: 'Pickup reminder (text)',
    when: 'Before pickup, to customers who said yes to order texts',
    vars: ORDER_VARS,
    sms: { text: 'Steel Barrel Creamery: Reminder, order #{order} is ready for pickup {when}.' }
  },
  'reminder-delivery': {
    name: 'Delivery reminder (text)',
    when: 'Before delivery, to customers who said yes to order texts',
    vars: ORDER_VARS,
    sms: { text: 'Steel Barrel Creamery: Reminder, order #{order} arrives {when}. Please have room in the freezer!' }
  },
  'sms-welcome': {
    name: 'Texts welcome',
    when: 'When someone signs up for offers by text',
    vars: ['max'],
    sms: { text: "Steel Barrel Creamery: You're subscribed to flavor drops & offers by text, up to {max} msgs/mo. Msg & data rates may apply." },
    note: 'Carriers require "Reply HELP for help, STOP to cancel." It is added if your wording leaves it out.'
  },
  'pay-rest': {
    name: 'Pay the rest',
    when: 'When a customer changes an order online and owes more',
    vars: ORDER_VARS,
    email: { subject: 'Pay the rest of order #{order}', text: "Hi {first}, thanks for updating order #{order}. There's {due} left to pay. We'll start making it once it's paid: {payLink}" }
  },
  'signin-link': {
    name: 'Account sign-in link',
    when: 'When a customer asks for a link to their account',
    vars: ['link'],
    email: { subject: 'Your Steel Barrel Creamery account link', text: 'Tap to open your account. The link works for one hour: {link}' },
    sms: { text: 'Steel Barrel Creamery: tap to open your account (works for 1 hour): {link}' }
  },
  'signin-code': {
    name: 'App sign-in code',
    when: 'When a customer signs in on the phone app',
    vars: ['code', 'link'],
    email: { subject: 'Your Steel Barrel sign-in code: {code}', text: 'Your sign-in code is {code}. Type it into the Steel Barrel app. It works for 15 minutes.\n\nOn a computer instead? This link opens your account on the website for one hour: {link}' },
    sms: { text: 'Steel Barrel Creamery: your sign-in code is {code}. It works for 15 minutes.' }
  },
  'password-reset': {
    name: 'Password reset',
    when: 'When a customer asks to reset their password',
    vars: ['link'],
    email: { subject: 'Reset your Steel Barrel Creamery password', text: "Here's a link to set a new password. It works once, for 48 hours: {link}" }
  }
};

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
function cleanSms(input = {}, fallback = {}) {
  const out = { text: text(input.text ?? fallback.text, 600).trim() };
  if (!out.text) throw fail('Write the text message.');
  return out;
}

async function getBuiltIn(id) {
  const base = BUILT_IN[id];
  if (!base) return null;
  const saved = (await overrides.get(id)) || {};
  return {
    id,
    name: base.name,
    when: base.when,
    note: base.note || '',
    vars: base.vars,
    changed: Boolean(saved.updatedAt),
    updatedAt: saved.updatedAt || '',
    updatedBy: saved.updatedBy || '',
    email: base.email ? { mode: 'text', html: '', ...base.email, ...(saved.email || {}) } : null,
    sms: base.sms ? { ...base.sms, ...(saved.sms || {}) } : null,
    defaults: { email: base.email || null, sms: base.sms || null }
  };
}
async function listBuiltIns() {
  return Promise.all(Object.keys(BUILT_IN).map(getBuiltIn));
}
async function saveBuiltIn(id, input = {}, by = 'Staff') {
  const base = BUILT_IN[id];
  if (!base) throw fail('That message was not found.', 404);
  const doc = { updatedAt: new Date().toISOString(), updatedBy: by };
  if (base.email) doc.email = cleanEmail(input.email, base.email);
  if (base.sms) doc.sms = cleanSms(input.sms, base.sms);
  if (await overrides.get(id)) await overrides.update(id, doc);
  else await overrides.insert({ _id: id, ...doc });
  return getBuiltIn(id);
}
async function resetBuiltIn(id) {
  if (!BUILT_IN[id]) throw fail('That message was not found.', 404);
  if (await overrides.get(id)) await overrides.remove(id);
  return getBuiltIn(id);
}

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
const EVENTS = { 'order.status': 'An order moves to a status' };
const LINKS = { '': 'No button', link: 'Their order (account)', rateLink: 'Rate the order', payLink: 'Pay what’s due', site: 'The website' };

function cleanAutomation(input = {}) {
  const name = text(input.name, 80).trim();
  if (!name) throw fail('Give the message a name.');
  const event = EVENTS[input.event] ? input.event : 'order.status';
  const { STATUSES } = require('./orders');
  if (event === 'order.status' && !STATUSES.includes(input.status)) throw fail('Choose the status that sends it.');
  const emailOn = Boolean(input.email?.on);
  const smsOn = Boolean(input.sms?.on);
  if (!emailOn && !smsOn) throw fail('Turn on the email, the text, or both.');
  const delayMinutes = Math.min(14 * 24 * 60, Math.max(0, Math.round(Number(input.delayMinutes) || 0)));
  return {
    name,
    enabled: input.enabled !== false,
    event,
    status: event === 'order.status' ? input.status : '',
    fulfillment: ['pickup', 'delivery'].includes(input.fulfillment) ? input.fulfillment : 'any',
    delayMinutes,
    email: emailOn
      ? { on: true, ...cleanEmail(input.email), includeOrder: input.email.includeOrder !== false, buttonLabel: text(input.email.buttonLabel, 40).trim(), buttonLink: LINKS[input.email.buttonLink] !== undefined ? input.email.buttonLink : '' }
      : { on: false },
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

// Renders an automatic message (or a draft from the editor) for one order.
async function renderAutomation(automation, order, options = {}) {
  const vars = await orderVars(order, options);
  const out = { subject: '', text: '', html: '', attachments: [], sms: '' };
  if (automation.email?.on) {
    out.subject = fill(automation.email.subject, vars);
    out.text = fill(automation.email.text, vars);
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
        order: automation.email.includeOrder ? order : null,
        details: automation.email.includeOrder ? communications.orderEmailDetails(order) : null
      }, options.links || {});
      out.html = rendered.html;
      out.attachments = rendered.attachments;
    }
  }
  if (automation.sms?.on) out.sms = smsWithOptOut(fill(automation.sms.text, vars));
  return out;
}

// Queues matching automatic messages for an order event.
async function onOrderEvent(event, order, { previousStatus } = {}) {
  try {
    const due = (await listAutomations()).filter((entry) => entry.enabled && entry.event === event && (event !== 'order.status' || entry.status === order.status));
    if (!due.length) return 0;
    if (event === 'order.status' && previousStatus === order.status) return 0;
    const email = String(order.customer?.email || '').trim().toLowerCase();
    const phone = String(order.customer?.phone || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
    const db = require('./communicationStore').current();
    let count = 0;
    for (const entry of due) {
      if (entry.fulfillment !== 'any' && entry.fulfillment !== (order.fulfillmentMethod === 'delivery' ? 'delivery' : 'pickup')) continue;
      const sendAfter = new Date(Date.now() + entry.delayMinutes * 60000);
      const expiresAt = new Date(sendAfter.getTime() + 2 * 86400000);
      const tag = event === 'order.status' ? order.status : 'created';
      const base = { orderId: String(order._id), email, category: 'transactional', automationId: String(entry._id), wantStatus: event === 'order.status' ? order.status : '', sendAfter, expiresAt };
      if (entry.email?.on && email) {
        await db.messages.queue({ ...base, key: `auto:${entry._id}:${order._id}:${tag}:email`, kind: 'auto-email', subject: entry.name });
        count += 1;
      }
      if (entry.sms?.on && phone.length === 10 && order.communicationConsent?.orderSms === true && email) {
        await db.messages.queue({ ...base, key: `auto:${entry._id}:${order._id}:${tag}:sms`, kind: 'sms-auto', phone });
        count += 1;
      }
    }
    return count;
  } catch (error) {
    console.error('Could not queue automatic messages:', error.message);
    return 0;
  }
}

// For the email preview in the back office: inline pictures as data URLs.
function inlineImages(html, attachments = []) {
  let out = html;
  for (const file of attachments) out = out.split(`cid:${file.content_id}`).join(`data:${file.type};base64,${file.content}`);
  return out;
}

module.exports = {
  BUILT_IN, EVENTS, LINKS, ORDER_VARS, fill, smsWithOptOut,
  getBuiltIn, listBuiltIns, saveBuiltIn, resetBuiltIn, wordsFor, orderVars,
  cleanAutomation, listAutomations, saveAutomation, removeAutomation, renderAutomation, onOrderEvent, inlineImages
};
