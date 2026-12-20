// Team features for the back office: task triggers, notifications, team chat,
// direct messages, and discussion threads on orders and customers with @mentions.
// Mounted at /api/admin.
const express = require('express');
const store = require('../lib/store');
const automation = require('../lib/automation');
const { can, allows, actorName } = require('../lib/adminAuth');
const places = require('../lib/places');
const access = require('../lib/access');

const router = express.Router();
const messages = store.collection('team_messages');
const reads = store.collection('team_reads');

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
};
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

// ---- People ----
// The people who work at, above or inside the place being looked at.
async function teamHere(req) {
  const people = await automation.team();
  if (req.scope.all) return people;
  const { nodes } = await places.load();
  return people.filter((person) => person._id === req.admin.id || (person.places || []).some((place) => places.coversIn(nodes, place, req.scope.place) || places.coversIn(nodes, req.scope.place, place)));
}

router.get('/team', can(), handle(async (req, res) => {
  res.json({ team: await teamHere(req), groups: await automation.listGroups(), me: req.admin.id });
}));

// ---- Groups ----
async function cleanGroup(body, currentId = '') {
  const name = String(body?.name || '').trim().slice(0, 60);
  if (!name) throw fail('Give the group a name.');
  const existing = await automation.listGroups();
  if (existing.some((group) => group._id !== currentId && group.name.toLowerCase() === name.toLowerCase())) throw fail(`There's already a group called ${name}.`);
  const people = await automation.team();
  if (people.some((person) => person._id !== currentId && person.name.toLowerCase() === name.toLowerCase())) throw fail(`${name} is already a team member's name. Pick a different group name so @mentions stay clear.`);
  const ids = new Set(people.map((person) => person._id));
  const memberIds = [...new Set((Array.isArray(body?.memberIds) ? body.memberIds : []).map(String))].filter((id) => ids.has(id));
  return { name, memberIds };
}

router.get('/groups', can(), handle(async (req, res) => {
  res.json({ groups: await automation.listGroups() });
}));

router.post('/groups', can('team.groups'), handle(async (req, res) => {
  const group = await automation.groups.insert({ ...(await cleanGroup(req.body)), createdBy: actorName(req) });
  res.status(201).json({ group });
}));

router.patch('/groups/:id', can('team.groups'), handle(async (req, res) => {
  const current = await automation.groups.get(req.params.id);
  if (!current) throw fail('Group not found.', 404);
  const fields = await cleanGroup({ name: current.name, memberIds: current.memberIds, ...req.body }, current._id);
  const group = await automation.groups.update(current._id, fields);
  // Keep the name shown on its tasks in step.
  if (fields.name !== current.name) {
    const tasks = store.collection('tasks');
    for (const task of (await tasks.list()).filter((entry) => entry.groupId === current._id)) await tasks.update(task._id, { groupName: fields.name });
  }
  res.json({ group });
}));

router.delete('/groups/:id', can('team.groups'), handle(async (req, res) => {
  const current = await automation.groups.get(req.params.id);
  if (!current) throw fail('Group not found.', 404);
  const rulesUsing = (await automation.listRules()).filter((rule) => rule.assigneeId === `${automation.GROUP_PREFIX}${current._id}`);
  if (rulesUsing.length) throw fail(`Triggers assign tasks to this group (${rulesUsing.map((rule) => rule.name).join(', ')}). Change those first.`);
  // Open tasks for the group go back to "anyone".
  const tasks = store.collection('tasks');
  for (const task of (await tasks.list()).filter((entry) => entry.groupId === current._id && automation.taskIsOpen(entry))) {
    await tasks.update(task._id, { groupId: '', groupName: '' });
  }
  await automation.groups.remove(current._id);
  res.json({ ok: true });
}));

// ---- Task triggers ----
router.get('/task-rules', can('tasks.use'), handle(async (req, res) => {
  const { STATUSES, STATUS_LABELS } = require('../lib/orders');
  res.json({
    rules: await automation.listRules(),
    events: Object.entries(automation.EVENTS).map(([id, event]) => ({ id, ...event })),
    orderStatuses: STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] }))
  });
}));

