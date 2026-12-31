// What back-office users may do.
//
// A permission is one named ability ("Refund orders"). A role is a named list of
// permissions that people are given (Owner, Manager, Staff, or any role an owner
// adds). A person can also be given extra permissions on top of their role.
// Routes check permissions (can('orders.refund')), never role names.
//
// The Owner role always has every permission and can't be changed, so the shop
// can't be locked out. Manager and Staff start with exactly what they could do
// before roles were editable; their ids ('owner', 'manager', 'staff') are kept
// so older users and notification settings still point at them.
const store = require('./store');

const roles = store.collection('staff_roles');

// [key, area, label, who has it by default: 'staff' (everyone), 'manager' (managers and owners) or 'owner']
const PERMISSION_LIST = [
  ['orders.view', 'Orders', 'See orders', 'staff'],
  ['orders.manage', 'Orders', 'Take and change orders, take payments, send confirmations', 'staff'],
  ['orders.refund', 'Orders', 'Refund orders and send them to QuickBooks', 'manager'],
  ['chats.use', 'Work', 'Answer customer chats and messages', 'staff'],
  ['tasks.use', 'Work', 'See and work on tasks', 'staff'],
  ['tasks.rules', 'Work', 'Set up automatic tasks (task triggers)', 'manager'],
  ['team.groups', 'Work', 'Make and change groups', 'manager'],
  ['notifications.team', 'Work', 'Set notifications for the whole team', 'manager'],
  ['notifications.managers', 'Work', 'Get notices sent to managers', 'manager'],
  ['production.use', 'Production', 'Use the production schedule', 'staff'],
  ['production.link', 'Production', 'Link production to products', 'manager'],
  ['catalog.view', 'Production', 'See products, recipes, equipment and suppliers', 'staff'],
  ['catalog.stock', 'Production', 'Count stock', 'staff'],
  ['catalog.edit', 'Production', 'Add and change products, recipes, equipment and their photos', 'manager'],
  ['suppliers.edit', 'Production', 'Add and change suppliers', 'manager'],
  ['suppliers.order', 'Production', 'Make, send and cancel orders to suppliers', 'manager'],
  ['suppliers.passwords', 'Production', 'See supplier website passwords', 'owner'],
  ['pricing.view', 'Pricing', 'See the price list and formulas', 'manager'],
  ['pricing.local', 'Pricing', 'Set a store’s own prices (within the allowed range)', 'manager'],
  ['pricing.formulas', 'Pricing', 'Change pricing categories and their formulas, and the price at each store', 'manager'],
  ['pricing.approve', 'Pricing', 'Approve prices, including a store’s own prices outside the allowed range', 'manager'],
  ['pricing.range', 'Pricing', 'Set how far stores can move prices (the lowest and highest formulas)', 'owner'],
  ['reports.view', 'Reports', 'See sales and website traffic reports', 'manager'],
  ['experiments.manage', 'Reports', 'Run A/B tests on the website', 'manager'],
  ['customers.manage', 'Customers', 'Customers, the mailing list and subscriptions', 'manager'],
  ['marketing.manage', 'Marketing', 'Discounts, texts, campaigns and socials', 'manager'],
  ['website.manage', 'Website', 'The home page banners, the order page layout and stores', 'manager'],
  ['devices.manage', 'Settings', 'Pair and remove store tablets and kiosks, and reset staff PINs', 'manager'],
  ['territories.manage', 'Settings', 'Add territories and choose which stores are in them', 'owner'],
  ['users.manage', 'Settings', 'Add users and change their roles and permissions', 'owner'],
  ['connections.manage', 'Settings', 'Connections (QuickBooks and others)', 'owner'],
  ['site.setup', 'Settings', 'Site setup', 'owner']
];

// Abilities that change things for every store (the website, recipes, company
// pricing, settings). A role gives them only when it is held for the whole
// company, never at a group or store (see lib/access.js).
const COMPANY_ONLY = new Set([
  'tasks.rules', 'team.groups', 'notifications.team', 'production.link', 'catalog.edit', 'suppliers.edit', 'suppliers.passwords',
  'pricing.formulas', 'pricing.range', 'territories.manage', 'experiments.manage', 'customers.manage', 'marketing.manage', 'website.manage',
  'connections.manage', 'site.setup'
]);

const PERMISSIONS = PERMISSION_LIST.map(([key, area, label, defaultFor]) => ({ key, area, label, defaultFor, companyOnly: COMPANY_ONLY.has(key) }));
const KEYS = new Set(PERMISSIONS.map((permission) => permission.key));
const ALL = PERMISSIONS.map((permission) => permission.key);
const defaultsFor = (level) => PERMISSIONS.filter((permission) => level === 'manager' ? permission.defaultFor !== 'owner' : permission.defaultFor === 'staff').map((permission) => permission.key);

