const auth = require('./auth');
const staffUsers = require('./staffUsers');
const permissions = require('./permissions');
const places = require('./places');
const access = require('./access');

// Roles change rarely: keep them for a few seconds instead of reading them on every request.
let cachedRoles = null;
let cachedAt = 0;
async function roleList() {
  if (!cachedRoles || Date.now() - cachedAt > 15000) {
    cachedRoles = await permissions.list();
    cachedAt = Date.now();
  }
  return cachedRoles;
}
function rolesChanged() {
  cachedRoles = null;
}

// Checks the back-office login and works out the place being looked at (the
// switcher sends it as an X-Place header, or ?place= for downloads). With
// permission keys, the person needs at least one of them at that place, e.g.
// can('orders.refund'). With none, any signed-in user may.
//
// Sets req.admin (who, and what they can do here) and req.scope: the place, its
// stores, and whether it's the whole company (see access.inScope).
function can(...keys) {
  return async (req, res, next) => {
    try {
      const user = await staffUsers.fromToken(auth.bearer(req));
      if (!user) return res.status(401).json({ error: 'Unauthorized.' });
      const list = await roleList();
      const { nodes, defaultStoreId } = await places.load();
      const place = access.resolvePlace(user, nodes, String(req.get?.('x-place') || req.query?.place || ''));
      if (!place) return res.status(403).json({ error: "You haven't been given a store yet. Ask an owner." });
      const granted = access.permissionsAt(user, list, nodes, place);
      if (keys.length && !keys.some((key) => granted.includes(key))) {
        return res.status(403).json({ error: "You don't have permission to do that here. Ask an owner." });
      }
      req.scope = { place, name: nodes.get(place)?.name || '', all: place === places.COMPANY, storeIds: places.storesUnderIn(nodes, place), defaultStoreId };
      req.admin = { id: user._id, email: user.email, name: user.name, role: user.role, roleName: permissions.roleName(user, list), permissions: granted, photoId: user.photoId || '', place, companyOwner: access.isCompanyOwner(user) };
      req.staffUser = user;
      return next();
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  };
}

// A record (order, chat, task…) the person is looking at must be in their place.
const inScope = (req, record) => access.inScope(req.scope, record);

// For routes about the whole website or company (traffic, A/B tests): only when
// looking at the whole company.
function companyView(req, res, next) {
  if (req.scope?.all) return next();
  return res.status(403).json({ error: 'This is for the whole company. Switch to "All of Steel Barrel" at the top to see it.' });
}

const allows = (req, key) => Boolean(req.admin?.permissions?.includes(key));

// Older form, by role names ('owner', 'manager'). Kept for any route not yet moved to can().
function requireAdmin(...roleNames) {
  if (!roleNames.length) return can();
  const byRole = { owner: ['users.manage'], manager: ['catalog.edit'] };
  return can(...roleNames.flatMap((role) => byRole[role] || []));
}

const actorName = (req) => req.admin?.name || req.admin?.email || 'Staff';

module.exports = { can, allows, inScope, companyView, requireAdmin, actorName, roleList, rolesChanged };