router.post('/task-rules', can('tasks.rules'), handle(async (req, res) => {
  const rule = automation.cleanRule(req.body || {});
  res.status(201).json({ rule: await automation.rules.insert({ ...rule, createdBy: actorName(req) }) });
}));

router.patch('/task-rules/:id', can('tasks.rules'), handle(async (req, res) => {
  const current = await automation.rules.get(req.params.id);
  if (!current) throw fail('Trigger not found.', 404);
  const rule = automation.cleanRule({ ...current, ...req.body });
  res.json({ rule: await automation.rules.update(req.params.id, { ...rule, updatedBy: actorName(req) }) });
}));

router.delete('/task-rules/:id', can('tasks.rules'), handle(async (req, res) => {
  await automation.rules.remove(req.params.id);
  res.json({ ok: true });
}));

// ---- Notifications (only your own) ----
router.get('/notifications', can(), handle(async (req, res) => {
  res.json(await automation.listNotifications(req.admin.id));
}));

router.post('/notifications/read', can(), handle(async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : null;
  res.json({ marked: await automation.markRead(req.admin.id, ids) });
}));

// ---- Notification settings and rules ----
const notificationRules = require('../lib/notificationRules');
const isManager = (req) => allows(req, 'notifications.team');

async function notificationOverview(req) {
  const settings = await notificationRules.getSettings(req.admin.id);
  const { STATUSES, STATUS_LABELS } = require('../lib/orders');
  const team = await automation.team();
  const me = team.find((person) => person._id === req.admin.id);
  return {
    settings,
    loginEmail: me?.email || req.admin.email || '',
    silencedNow: notificationRules.silencedReason(settings),
    rules: (await notificationRules.rulesFor(req.admin.id, isManager(req))).map((rule) => ({
      ...rule,
      mine: rule.scope === 'personal',
      muted: settings.mutedRules.includes(rule._id)
    })),
    events: notificationRules.EVENTS,
    builtIn: notificationRules.BUILT_IN,
    statuses: STATUSES.map((status) => ({ value: status, label: STATUS_LABELS[status] || status })),
    canManage: isManager(req),
    team,
    groups: await automation.listGroups(),
    deliveries: await notificationRules.recentDeliveries(req.admin.id),
    sendingOn: process.env.NOTIFICATIONS_ENABLED === 'true'
  };
}

router.get('/notification-settings', can(), handle(async (req, res) => {
  res.json(await notificationOverview(req));
}));

router.patch('/notification-settings', can(), handle(async (req, res) => {
  await notificationRules.saveSettings(req.admin.id, req.body || {});
  res.json(await notificationOverview(req));
}));

// Turn a team notification off just for me (not allowed if it's required).
router.post('/notification-rules/:id/mute', can(), handle(async (req, res) => {
  const rule = await notificationRules.rules.get(req.params.id);
  if (!rule) throw fail('Notification not found.', 404);
  if (rule.required && req.body?.muted) throw fail('This notification is required by an owner or manager, so it can’t be turned off.', 403);
  const settings = await notificationRules.getSettings(req.admin.id);
  const muted = new Set(settings.mutedRules);
  if (req.body?.muted) muted.add(rule._id);
  else muted.delete(rule._id);
  await notificationRules.saveSettings(req.admin.id, { mutedRules: [...muted] });
  res.json(await notificationOverview(req));
}));

async function editableRule(req) {
  const rule = await notificationRules.rules.get(req.params.id);
  if (!rule) throw fail('Notification not found.', 404);
  if (rule.scope === 'personal' ? rule.ownerId !== req.admin.id : !isManager(req)) throw fail('You can’t change this notification.', 403);
  return rule;
}

router.post('/notification-rules', can(), handle(async (req, res) => {
  const fields = await notificationRules.cleanRule(req.body || {}, { me: req.admin.id, canManage: isManager(req) });
  await notificationRules.rules.insert({ ...fields, createdBy: actorName(req), createdById: req.admin.id });
  res.status(201).json(await notificationOverview(req));
}));

router.patch('/notification-rules/:id', can(), handle(async (req, res) => {
  const rule = await editableRule(req);
  const fields = await notificationRules.cleanRule(req.body || {}, { me: req.admin.id, canManage: isManager(req), existing: rule });
  await notificationRules.rules.update(rule._id, fields);
  res.json(await notificationOverview(req));
}));

