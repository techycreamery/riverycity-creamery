const auth = require('./auth');
const store = require('./store');

// Back-office users. Each has a role (lib/permissions.js: Owner, Manager, Staff
// or one an owner added) and can have extra permissions on top of it.
const ROLES = ['owner', 'manager', 'staff']; // the built-in roles
const permissions = () => require('./permissions');
const access = () => require('./access');
const places = () => require('./places');

// A person's places and roles ([{ place, role }], see lib/access.js). `role` is
// kept as their main role for older code and lists.
async function checkAssignments(input, actingUser) {
  const roles = await permissions().list();
  const assignments = await access().cleanAssignments(input, actingUser, roles);
  return { assignments, role: access().mainRole(assignments), territoryIds: [] };
}

// Someone giving access can only manage people who work entirely inside the
// places they can see (an owner of the whole company can manage anyone).
async function checkManages(actingUser, user) {
  if (!actingUser || access().isCompanyOwner(actingUser)) return;
  if (access().isCompanyOwner(user)) throw Object.assign(new Error('Only an owner of the whole company can change an owner of the whole company.'), { status: 403 });
  const { nodes } = await places().load();
  const visible = access().visibleKeys(actingUser, nodes);
  const outside = access().liveAssignments(user, nodes).find((entry) => !visible.has(entry.place));
  if (outside) throw Object.assign(new Error(`${user.name || user.email} also works at ${nodes.get(outside.place).name}, which you don't manage.`), { status: 403 });
}
const users = store.collection('staff_users');

const TOKEN_SECRET = () => process.env.ADMIN_TOKEN_SECRET || 'river-city-admin-secret';
const SESSION_DAYS = 7;
const INVITE_DAYS = 7;

// The login in server/.env still works as an owner, so you can never be locked out.
const ENV_OWNER_ID = 'env-owner';
function envOwner() {
  return {
    _id: ENV_OWNER_ID,
    email: auth.normalizeEmail(process.env.ADMIN_EMAIL || 'admin@rivercitycreamery.local'),
    name: 'Owner (server login)',
    role: 'owner',
    assignments: [{ place: 'company', role: 'owner' }],
    active: true
  };
}

function publicUser(user) {
  if (!user) return null;
  const { passwordHash, inviteTokenHash, pinHash, ...rest } = user;
  return { ...rest, hasPassword: Boolean(passwordHash), hasPin: Boolean(pinHash), invitePending: Boolean(inviteTokenHash) && !passwordHash };
}

function sessionFor(user) {
  const token = auth.sign(
    { sub: user._id, email: user.email, role: user.role, kind: 'staff', issuedAt: Date.now(), expiresAt: Date.now() + SESSION_DAYS * 86400000 },
    TOKEN_SECRET()
  );
  return { token, admin: { id: user._id, email: user.email, name: user.name, role: user.role } };
}

async function login(email, password) {
  const normalized = auth.normalizeEmail(email);
  const owner = envOwner();
  if (normalized === owner.email && String(password || '') === String(process.env.ADMIN_PASSWORD || 'admin123')) {
    return sessionFor(owner);
  }
  const user = await users.findOne({ email: normalized });
  if (!user || !user.active || !auth.checkPassword(password, user.passwordHash)) return null;
  await users.update(user._id, { lastLoginAt: new Date().toISOString() });
  return sessionFor(user);
}

// Sign in with Google (single sign-on): only for people who already have a
// back-office login with that email. It never creates users.
async function googleLogin(profile) {
  const owner = envOwner();
  if (profile.email === owner.email) return sessionFor(owner);
  const user = await users.findOne({ email: profile.email });
  if (!user || !user.active) return null;
  if (user.googleId && user.googleId !== profile.googleId) return null;
  await users.update(user._id, { googleId: profile.googleId, lastLoginAt: new Date().toISOString() });
  return sessionFor(user);
}

async function fromToken(token) {
  const payload = auth.verify(token, TOKEN_SECRET());
  if (!payload || payload.kind !== 'staff') return null;
  if (payload.sub === ENV_OWNER_ID) {
    const owner = envOwner();
    return payload.email === owner.email ? owner : null;
  }
  const user = await users.get(payload.sub);
  return user && user.active ? user : null;
}

async function list() {
  const all = await users.list();
  const photos = await require('./staffPhotos').urlsByUser();
  return all.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).map((user) => ({ ...publicUser(user), photoUrl: photos[user._id] || '' }));
}

async function invite({ email, name, role, place, assignments }, actingUser) {
  const normalized = auth.normalizeEmail(email);
  if (!auth.looksLikeEmail(normalized)) throw new Error('Enter a valid email address.');
  // A list of places and roles, or one role at one place (the whole company by default).
  const access = await checkAssignments(Array.isArray(assignments) ? assignments : [{ place: place || 'company', role }], actingUser);
  if (normalized === envOwner().email) throw new Error('That email is the server login. Use a different email.');
  if (await users.findOne({ email: normalized })) throw new Error('There is already a user with that email.');
  const token = auth.newToken();
  const user = await users.insert({
    email: normalized,
    name: String(name || '').trim() || normalized,
    ...access,
    active: true,
    inviteTokenHash: auth.sha256(token),
    inviteExpiresAt: new Date(Date.now() + INVITE_DAYS * 86400000).toISOString()
  });
  return { user: publicUser(user), token };
}

