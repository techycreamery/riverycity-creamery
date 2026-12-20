const auth = require('./auth');
const staffUsers = require('./staffUsers');
const permissions = require('./permissions');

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

// Checks the back-office login. With permission keys, the person needs at least
// one of them, e.g. can('orders.refund'). With none, any signed-in user may.
function can(...keys) {
  return async (req, res, next) => {
    try {
      const user = await staffUsers.fromToken(auth.bearer(req));
      if (!user) return res.status(401).json({ error: 'Unauthorized.' });
      const list = await roleList();
      const granted = permissions.forUser(user, list);
      if (keys.length && !keys.some((key) => granted.includes(key))) {
        return res.status(403).json({ error: "You don't have permission to do that. Ask an owner." });
      }
      req.admin = { id: user._id, email: user.email, name: user.name, role: user.role, roleName: permissions.roleName(user, list), permissions: granted, photoId: user.photoId || '' };
      return next();
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  };
}

const allows = (req, key) => Boolean(req.admin?.permissions?.includes(key));

// Older form, by role names ('owner', 'manager'). Kept for any route not yet moved to can().
function requireAdmin(...roleNames) {
  if (!roleNames.length) return can();
  const byRole = { owner: ['users.manage'], manager: ['catalog.edit'] };
  return can(...roleNames.flatMap((role) => byRole[role] || []));
}

const actorName = (req) => req.admin?.name || req.admin?.email || 'Staff';

module.exports = { can, allows, requireAdmin, actorName, roleList, rolesChanged };
