// Task triggers ("rules") and staff notifications.
//
// A rule listens for an event (an order is placed, an order reaches a status, an
// item runs out, a customer starts a chat) and can create a task and/or notify
// people. Events are fired with fire(event, context); a failing rule never breaks
// the order or save that fired it.
const store = require('./store');

const rules = store.collection('task_rules');
const meta = store.collection('task_rules_meta');
const notifications = store.collection('notifications');

const TASK_STATUSES = ['Open', 'In Progress', 'Complete'];
// Older tasks were saved as "Done".
const normalizeTaskStatus = (status) => (status === 'Done' ? 'Complete' : TASK_STATUSES.includes(status) ? status : 'Open');
const taskIsOpen = (task) => normalizeTaskStatus(task.status) !== 'Complete';

const EVENTS = {
  'order.created': { label: 'An order is placed', vars: ['order', 'customer', 'total', 'pickup'] },
  'order.status': { label: 'An order moves to a status', vars: ['order', 'customer', 'status', 'total'] },
  'stock.low': { label: 'An item runs low (at or under its Low at level)', vars: ['item', 'action', 'onHand', 'unit', 'toFill', 'fillTo', 'supplier'] },
  'stock.out': { label: 'An item runs out (on hand hits 0, no Low at level set)', vars: ['item', 'action', 'unit', 'supplier'] },
  'chat.created': { label: 'A customer starts a support chat', vars: ['customer', 'message', 'order'] }
};
const NOTIFY = ['assignee', 'managers', 'team', 'none'];

const LOW_RULE = {
  name: 'Order or make more when stock runs low',
  event: 'stock.low',
  enabled: true,
  createTask: true,
  title: '{action} {item}',
  notes: '{item} is low: {onHand} {unit} on hand. Get {toFill} more to fill it back to {fillTo}.\n{supplier}',
  assigneeId: '',
  dueInDays: 0,
  notify: 'managers'
};

const DEFAULT_RULES = [
  LOW_RULE,
  {
    name: 'Reorder when something runs out',
    event: 'stock.out',
    enabled: true,
    createTask: true,
    title: '{action} {item}',
    notes: '{item} is out (0 {unit} on hand).\n{supplier}',
    assigneeId: '',
    dueInDays: 0,
    notify: 'managers'
  }
];

const directory = () => require('./staffUsers');

async function team() {
  const users = (await directory().list()).filter((user) => user.active !== false);
  const permissions = require('./permissions');
  const roles = await permissions.list();
  const photos = await require('./staffPhotos').urlsByUser();
  return users.map((user) => ({
    _id: user._id,
    name: user.name || user.email,
    email: user.email,
    role: user.role,
    roleName: permissions.roleName(user, roles),
    photoUrl: photos[user._id] || '',
    permissions: permissions.forUser(user, roles),
    // The places they work at (lib/access.js), for who shows up where.
    places: require('./access').assignmentsOf(user).map((entry) => entry.place)
  }));
}

// ---- Groups: named sets of team members (e.g. "Kitchen", "Delivery") ----
// A task or trigger can be assigned to "group:<id>"; anyone in it can grab it.
const groups = store.collection('staff_groups');
const GROUP_PREFIX = 'group:';

