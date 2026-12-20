// Notifications for back-office users: rules that fire when something changes
// (an order is placed, paid or moves to a status; an item runs out; a customer
// starts a chat), delivered to the bell, by email and/or by text.
//
// - Personal rules: anyone makes their own.
// - Team rules: owners and managers make them for everyone, roles, groups or
//   people. A team rule can be "required" (people can't turn it off) and
//   "always deliver" (gets through even when someone has silenced notifications).
// - Each person has their own settings: email/phone to use, how the built-in
//   alerts (tasks, @mentions, direct messages, task triggers) reach them, and
//   silence: right now / until a time, on a weekly schedule, or for date ranges.
//   Silenced alerts still land in the bell, quietly, but no email, text or pop-up.
const store = require('./store');
const auth = require('./auth');

const rules = store.collection('notification_rules');
const settingsStore = store.collection('notification_settings');
const deliveries = store.collection('notification_deliveries');

const EVENTS = {
  'order.created': { label: 'An order is placed', vars: ['order', 'customer', 'total', 'pickup'] },
  'order.paid': { label: 'An order is paid', vars: ['order', 'customer', 'total', 'pickup'] },
  'order.status': { label: 'An order moves to a status', vars: ['order', 'customer', 'status', 'total', 'pickup'] },
  'stock.low': { label: 'Something runs low', vars: ['item', 'onHand', 'unit', 'supplier'] },
  'stock.out': { label: 'Something runs out', vars: ['item', 'supplier'] },
  'chat.created': { label: 'A customer starts a support chat', vars: ['customer', 'message', 'order'] }
};
const DEFAULT_TITLES = {
  'order.created': 'New order {order} from {customer} ({total})',
  'order.paid': 'Order {order} paid ({total})',
  'order.status': 'Order {order} is now {status}',
  'stock.low': '{item} is low ({onHand} {unit} left)',
  'stock.out': '{item} ran out',
  'chat.created': 'New support chat from {customer}'
};
// The alerts the back office already sends, and how each can reach people.
const BUILT_IN = {
  task: 'Tasks assigned to you or your groups',
  mention: 'When someone @mentions you',
  message: 'Direct messages',
  trigger: 'Alerts from task triggers'
};
const CHANNELS = ['bell', 'email', 'text'];
const RECIPIENTS = ['everyone', 'roles', 'groups', 'people'];
const DAYS = [0, 1, 2, 3, 4, 5, 6];

const userError = (message, status = 400) => Object.assign(new Error(message), { status });
const automation = () => require('./automation');
const tz = () => process.env.BUSINESS_TIMEZONE || 'America/Denver';
const fill = (text, vars) => String(text || '').replace(/\{(\w+)\}/g, (match, key) => (vars[key] !== undefined ? vars[key] : match));

// ---- Rules ----
function channelsFrom(input, fallback = { bell: true, email: false, text: false }) {
  const source = input || fallback;
  const out = { bell: Boolean(source.bell), email: Boolean(source.email), text: Boolean(source.text) };
  if (!out.bell && !out.email && !out.text) throw userError('Choose at least one way to be notified: bell, email or text.');
  return out;
}

async function cleanRule(input, { me, canManage, existing = {} }) {
  const scope = input.scope ?? existing.scope ?? 'personal';
  if (!['personal', 'team'].includes(scope)) throw userError('Choose who it is for.');
  if (scope === 'team' && !canManage) throw userError('Only owners and managers can make team notifications.', 403);
  const event = input.event ?? existing.event;
  if (!EVENTS[event]) throw userError('Choose what it is about.');
  const statuses = Array.isArray(input.statuses ?? existing.statuses) ? (input.statuses ?? existing.statuses) : [];
  const { STATUSES } = require('./orders');
  const cleanStatuses = statuses.filter((status) => STATUSES.includes(status));
  if (event === 'order.status' && !cleanStatuses.length) throw userError('Choose which statuses.');
  const fulfillment = input.fulfillment ?? existing.fulfillment ?? '';
  if (!['', 'pickup', 'delivery'].includes(fulfillment)) throw userError('Choose pickup, delivery or both.');
  const out = {
    scope,
    name: String(input.name ?? existing.name ?? '').trim().slice(0, 100) || EVENTS[event].label,
    event,
    statuses: event === 'order.status' ? cleanStatuses : [],
    fulfillment: event.startsWith('order.') ? fulfillment : '',
    minTotal: event.startsWith('order.') && Number(input.minTotal ?? existing.minTotal) > 0 ? Math.round(Number(input.minTotal ?? existing.minTotal) * 100) / 100 : 0,
    title: String(input.title ?? existing.title ?? '').trim().slice(0, 200),
    channels: channelsFrom(input.channels ?? existing.channels),
    active: input.active === undefined ? existing.active !== false : Boolean(input.active)
  };
  if (scope === 'personal') {
    out.ownerId = existing.ownerId || me;
    out.recipients = { type: 'people', ids: [out.ownerId] };
    out.required = false;
    out.alwaysDeliver = false;
  } else {
    const recipients = input.recipients ?? existing.recipients ?? { type: 'everyone', ids: [] };
    if (!RECIPIENTS.includes(recipients.type)) throw userError('Choose who gets it.');
    const ids = Array.isArray(recipients.ids) ? recipients.ids.map(String).slice(0, 100) : [];
    if (recipients.type !== 'everyone' && !ids.length) throw userError('Choose at least one person, group or role.');
    out.recipients = { type: recipients.type, ids: recipients.type === 'everyone' ? [] : ids };
    out.required = Boolean(input.required ?? existing.required);
    out.alwaysDeliver = Boolean(input.alwaysDeliver ?? existing.alwaysDeliver);
  }
  return out;
}

