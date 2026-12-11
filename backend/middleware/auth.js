const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { getSettings } = require('../services/settings');
const { touchActivity } = require('../services/activity');

// Verifies the bearer token, then re-loads the user on every request so that
// blocking, banning, deactivating or deleting an account takes effect immediately,
// and so the role always comes from the database rather than from the token.
const auth = async (req, res, next) => {
  if (!process.env.JWT_SECRET) {
    return res.status(500).json({ success: false, message: 'Server authentication is not configured' });
  }

  const authorization = req.header('Authorization');
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) {
    return res.status(401).json({ success: false, message: 'No token provided' });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return res.status(401).json({ success: false, message: 'Invalid token' });
  }

  if (!decoded?.userId || !/^[a-f\d]{24}$/i.test(String(decoded.userId))) {
    return res.status(401).json({ success: false, message: 'Invalid token' });
  }

  try {
    const user = await User.findById(decoded.userId)
      .select('_id role agentId isActive isBlocked isBanned lastActiveAt')
      .lean();

    if (!user) {
      return res.status(401).json({ success: false, message: 'Account no longer exists' });
    }
    if (!user.isActive || user.isBlocked || user.isBanned) {
      return res.status(403).json({ success: false, message: 'Account is blocked' });
    }

    // Maintenance mode: only admins can use the API.
    if (user.role !== 'admin') {
      const settings = await getSettings();
      if (settings.maintenance.enabled) {
        return res.status(503).json({ success: false, code: 'maintenance', message: settings.maintenance.message });
      }
    }

    // Activity tracking (throttled) must never fail the request.
    try { await touchActivity(user); } catch { /* ignore */ }

    req.user = {
      userId: String(user._id),
      role: user.role,
      agentId: user.agentId ? String(user.agentId) : null,
    };
    return next();
  } catch (err) {
    return next(err);
  }
};

module.exports = auth;