router.delete('/notification-rules/:id', can(), handle(async (req, res) => {
  const rule = await editableRule(req);
  await notificationRules.rules.remove(rule._id);
  res.json(await notificationOverview(req));
}));

// Sends a test to yourself on the chosen channels (respects your silence settings unless told not to).
router.post('/notification-settings/test', can(), handle(async (req, res) => {
  const channels = { bell: true, email: Boolean(req.body?.email), text: Boolean(req.body?.text) };
  await automation.notifications.insert({ userId: req.admin.id, read: false, type: 'rule', title: 'Test notification', body: 'Your notifications are working.', link: { tab: 'Notifications' } });
  const before = await notificationRules.recentDeliveries(req.admin.id, 1);
  if (channels.email || channels.text) {
    await notificationRules.deliverTest(req.admin.id, channels);
  }
  const after = await notificationRules.recentDeliveries(req.admin.id, 1);
  res.json({ result: after[0] && after[0]._id !== before[0]?._id ? after[0].outcomes : { bell: 'added' } });
}));

// ---- Team chat ----
// Threads: "team" (everyone), "place:store:<id>" / "place:group:<id>" (a room for
// a store or a group of stores), "dm:<idA>:<idB>" (two people, ids sorted),
// "order:<orderId>" and "customer:<email>" (discussion on that record).
function dmThread(a, b) {
  return `dm:${[a, b].sort().join(':')}`;
}

// myGroups: ids of the groups you're in. Group rooms are for members only.
// where: { user, nodes } — a store or group room is for people who work there,
// above it or inside it.
function checkThread(thread, me, myGroups = [], where = null) {
  if (thread === 'team') return { kind: 'team' };
  const room = /^place:((?:store|group):[\w-]{1,64})$/.exec(thread);
  if (room) {
    if (!where || !where.nodes.has(room[1]) || !access.worksNear(where.user, where.nodes, room[1])) throw fail("That room isn't for your store.", 403);
    return { kind: 'place', place: room[1] };
  }
  const group = /^group:([\w-]{1,64})$/.exec(thread);
  if (group) {
    if (!myGroups.includes(group[1])) throw fail("You're not in that group.", 403);
    return { kind: 'group', groupId: group[1] };
  }
  let match = /^dm:([\w-]{1,64}):([\w-]{1,64})$/.exec(thread);
  if (match) {
    if (![match[1], match[2]].includes(me)) throw fail("That conversation isn't yours.", 403);
    return { kind: 'dm', other: match[1] === me ? match[2] : match[1] };
  }
  match = /^order:([\w-]{1,64})$/.exec(thread);
  if (match) return { kind: 'order', orderId: match[1] };
  // Customers are keyed by email, or "phone:<10 digits>" when they have no email.
  match = /^customer:((?:phone:\d{10})|[^\s:]{3,160})$/.exec(thread);
  if (match) return { kind: 'customer', email: match[1].toLowerCase() };
  throw fail('Unknown conversation.');
}

async function whereFor(req) {
  return { user: req.staffUser, nodes: (await places.load()).nodes };
}

async function lastRead(userId) {
  const mine = (await reads.list()).filter((entry) => entry.userId === userId);
  return Object.fromEntries(mine.map((entry) => [entry.thread, entry]));
}

async function threadTitle(thread, info, people) {
  if (info.kind === 'team') return 'Team';
  if (info.kind === 'place') return (await places.name(info.place)) || 'Store';
  if (info.kind === 'group') return (await automation.getGroup(info.groupId))?.name || 'Group';
  if (info.kind === 'dm') return people.find((person) => person._id === info.other)?.name || 'Direct message';
  if (info.kind === 'order') {
    const orders = require('../lib/orders');
    const order = await orders.get(info.orderId);
    return order ? `Order #${orders.reference(order)}` : 'Order';
  }
  if (info.email.startsWith('phone:')) return `Customer ${info.email.slice(6).replace(/(\d{3})(\d{3})(\d{4})/, '($1) $2-$3')}`;
  return info.email;
}