// Rules a person can see: their own, and team rules that include them. seesAll:
// they can set team notifications (permission notifications.team), so see every team rule.
async function rulesFor(me, seesAll) {
  const all = await rules.list();
  const mine = [];
  for (const rule of all) {
    if (rule.scope === 'personal' && rule.ownerId === me) mine.push(rule);
    else if (rule.scope === 'team' && (seesAll === true || (await recipientIds(rule)).includes(me))) mine.push(rule);
  }
  return mine.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

async function recipientIds(rule) {
  const people = await automation().team();
  if (rule.scope === 'personal') return [rule.ownerId];
  const { type, ids } = rule.recipients || { type: 'everyone', ids: [] };
  if (type === 'everyone') return people.map((person) => person._id);
  if (type === 'roles') return people.filter((person) => ids.includes(person.role)).map((person) => person._id);
  if (type === 'people') return ids.filter((id) => people.some((person) => person._id === id));
  if (type === 'groups') {
    const groups = await automation().listGroups();
    return [...new Set(groups.filter((group) => ids.includes(group._id)).flatMap((group) => group.memberIds))];
  }
  return [];
}

// ---- Personal settings ----
function defaultSettings(userId) {
  return {
    userId,
    email: '',
    phone: '',
    builtIn: Object.fromEntries(Object.keys(BUILT_IN).map((type) => [type, { bell: true, email: false, text: false }])),
    mutedRules: [],
    silence: { until: '', schedules: [], dates: [] },
    desktop: true
  };
}

async function getSettings(userId) {
  const saved = await settingsStore.findOne({ userId });
  const base = defaultSettings(userId);
  if (!saved) return base;
  return {
    ...base,
    ...saved,
    builtIn: { ...base.builtIn, ...(saved.builtIn || {}) },
    silence: { ...base.silence, ...(saved.silence || {}) }
  };
}

const time = (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || ''));
const day = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));