// A fresh one-time link to set (or reset) a user's password.
async function newSetupLink(id) {
  const user = await users.get(id);
  if (!user) throw new Error('User not found.');
  const token = auth.newToken();
  await users.update(id, { inviteTokenHash: auth.sha256(token), inviteExpiresAt: new Date(Date.now() + INVITE_DAYS * 86400000).toISOString() });
  return { user: publicUser(user), token };
}

async function findByInvite(token) {
  if (!token) return null;
  const user = await users.findOne({ inviteTokenHash: auth.sha256(token) });
  if (!user || !user.active || new Date(user.inviteExpiresAt) < new Date()) return null;
  return user;
}

async function finishSetup(token, password) {
  const user = await findByInvite(token);
  if (!user) throw new Error('This link has expired or was already used. Ask the owner for a new one.');
  const problem = auth.passwordProblem(password);
  if (problem) throw new Error(problem);
  const updated = await users.update(user._id, {
    passwordHash: auth.hashPassword(password),
    inviteTokenHash: null,
    inviteExpiresAt: null,
    lastLoginAt: new Date().toISOString()
  });
  return sessionFor(updated);
}

// Owners of the whole company.
async function owners() {
  return (await users.list()).filter((user) => user.active && access().isCompanyOwner(user));
}

async function updateUser(id, changes, actingUser) {
  const user = await users.get(id);
  if (!user) throw new Error('User not found.');
  // People are changed only by someone who manages every place they work at;
  // owners of the whole company only by such owners.
  await checkManages(actingUser, user);
  const patch = {};
  if (changes.name !== undefined) patch.name = String(changes.name).trim() || user.name;
  // Places and roles. A plain role (older screens) means that role at their current places.
  if (changes.assignments !== undefined) Object.assign(patch, await checkAssignments(changes.assignments, actingUser));
  else if (changes.role !== undefined && changes.role !== user.role) {
    Object.assign(patch, await checkAssignments(access().assignmentsOf(user).map((entry) => ({ ...entry, role: changes.role })), actingUser));
  }
  if (changes.extraPermissions !== undefined) {
    const extras = permissions().cleanPermissions(changes.extraPermissions);
    if (actingUser && !access().isCompanyOwner(actingUser) && extras.some((key) => permissions().COMPANY_ONLY.has(key) && !(user.extraPermissions || []).includes(key))) {
      throw Object.assign(new Error('Only an owner of the whole company can give company-wide permissions.'), { status: 403 });
    }
    patch.extraPermissions = extras;
  }
  if (changes.active !== undefined) patch.active = Boolean(changes.active);
  const wasOwner = access().isCompanyOwner(user);
  const stillOwner = patch.assignments ? access().isCompanyOwner({ assignments: patch.assignments }) : wasOwner;
  const losingOwner = wasOwner && user.active && (patch.active === false || !stillOwner);
  if (losingOwner && actingUser && actingUser._id === user._id) throw new Error("You can't remove your own owner access.");
  return publicUser(await users.update(id, patch));
}

// Before deleting a place that sits right under the company: moving its people up
// would give them their role everywhere, so they have to be moved by hand.
async function checkNobodyAt(key, name) {
  const there = (await users.list()).filter((user) => access().assignmentsOf(user).some((entry) => entry.place === key));
  if (!there.length) return;
  const names = there.slice(0, 3).map((user) => user.name || user.email).join(', ') + (there.length > 3 ? ` and ${there.length - 3} more` : '');
  throw Object.assign(new Error(`${names} ${there.length === 1 ? 'works' : 'work'} at ${name}. Change where they work in Users first.`), { status: 400, userFacing: true });
}

// When a store or group is deleted, people who worked there keep their role one level up.
async function movePlace(fromKey, toKey) {
  for (const user of await users.list()) {
    const list = access().assignmentsOf(user);
    if (!list.some((entry) => entry.place === fromKey)) continue;
    const seen = new Set();
    const next = list.map((entry) => (entry.place === fromKey ? { ...entry, place: toKey } : entry)).filter((entry) => !seen.has(entry.place) && seen.add(entry.place));
    await users.update(user._id, { assignments: next, role: access().mainRole(next), territoryIds: [] });
  }
}

module.exports = { checkManages, ROLES, login, googleLogin, fromToken, list, invite, newSetupLink, findByInvite, finishSetup, updateUser, owners, publicUser, movePlace, checkNobodyAt, ENV_OWNER_ID, users };