// The conversations you can see, with unread counts.
router.get('/team/threads', can(), handle(async (req, res) => {
  const me = req.admin.id;
  const [all, people, readMap, mine, loaded] = await Promise.all([messages.list(), teamHere(req), lastRead(me), automation.groupsFor(me), places.load()]);
  const myGroups = mine.map((group) => group._id);
  const where = { user: req.staffUser, nodes: loaded.nodes };
  // Rooms for the place being looked at, the places inside it and the groups above it.
  const rooms = [...places.subtreeIn(loaded.nodes, req.scope.place), ...places.ancestorsIn(loaded.nodes, req.scope.place)]
    .filter((key) => key !== places.COMPANY && access.worksNear(req.staffUser, loaded.nodes, key));
  const showRoom = new Set(rooms.map((key) => `place:${key}`));
  const byThread = new Map();
  for (const message of all) {
    let info;
    try {
      info = checkThread(message.thread, me, myGroups, where);
    } catch {
      continue;
    }
    if (info.kind === 'place' && !showRoom.has(message.thread)) continue;
    // Record threads only show up for you once you've posted or been mentioned.
    const involved = info.kind === 'team' || info.kind === 'place' || info.kind === 'group' || info.kind === 'dm' || message.authorId === me || (message.mentions || []).includes(me);
    const entry = byThread.get(message.thread) || { thread: message.thread, kind: info.kind, info, last: null, unread: 0, involved: false };
    entry.involved = entry.involved || involved;
    if (!entry.last || String(message.createdAt) > String(entry.last.createdAt)) entry.last = message;
    const seen = readMap[message.thread]?.at || '';
    if (message.authorId !== me && String(message.createdAt) > seen) entry.unread += 1;
    byThread.set(message.thread, entry);
  }
  // Team, your groups and a DM with each person always appear, even before anyone writes.
  if (!byThread.has('team')) byThread.set('team', { thread: 'team', kind: 'team', info: { kind: 'team' }, last: null, unread: 0, involved: true });
  // Store and group rooms only once there's more than one store.
  if (loaded.storeList.length > 1) {
    for (const key of rooms) {
      const thread = `place:${key}`;
      if (!byThread.has(thread)) byThread.set(thread, { thread, kind: 'place', info: { kind: 'place', place: key }, last: null, unread: 0, involved: true });
    }
  }
  for (const group of mine) {
    const thread = `group:${group._id}`;
    if (!byThread.has(thread)) byThread.set(thread, { thread, kind: 'group', info: { kind: 'group', groupId: group._id }, last: null, unread: 0, involved: true });
  }
  for (const person of people.filter((entry) => entry._id !== me)) {
    const thread = dmThread(me, person._id);
    if (!byThread.has(thread)) byThread.set(thread, { thread, kind: 'dm', info: { kind: 'dm', other: person._id }, last: null, unread: 0, involved: true });
  }
  const threads = [];
  for (const entry of byThread.values()) {
    if (!entry.involved) continue;
    threads.push({
      thread: entry.thread,
      kind: entry.kind,
      title: await threadTitle(entry.thread, entry.info, people),
      orderId: entry.info.orderId || '',
      groupId: entry.info.groupId || '',
      place: entry.info.place || '',
      customerEmail: entry.info.email || '',
      unread: entry.unread,
      last: entry.last ? { text: entry.last.text, authorName: entry.last.authorName, createdAt: entry.last.createdAt } : null
    });
  }
  const rank = { team: 0, place: 1, group: 2, dm: 3, order: 4, customer: 4 };
  threads.sort((a, b) => rank[a.kind] - rank[b.kind] || String(b.last?.createdAt || '').localeCompare(String(a.last?.createdAt || '')) || a.title.localeCompare(b.title));
  res.json({ threads, unread: threads.reduce((sum, thread) => sum + thread.unread, 0) });
}));

router.get('/team/messages', can(), handle(async (req, res) => {
  const thread = String(req.query.thread || '');
  checkThread(thread, req.admin.id, (await automation.groupsFor(req.admin.id)).map((group) => group._id), await whereFor(req));
  const list = (await messages.list()).filter((message) => message.thread === thread);
  list.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  res.json({ messages: list.slice(-300) });
}));