async function saveSettings(userId, input) {
  const current = await getSettings(userId);
  const next = { ...current };
  if (input.email !== undefined) {
    const email = auth.normalizeEmail(input.email);
    if (email && !auth.looksLikeEmail(email)) throw userError('Enter a valid email address.');
    next.email = email;
  }
  if (input.phone !== undefined) {
    const digits = String(input.phone || '').replace(/\D/g, '');
    if (digits && !(digits.length === 10 || (digits.length === 11 && digits.startsWith('1')))) throw userError('Enter a 10-digit phone number.');
    next.phone = digits ? `+1${digits.slice(-10)}` : '';
  }
  if (input.builtIn) {
    for (const type of Object.keys(BUILT_IN)) {
      if (input.builtIn[type]) next.builtIn[type] = { bell: Boolean(input.builtIn[type].bell), email: Boolean(input.builtIn[type].email), text: Boolean(input.builtIn[type].text) };
    }
  }
  if (Array.isArray(input.mutedRules)) next.mutedRules = input.mutedRules.map(String).slice(0, 200);
  if (input.desktop !== undefined) next.desktop = Boolean(input.desktop);
  if (input.silence) {
    const silence = { ...next.silence };
    if (input.silence.until !== undefined) {
      const until = input.silence.until ? new Date(input.silence.until) : null;
      if (until && Number.isNaN(until.getTime())) throw userError('Choose when silence ends.');
      silence.until = until ? until.toISOString() : '';
    }
    if (Array.isArray(input.silence.schedules)) {
      silence.schedules = input.silence.schedules.slice(0, 10).map((entry) => {
        if (!time(entry.from) || !time(entry.to)) throw userError('Give each quiet time a start and end, like 21:00 to 07:00.');
        const days = (entry.days || []).map(Number).filter((value) => DAYS.includes(value));
        if (!days.length) throw userError('Choose the days for each quiet time.');
        return { days: [...new Set(days)].sort(), from: entry.from, to: entry.to, on: entry.on !== false };
      });
    }
    if (Array.isArray(input.silence.dates)) {
      silence.dates = input.silence.dates.slice(0, 20).map((entry) => {
        if (!day(entry.from) || !day(entry.to || entry.from)) throw userError('Choose the dates to silence.');
        const to = entry.to || entry.from;
        if (to < entry.from) throw userError('The end date is before the start date.');
        return { from: entry.from, to, note: String(entry.note || '').slice(0, 80) };
      });
    }
    next.silence = silence;
  }
  const saved = await settingsStore.findOne({ userId });
  const { _id, createdAt, updatedAt, ...fields } = next;
  if (saved) await settingsStore.update(saved._id, fields);
  else await settingsStore.insert(fields);
  return getSettings(userId);
}

// The local day of week, date and time where the shop is.
function localNow(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz(), weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((part) => [part.type, part.value])
  );
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  return { weekday, date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

// Is this person silenced right now? Returns the reason, or ''.
function silencedReason(settings, now = new Date()) {
  const silence = settings.silence || {};
  if (silence.until && new Date(silence.until) > now) return 'silenced until ' + new Date(silence.until).toLocaleString('en-US', { timeZone: tz(), month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const local = localNow(now);
  for (const range of silence.dates || []) {
    if (local.date >= range.from && local.date <= range.to) return range.note ? `silenced: ${range.note}` : 'silenced for these dates';
  }
  for (const entry of silence.schedules || []) {
    if (entry.on === false) continue;
    if (entry.from <= entry.to) {
      if (entry.days.includes(local.weekday) && local.time >= entry.from && local.time < entry.to) return 'quiet hours';
    } else {
      // Overnight, e.g. 21:00 to 07:00: the evening part belongs to the day it starts.
      const yesterday = (local.weekday + 6) % 7;
      if ((entry.days.includes(local.weekday) && local.time >= entry.from) || (entry.days.includes(yesterday) && local.time < entry.to)) return 'quiet hours';
    }
  }
  return '';
}

// ---- Sending ----
async function sendStaffEmail(to, subject, text) {
  const communications = require('./communications');
  if (process.env.NOTIFICATIONS_ENABLED !== 'true') return 'not sent (sending is off)';
  if (!communications.emailConfigured('support')) return 'not sent (email is not set up)';
  const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.SENDGRID_API_KEY.trim()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: to }] }],
      from: { email: communications.emailSender('support'), name: 'Steel Barrel back office' },
      subject,
      content: [{ type: 'text/plain', value: `${text}\n\nChange or silence these notifications in the back office under Settings > Notifications.` }],
      // Staff alerts aren't marketing and shouldn't be tracked.
      tracking_settings: { click_tracking: { enable: false }, open_tracking: { enable: false } }
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(15000)
  });
  return response.ok ? 'sent' : `failed (${response.status})`;
}

async function sendStaffText(to, text) {
  const communications = require('./communications');
  if (process.env.NOTIFICATIONS_ENABLED !== 'true') return 'not sent (sending is off)';
  await communications.sendSms(to, `Steel Barrel: ${text}`.slice(0, 320), 'transactional');
  return 'sent';
}

async function logDelivery(entry) {
  await deliveries.insert(entry);
  const all = await deliveries.list();
  if (all.length > 500) {
    all.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    for (const old of all.slice(0, all.length - 500)) await deliveries.remove(old._id);
  }
}

