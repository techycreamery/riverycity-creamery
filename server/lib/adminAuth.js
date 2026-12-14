const auth = require('./auth');
const staffUsers = require('./staffUsers');

// Checks the back-office login. Optional roles limit a route, e.g. requireAdmin('owner').
function requireAdmin(...roles) {
  return async (req, res, next) => {
    try {
      const user = await staffUsers.fromToken(auth.bearer(req));
      if (!user) return res.status(401).json({ error: 'Unauthorized.' });
      if (roles.length && !roles.includes(user.role)) {
        return res.status(403).json({ error: "Your role can't do that. Ask the owner." });
      }
      req.admin = { id: user._id, email: user.email, name: user.name, role: user.role };
      return next();
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  };
}

const actorName = (req) => req.admin?.name || req.admin?.email || 'Staff';

module.exports = { requireAdmin, actorName };