router.post('/team/messages', can(), handle(async (req, res) => {
  const me = req.admin.id;
  const thread = String(req.body?.thread || '');
  const where = await whereFor(req);
  const info = checkThread(thread, me, (await automation.groupsFor(me)).map((group) => group._id), where);
  const text = String(req.body?.text || '').trim().slice(0, 4000);
  if (!text) throw fail('Write a message first.');
  const [people, allGroups] = await Promise.all([automation.team(), automation.listGroups()]);
  if (info.kind === 'dm' && !people.some((person) => person._id === info.other)) throw fail('That team member was not found.');
  // Only real team members (or groups, as "group:<id>") named in the text count as mentions.
  const asked = [...new Set((Array.isArray(req.body?.mentions) ? req.body.mentions : []).map(String))];
  const mentions = asked.filter((id) => {
    const person = people.find((entry) => entry._id === id);
    return person && text.includes(`@${person.name}`);
  });
  const groupMentions = asked.filter((id) => {
    const group = id.startsWith(automation.GROUP_PREFIX) && allGroups.find((entry) => entry._id === id.slice(automation.GROUP_PREFIX.length));
    return group && text.includes(`@${group.name}`);
  });
  // In a private conversation, only people who can read it can be tagged.
  if (info.kind === 'dm') {
    mentions.splice(0, mentions.length, ...mentions.filter((id) => id === info.other));
    groupMentions.length = 0;
  }
  // In a store or group room, only people who work there (or above/inside it).
  if (info.kind === 'place') {
    const near = new Set(people.filter((person) => (person.places || []).some((place) => places.coversIn(where.nodes, place, info.place) || places.coversIn(where.nodes, info.place, place))).map((person) => person._id));
    mentions.splice(0, mentions.length, ...mentions.filter((id) => near.has(id)));
  }
  if (info.kind === 'group') {
    const members = allGroups.find((group) => group._id === info.groupId)?.memberIds || [];
    mentions.splice(0, mentions.length, ...mentions.filter((id) => members.includes(id)));
    groupMentions.splice(0, groupMentions.length, ...groupMentions.filter((id) => id === `${automation.GROUP_PREFIX}${info.groupId}`));
  }
  const message = await messages.insert({ thread, text, mentions: [...mentions, ...groupMentions], authorId: me, authorName: actorName(req) });
  await markThreadRead(me, thread);

  const title = await threadTitle(thread, info, people);
  const link = info.kind === 'order'
    ? { tab: 'Orders', orderId: info.orderId }
    : info.kind === 'customer'
      ? { tab: 'Customers', customerEmail: info.email }
      : { tab: 'Team Chat', thread };
  const preview = text.length > 140 ? `${text.slice(0, 140)}...` : text;
  // Tagging a group tells everyone in it.
  for (const id of groupMentions) {
    const group = allGroups.find((entry) => `${automation.GROUP_PREFIX}${entry._id}` === id);
    const members = group.memberIds.filter((member) => !mentions.includes(member));
    if (members.length) {
      await automation.notify(members, { type: 'mention', title: `${actorName(req)} mentioned ${group.name}${info.kind === 'dm' ? '' : ` in ${title}`}`, body: preview, link, fromId: me, fromName: actorName(req) });
    }
  }
  if (mentions.length) {
    await automation.notify(mentions, { type: 'mention', title: `${actorName(req)} mentioned you${info.kind === 'dm' ? '' : ` in ${title}`}`, body: preview, link, fromId: me, fromName: actorName(req) });
  }
  if (info.kind === 'dm' && !mentions.includes(info.other)) {
    await automation.notify([info.other], { type: 'message', title: `Message from ${actorName(req)}`, body: preview, link, fromId: me, fromName: actorName(req) });
  }
  res.status(201).json({ message });
}));

async function markThreadRead(userId, thread) {
  const existing = (await reads.list()).find((entry) => entry.userId === userId && entry.thread === thread);
  const at = new Date().toISOString();
  if (existing) await reads.update(existing._id, { at });
  else await reads.insert({ userId, thread, at });
}

router.post('/team/read', can(), handle(async (req, res) => {
  const thread = String(req.body?.thread || '');
  checkThread(thread, req.admin.id, (await automation.groupsFor(req.admin.id)).map((group) => group._id), await whereFor(req));
  await markThreadRead(req.admin.id, thread);
  res.json({ ok: true });
}));

module.exports = router;
module.exports.dmThread = dmThread;