// Sends one notification to one person on the chosen channels, minding their silence.
// Returns whether the bell entry should be marked silenced.
async function deliver(userId, { title, body, channels, alwaysDeliver = false, ruleId = '', type = '' }, person) {
  const settings = await getSettings(userId);
  const reason = alwaysDeliver ? '' : silencedReason(settings);
  const outcomes = {};
  if (channels.email) {
    const to = settings.email || person?.email || '';
    if (reason) outcomes.email = `held (${reason})`;
    else if (!to || !auth.looksLikeEmail(to)) outcomes.email = 'not sent (no email address)';
    else outcomes.email = await sendStaffEmail(to, title, [title, body].filter(Boolean).join('\n\n')).catch((error) => `failed (${error.message})`);
  }
  if (channels.text) {
    if (reason) outcomes.text = `held (${reason})`;
    else if (!settings.phone) outcomes.text = 'not sent (no phone number)';
    else outcomes.text = await sendStaffText(settings.phone, [title, body].filter(Boolean).join(': ')).catch((error) => `failed (${error.message})`);
  }
  if (channels.email || channels.text) await logDelivery({ userId, title, ruleId, type, outcomes, silenced: reason || '' });
  return { silenced: reason, desktop: settings.desktop !== false };
}

// Called by automation.notify for the built-in alerts (tasks, mentions, messages, triggers).
// Returns per-person channel choices for the bell and whether it's silenced.
async function deliverBuiltIn(userIds, notification) {
  const type = BUILT_IN[notification.type] ? notification.type : null;
  const people = await automation().team();
  const result = {};
  for (const userId of userIds) {
    const settings = await getSettings(userId);
    const channels = type ? settings.builtIn[type] : { bell: true, email: false, text: false };
    const { silenced, desktop } = await deliver(userId, { title: notification.title, body: notification.body, channels: { ...channels, bell: false }, type: notification.type }, people.find((person) => person._id === userId));
    result[userId] = { bell: channels.bell !== false, silenced, popup: desktop && !silenced };
  }
  return result;
}

// ---- Firing rules when something happens ----
const sent = new Set();
function matches(rule, event, context) {
  if (rule.active === false || rule.event !== event) return false;
  const order = context.order;
  if (order) {
    if (event === 'order.status' && !rule.statuses.includes(order.status)) return false;
    if (rule.fulfillment && (order.fulfillmentMethod || 'pickup') !== rule.fulfillment) return false;
    if (rule.minTotal && Number(order.total || 0) < rule.minTotal) return false;
  }
  return true;
}

async function handle(event, context = {}) {
  try {
    const all = (await rules.list()).filter((rule) => matches(rule, event, context));
    if (!all.length) return;
    const described = automation().describeEvent(event === 'order.paid' ? 'order.created' : event, context);
    const key = event === 'order.paid' ? described.key.replace(/:created$/, ':paid') : described.key;
    const people = await automation().team();
    for (const rule of all) {
      // The same change only notifies once per rule (e.g. a status set twice).
      const dedupe = `${rule._id}:${key}`;
      if (sent.has(dedupe)) continue;
      sent.add(dedupe);
      if (sent.size > 5000) sent.clear();
      const title = fill(rule.title || DEFAULT_TITLES[event], described.vars).slice(0, 200);
      const body = rule.name && rule.name !== EVENTS[event].label ? `From "${rule.name}"` : '';
      for (const userId of await recipientIds(rule)) {
        const settings = await getSettings(userId);
        if (!rule.required && settings.mutedRules.includes(rule._id)) continue;
        const { silenced, desktop } = await deliver(userId, { title, body, channels: rule.channels, alwaysDeliver: rule.alwaysDeliver, ruleId: rule._id }, people.find((person) => person._id === userId));
        if (rule.channels.bell) {
          await automation().notifications.insert({ userId, read: false, type: 'rule', title, body, link: described.link, ruleId: rule._id, silenced: silenced || '', popup: desktop && !silenced });
        }
      }
    }
  } catch (error) {
    console.error(`Notifications for ${event} failed:`, error.message);
  }
}

async function deliverTest(userId, channels) {
  const person = (await automation().team()).find((entry) => entry._id === userId);
  return deliver(userId, { title: 'Test notification from Steel Barrel', body: 'Your notifications are working.', channels: { ...channels, bell: false }, alwaysDeliver: true, type: 'test' }, person);
}

async function recentDeliveries(userId, limit = 30) {
  return (await deliveries.list())
    .filter((entry) => entry.userId === userId)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, limit);
}

module.exports = {
  rules,
  EVENTS,
  BUILT_IN,
  CHANNELS,
  RECIPIENTS,
  cleanRule,
  rulesFor,
  recipientIds,
  getSettings,
  saveSettings,
  silencedReason,
  localNow,
  deliverBuiltIn,
  handle,
  deliverTest,
  recentDeliveries
};
