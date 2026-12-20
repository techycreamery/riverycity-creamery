const auth = require('./auth');
const store = require('./store');

// Back-office users. Each has a role (lib/permissions.js: Owner, Manager, Staff
// or one an owner added) and can have extra permissions on top of it.
const ROLES = ['owner', 'manager', 'staff']; // the built-in roles
const permissions = () => require('./permissions');

// A role must exist; only an owner can make someone an owner.
async function checkRole(role, actingUser) {
  const roles = await permissions().list();
  if (!roles.some((entry) => entry._id === role)) throw new Error('Choose a role.');
  if (role === 'owner' && actingUser && actingUser.role !== 'owner') throw new Error('Only an owner can make someone an owner.');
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
    active: true
  };
}

function publicUser(user) {
  if (!user) return null;
  const { passwordHash, inviteTokenHash, ...rest } = user;
  return { ...rest, hasPassword: Boolean(passwordHash), invitePending: Boolean(inviteTokenHash) && !passwordHash };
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

async function invite({ email, name, role }, actingUser) {
  const normalized = auth.normalizeEmail(email);
  if (!auth.looksLikeEmail(normalized)) throw new Error('Enter a valid email address.');
  await checkRole(role, actingUser);
  if (normalized === envOwner().email) throw new Error('That email is the server login. Use a different email.');
  if (await users.findOne({ email: normalized })) throw new Error('There is already a user with that email.');
  const token = auth.newToken();
  const user = await users.insert({
    email: normalized,
    name: String(name || '').trim() || normalized,
    role,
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

async function owners() {
  return (await users.list({ role: 'owner' })).filter((user) => user.active);
}

async function updateUser(id, changes, actingUser) {
  const user = await users.get(id);
  if (!user) throw new Error('User not found.');
  // Owners are changed only by owners (someone given "manage users" can't remove them).
  if (user.role === 'owner' && actingUser && actingUser.role !== 'owner') throw new Error('Only an owner can change an owner.');
  const patch = {};
  if (changes.name !== undefined) patch.name = String(changes.name).trim() || user.name;
  if (changes.role !== undefined && changes.role !== user.role) {
    await checkRole(changes.role, actingUser);
    patch.role = changes.role;
  }
  if (changes.extraPermissions !== undefined) patch.extraPermissions = permissions().cleanPermissions(changes.extraPermissions);
  // Where they work: territory ids, or none for the whole company. Limits which
  // stores they can set prices for (lib/pricingEngine.js storesFor).
  if (changes.territoryIds !== undefined) {
    const known = (await require('./pricingEngine').listTerritories()).map((entry) => entry._id);
    patch.territoryIds = [...new Set((Array.isArray(changes.territoryIds) ? changes.territoryIds : []).map(String))].filter((id) => known.includes(id));
  }
  if (changes.active !== undefined) patch.active = Boolean(changes.active);
  const losingOwner = user.role === 'owner' && user.active && (patch.active === false || (patch.role && patch.role !== 'owner'));
  if (losingOwner && actingUser && actingUser._id === user._id) throw new Error("You can't remove your own owner access.");
  return publicUser(await users.update(id, patch));
}

module.exports = { ROLES, login, googleLogin, fromToken, list, invite, newSetupLink, findByInvite, finishSetup, updateUser, owners, publicUser, ENV_OWNER_ID, users };
