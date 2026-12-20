// Who can see and do what, where.
//
// A person holds roles at places: [{ place: 'company' | 'group:<id>' | 'store:<id>', role }].
// A role at a group covers every group and store inside it. The back office is
// always looking at one place (the switcher at the top); what a person may do
// there is the permissions of every role they hold at that place or above it,
// plus their extra permissions. Abilities that change things for every store
// (permissions.COMPANY_ONLY) only come from a role held for the whole company.
//
// People saved before places existed have one role and a list of territories:
// that reads as the role at each territory, or for the whole company when none.
const permissions = require('./permissions');
const places = require('./places');

const cleanRole = (value) => String(value || '').trim().slice(0, 64);

function assignmentsOf(user) {
  if (!user) return [];
  if (Array.isArray(user.assignments) && user.assignments.length) {
    return user.assignments
      .map((entry) => ({ place: String(entry?.place || ''), role: cleanRole(entry?.role) }))
      .filter((entry) => places.parseKey(entry.place) && entry.role);
  }
  const role = cleanRole(user.role);
  if (!role) return [];
  const territoryIds = Array.isArray(user.territoryIds) ? user.territoryIds : [];
  if (!territoryIds.length || role === permissions.OWNER) return [{ place: places.COMPANY, role }];
  return territoryIds.map((id) => ({ place: places.groupKey(id), role }));
}

const isCompanyOwner = (user) => assignmentsOf(user).some((entry) => entry.place === places.COMPANY && entry.role === permissions.OWNER);
const hasCompanyRole = (user) => assignmentsOf(user).some((entry) => entry.place === places.COMPANY);

// The role shown for a person in lists, and kept in user.role for older code:
// their whole-company role if they have one, otherwise their first role.
function mainRole(assignments) {
  return (assignments.find((entry) => entry.place === places.COMPANY) || assignments[0])?.role || '';
}

// Assignments that still point at a place that exists.
function liveAssignments(user, nodes) {
  return assignmentsOf(user).filter((entry) => nodes.has(entry.place));
}

function permissionsAt(user, roleList, nodes, place) {
  const covering = liveAssignments(user, nodes).filter((entry) => places.coversIn(nodes, entry.place, place));
  if (!covering.length) return [];
  const company = covering.some((entry) => entry.place === places.COMPANY);
  const granted = new Set();
  const add = (key) => {
    if (company || !permissions.COMPANY_ONLY.has(key)) granted.add(key);
  };
  for (const entry of covering) permissions.forRole(entry.role, roleList).forEach(add);
  permissions.cleanPermissions(user.extraPermissions).forEach(add);
  return [...granted];
}

// Every place a person can look at: each place they hold a role at, and everything inside it.
function visibleKeys(user, nodes) {
  const keys = new Set();
  for (const entry of liveAssignments(user, nodes)) for (const key of places.subtreeIn(nodes, entry.place)) keys.add(key);
  return keys;
}

// The place to show: the one asked for if they may see it, else their widest place.
function resolvePlace(user, nodes, requested) {
  const visible = visibleKeys(user, nodes);
  if (requested && visible.has(requested)) return requested;
  if (visible.has(places.COMPANY)) return places.COMPANY;
  return liveAssignments(user, nodes)[0]?.place || '';
}

// For lists: is a record (order, chat, task with a store) inside the place being viewed?
function inScope(scope, record) {
  if (!scope || scope.all) return true;
  return scope.storeIds.includes(places.storeOfRecord(record, scope.defaultStoreId));
}

// Does a person work anywhere near a place (at it, above it or inside it)? For who
// shows up in the team list and @mentions.
function worksNear(user, nodes, place) {
  return liveAssignments(user, nodes).some((entry) => places.coversIn(nodes, entry.place, place) || places.coversIn(nodes, place, entry.place));
}

// Checks the places and roles an editor wants to give someone. The editor can only
// hand out places they can see, and only an owner of the whole company can make
// someone an owner of the whole company.
async function cleanAssignments(input, editor, roleList) {
  const { nodes } = await places.load();
  const list = Array.isArray(input) ? input : [];
  const seen = new Set();
  const out = [];
  const visible = visibleKeys(editor, nodes);
  for (const raw of list) {
    const place = String(raw?.place || '');
    const role = cleanRole(raw?.role);
    if (!nodes.has(place)) throw Object.assign(new Error('One of those places no longer exists.'), { status: 400 });
    if (!roleList.some((entry) => entry._id === role)) throw Object.assign(new Error('Choose a role for each place.'), { status: 400 });
    if (editor && !visible.has(place)) throw Object.assign(new Error(`You can only give access to places you manage (not ${nodes.get(place).name}).`), { status: 403 });
    if (editor && role === permissions.OWNER && place === places.COMPANY && !isCompanyOwner(editor)) throw Object.assign(new Error('Only an owner of the whole company can make someone one.'), { status: 403 });
    if (seen.has(place)) continue;
    seen.add(place);
    out.push({ place, role });
  }
  if (!out.length) throw Object.assign(new Error('Give them a role at one place at least.'), { status: 400 });
  return out;
}

module.exports = { assignmentsOf, isCompanyOwner, hasCompanyRole, mainRole, liveAssignments, permissionsAt, visibleKeys, resolvePlace, inScope, worksNear, cleanAssignments };