async function listGroups() {
  const people = await team();
  const active = new Set(people.map((person) => person._id));
  const list = await groups.list();
  return list
    .map((group) => ({ _id: group._id, name: group.name, memberIds: (group.memberIds || []).filter((id) => active.has(id)) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function getGroup(id) {
  return (await listGroups()).find((group) => group._id === id) || null;
}

async function groupsFor(userId) {
  return (await listGroups()).filter((group) => group.memberIds.includes(userId));
}

// Turns an assignee value ("<userId>", "group:<id>" or "") into task fields.
async function resolveAssignee(value) {
  const id = String(value || '');
  if (!id) return { assigneeId: '', assigneeName: '', groupId: '', groupName: '' };
  if (id.startsWith(GROUP_PREFIX)) {
    const group = await getGroup(id.slice(GROUP_PREFIX.length));
    if (!group) return null;
    return { assigneeId: '', assigneeName: '', groupId: group._id, groupName: group.name };
  }
  const person = (await team()).find((entry) => entry._id === id);
  if (!person) return null;
  return { assigneeId: person._id, assigneeName: person.name };
}

async function ensureDefaults() {
  if (!(await meta.get('seeded'))) {
    const existing = await rules.list();
    if (!existing.length) {
      for (const rule of DEFAULT_RULES) await rules.insert({ ...rule, createdBy: 'Built in' });
    }
    await meta.insert({ _id: 'seeded', at: new Date().toISOString() });
    await meta.insert({ _id: 'seeded-low', at: new Date().toISOString() });
  }
  // Added later: the low-stock rule, once, for places set up before it existed.
  if (!(await meta.get('seeded-low'))) {
    const existing = await rules.list();
    if (!existing.some((rule) => rule.event === 'stock.low')) await rules.insert({ ...LOW_RULE, createdBy: 'Built in' });
    await meta.insert({ _id: 'seeded-low', at: new Date().toISOString() });
  }
}

async function listRules() {
  await ensureDefaults();
  const list = await rules.list();
  return list.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

function cleanRule(input) {
  const event = String(input.event || '');
  if (!EVENTS[event]) throw Object.assign(new Error('Choose what triggers it.'), { status: 400 });
  const rule = {
    name: String(input.name || '').trim().slice(0, 120) || EVENTS[event].label,
    event,
    enabled: input.enabled !== false,
    createTask: input.createTask !== false,
    title: String(input.title || '').trim().slice(0, 200),
    notes: String(input.notes || '').slice(0, 2000),
    assigneeId: String(input.assigneeId || '').slice(0, 64),
    dueInDays: Math.max(0, Math.min(60, Math.round(Number(input.dueInDays) || 0))),
    notify: NOTIFY.includes(input.notify) ? input.notify : 'assignee',
    status: '',
    fulfillment: ['', 'pickup', 'delivery'].includes(input.fulfillment) ? input.fulfillment : ''
  };
  if (event === 'order.status') {
    const { STATUSES } = require('./orders');
    if (!STATUSES.includes(input.status)) throw Object.assign(new Error('Choose which status triggers it.'), { status: 400 });
    rule.status = input.status;
  }
  if (rule.createTask && !rule.title) throw Object.assign(new Error('Give the task a title.'), { status: 400 });
  if (!rule.createTask && rule.notify === 'none') throw Object.assign(new Error('Have it create a task, notify someone, or both.'), { status: 400 });
  return rule;
}

const fill = (template, vars) => String(template || '').replace(/\{(\w+)\}/g, (match, key) => (vars[key] == null ? match : String(vars[key]))).trim();

function todayPlus(days) {
  const { now } = require('./launch');
  const date = new Date(now().getTime() + days * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

// Who a notification goes to. place: the store (or group) it's about; then
// "managers" and "everyone" mean the people who work there or above it (a
// Denver manager doesn't hear about Missoula's low stock).
async function recipients(mode, assigneeId, place = '') {
  if (mode === 'none') return [];
  let people = await team();
  if (place) {
    const places = require('./places');
    const { nodes } = await places.load();
    if (nodes.has(place)) people = people.filter((person) => (person.places || []).some((key) => places.coversIn(nodes, key, place)));
  }
  if (mode === 'assignee') {
    if (assigneeId && assigneeId.startsWith(GROUP_PREFIX)) {
      const group = await getGroup(assigneeId.slice(GROUP_PREFIX.length));
      if (group && group.memberIds.length) return group.memberIds;
    } else if (assigneeId) return [assigneeId];
    mode = 'managers';
  }
  // "Managers": everyone whose role (or extras) includes "Get notices sent to managers".
  if (mode === 'managers') return people.filter((person) => person.permissions.includes('notifications.managers')).map((person) => person._id);
  return people.map((person) => person._id);
}

async function notify(userIds, notification) {
  const unique = [...new Set(userIds.filter(Boolean))].filter((id) => id !== notification.fromId);
  // Each person's settings decide bell/email/text, and whether they're silenced right now.
  let choices = {};
  try {
    choices = await require('./notificationRules').deliverBuiltIn(unique, notification);
  } catch (error) {
    console.error('Notification delivery failed:', error.message);
  }
  const saved = [];
  for (const userId of unique) {
    if (choices[userId]?.bell === false) continue;
    saved.push(await notifications.insert({ userId, read: false, type: 'info', link: null, body: '', ...notification, silenced: choices[userId]?.silenced || '', popup: choices[userId]?.popup !== false }));
  }
  return saved;
}

async function listNotifications(userId, limit = 50) {
  const mine = (await notifications.list()).filter((entry) => entry.userId === userId);
  mine.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return { notifications: mine.slice(0, limit), unread: mine.filter((entry) => !entry.read).length };
}

async function markRead(userId, ids) {
  const all = (await notifications.list()).filter((entry) => entry.userId === userId && !entry.read && (!ids || ids.includes(entry._id)));
  for (const entry of all) await notifications.update(entry._id, { read: true });
  return all.length;
}

// Builds the variables and a dedupe key for an event.
function describeEvent(event, context) {
  if (event === 'stock.out' || event === 'stock.low') {
    const { item, supplier, low = {} } = context;
    const unitOf = item.lineId ? 'each' : item.type === 'product' ? item.yieldUnit : item.type === 'sellable' ? 'each' : item.unit;
    const made = context.made ?? (item.type === 'product' || (item.type === 'sellable' && Boolean(item.recipeId || (item.components || []).length)));
    const amount = (value) => (value == null ? '' : String(Math.round(value * 100) / 100));
    const supplierLines = supplier
      ? [context.draft ? `Added to the draft order for ${supplier.name} (Inventory > Supplier orders).` : '', `Supplier: ${supplier.name}`, supplier.accountNumber && `Account: ${supplier.accountNumber}`, supplier.contact && `Contact: ${supplier.contact}`, supplier.phone && `Phone: ${supplier.phone}`, supplier.email && `Email: ${supplier.email}`, supplier.website && `Website: ${supplier.website}`].filter(Boolean).join('\n')
      : item.supplier
        ? `Supplier: ${item.supplier}`
        : item.type === 'product'
          ? 'This is something we make: schedule a batch.'
          : '';
    return {
      key: `stock:${item._id}${item.lineId ? `:${item.lineId}` : ''}`,
      vars: { item: item.name, action: made ? 'Make more' : 'Order more', unit: unitOf, onHand: amount(low.onHand ?? item.onHand), toFill: amount(low.toFill), fillTo: amount(low.fillTo), supplier: supplierLines },
      link: { tab: item.type === 'sellable' ? 'Products' : 'Recipes', itemId: item._id },
      extra: { catalogItemId: item._id, catalogLineId: item.lineId || '' }
    };
  }
  if (event === 'chat.created') {
    const { chat } = context;
    return {
      key: `chat:${chat._id}`,
      vars: { customer: chat.email || chat.phone || 'A customer', message: chat.lastCustomerMessage || '', order: chat.reference ? `#${chat.reference}` : '' },
      link: { tab: 'Chats', chatId: chat._id },
      extra: { orderId: chat.orderId || '', orderRef: chat.reference || '' }
    };
  }
  const { order } = context;
  const { reference, STATUS_LABELS } = require('./orders');
  const ref = reference(order);
  const customer = [order.customer?.firstName, order.customer?.lastName].filter(Boolean).join(' ') || order.customer?.email || 'Customer';
  return {
    key: event === 'order.status' ? `order:${order._id}:${order.status}` : `order:${order._id}:created`,
    vars: {
      order: `#${ref}`,
      customer,
      status: STATUS_LABELS[order.status] || order.status || '',
      total: `$${Number(order.total || 0).toFixed(2)}`,
      pickup: order.pickupTime || order.deliveryWindow?.label || ''
    },
    link: { tab: 'Orders', orderId: String(order._id) },
    extra: { orderId: String(order._id), orderRef: ref }
  };
}

function matches(rule, event, context) {
  if (!rule.enabled || rule.event !== event) return false;
  if (event === 'order.status' && rule.status !== context.order?.status) return false;
  if (rule.fulfillment && context.order && (context.order.fulfillmentMethod || 'pickup') !== rule.fulfillment) return false;
  return true;
}

// The store an event is about, as a place key ("store:<id>"), or ''.
async function placeOf(event, context) {
  const places = require('./places');
  const { defaultStoreId } = await places.load();
  if (context.storeId) return places.storeKey(context.storeId);
  if (context.order) return places.storeKey(places.storeOfRecord(context.order, defaultStoreId));
  if (context.chat) return places.storeKey(places.storeOfRecord(context.chat, defaultStoreId));
  return '';
}

// Runs every rule that matches. Returns the tasks it created.
async function fire(event, context = {}) {
  // Outside services (API connections, QuickBooks) hear about it too.
  require('./connections').dispatch(event, context);
  // And anyone who set up a notification for it.
  const notificationRules = require('./notificationRules');
  await notificationRules.handle(event, context);
  if (event === 'order.created' && ['paid', 'succeeded'].includes(context.order?.paymentStatus)) await notificationRules.handle('order.paid', context);
  const created = [];
  try {
    const list = await listRules();
    const tasks = store.collection('tasks');
    const place = await placeOf(event, context);
    // Stock at a store other than home gets its own task (home keeps the keys it always had).
    const storeSuffix = context.storeId && context.storeId !== (await require('./storeStock').homeStoreId()) ? `@${place}` : '';
    for (const rule of list.filter((entry) => matches(entry, event, context))) {
      const { key, vars, link, extra } = describeEvent(event, context);
      // The same thing running low at two stores is two tasks.
      const triggerKey = `${rule._id}:${key}${storeSuffix}`;
      let task = null;
      if (rule.createTask) {
        const open = (await tasks.list()).find((entry) => entry.triggerKey === triggerKey && taskIsOpen(entry));
        if (open) continue; // already waiting on the same thing
        const assignee = (await resolveAssignee(rule.assigneeId)) || (await resolveAssignee(''));
        task = await tasks.insert({
          title: fill(rule.title, vars).slice(0, 200),
          notes: fill(rule.notes, vars).slice(0, 2000),
          dueDate: todayPlus(rule.dueInDays || 0),
          status: 'Open',
          ...assignee,
          orderId: '',
          orderRef: '',
          ...extra,
          triggerKey,
          ...(place ? { place } : {}),
          ruleId: rule._id,
          createdBy: `Trigger: ${rule.name}`
        });
        created.push(task);
      }
      const to = await recipients(rule.notify, rule.assigneeId, place);
      if (to.length) {
        await notify(to, {
          type: task ? 'task' : 'trigger',
          title: task ? `New task: ${task.title}` : fill(rule.title, vars) || rule.name,
          body: task ? `From "${rule.name}"` : fill(rule.notes, vars),
          link: task ? { tab: 'Tasks', taskId: task._id } : link,
          fromName: rule.name
        });
      }
    }
  } catch (error) {
    console.error(`Task trigger for ${event} failed:`, error.message);
  }
  return created;
}

module.exports = {
  groups,
  GROUP_PREFIX,
  listGroups,
  getGroup,
  groupsFor,
  resolveAssignee,
  EVENTS,
  NOTIFY,
  TASK_STATUSES,
  normalizeTaskStatus,
  taskIsOpen,
  rules,
  listRules,
  cleanRule,
  fire,
  describeEvent,
  notifications,
  notify,
  recipients,
  listNotifications,
  markRead,
  team
};