const OWNER = 'owner';
const BUILT_IN = [
  { _id: OWNER, name: 'Owner', description: 'Everything. Can’t be changed.', permissions: ALL, builtIn: true, locked: true, position: 1 },
  { _id: 'manager', name: 'Manager', description: 'Everything except users and settings', permissions: defaultsFor('manager'), builtIn: true, position: 2 },
  { _id: 'staff', name: 'Staff', description: 'Orders, chats, tasks, production and stock counts', permissions: defaultsFor('staff'), builtIn: true, position: 3 }
];

function userError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

const cleanPermissions = (list) => [...new Set((Array.isArray(list) ? list : []).map(String).filter((key) => KEYS.has(key)))];

// Every role, the built-in ones first (with any changes saved to them).
async function list() {
  const saved = await roles.list();
  const byId = new Map(saved.map((role) => [role._id, role]));
  const builtIn = BUILT_IN.map((role) => {
    const changed = byId.get(role._id);
    if (role.locked || !changed) return { ...role };
    return { ...role, name: changed.name || role.name, description: changed.description ?? role.description, permissions: cleanPermissions(changed.permissions) };
  });
  const custom = saved
    .filter((role) => !BUILT_IN.some((entry) => entry._id === role._id))
    .map((role) => ({ _id: role._id, name: role.name, description: role.description || '', permissions: cleanPermissions(role.permissions), builtIn: false, position: Number(role.position) || 100 }))
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  return [...builtIn, ...custom];
}

function checkName(name, existing, selfId) {
  if (!name) throw userError('Give the role a name.');
  if (name.length > 40) throw userError('Role names can be up to 40 characters.');
  const clash = existing.find((role) => role._id !== selfId && role.name.toLowerCase() === name.toLowerCase());
  if (clash) throw userError(`There's already a role called "${clash.name}".`);
}

async function create({ name, description, permissions } = {}) {
  const existing = await list();
  const clean = String(name || '').replace(/\s+/g, ' ').trim();
  checkName(clean, existing);
  const position = existing.reduce((max, role) => Math.max(max, role.position || 0), 3) + 1;
  return roles.insert({ name: clean, description: String(description || '').trim().slice(0, 160), permissions: cleanPermissions(permissions), position });
}

async function update(id, { name, description, permissions } = {}) {
  const existing = await list();
  const role = existing.find((entry) => entry._id === id);
  if (!role) throw userError('That role no longer exists.', 404);
  if (role.locked) throw userError('The Owner role always has every permission and can’t be changed.');
  const next = { name: role.name, description: role.description, permissions: role.permissions };
  if (name !== undefined) {
    next.name = String(name).replace(/\s+/g, ' ').trim();
    checkName(next.name, existing, id);
  }
  if (description !== undefined) next.description = String(description).trim().slice(0, 160);
  if (permissions !== undefined) next.permissions = cleanPermissions(permissions);
  const saved = await roles.get(id);
  if (saved) await roles.update(id, next);
  else await roles.insert({ _id: id, ...next });
  return (await list()).find((entry) => entry._id === id);
}

async function remove(id) {
  if (BUILT_IN.some((role) => role._id === id)) throw userError('Owner, Manager and Staff can’t be deleted.');
  await roles.remove(id);
}

// What one role gives: the Owner role has everything; a role that was deleted gives nothing.
function forRole(roleId, roleList) {
  if (roleId === OWNER) return [...ALL];
  return roleList.find((entry) => entry._id === roleId)?.permissions || [];
}

// Everything a person can do somewhere (any of their places), plus extras.
// For what they can do at one place, see lib/access.js permissionsAt.
function forUser(user, roleList) {
  if (!user) return [];
  const { assignmentsOf } = require('./access');
  const list = assignmentsOf(user);
  const company = list.some((assignment) => assignment.place === 'company');
  const granted = new Set();
  for (const assignment of list) {
    for (const key of forRole(assignment.role, roleList)) if (assignment.place === 'company' || !COMPANY_ONLY.has(key)) granted.add(key);
  }
  for (const key of cleanPermissions(user.extraPermissions)) if (company || !COMPANY_ONLY.has(key)) granted.add(key);
  return [...granted];
}

const roleName = (user, roleList) => roleList.find((entry) => entry._id === user?.role)?.name || 'No role';

module.exports = { PERMISSIONS, KEYS, ALL, OWNER, BUILT_IN, COMPANY_ONLY, list, create, update, remove, forRole, forUser, roleName, cleanPermissions };
