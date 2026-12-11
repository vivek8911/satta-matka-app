const User = require('../models/User');

const adminAuth = (req, res, next) => {
  if (req.user?.role !== 'admin' || !req.user?.userId) {
    return res.status(403).json({ success: false, message: 'Admin access required' });
  }

  User.findById(req.user.userId)
    .select('_id username name role isActive isBlocked isBanned')
    .then((user) => {
      if (!user || user.role !== 'admin' || !user.isActive || user.isBlocked || user.isBanned) {
        return res.status(403).json({ success: false, message: 'Active admin access required' });
      }

      req.admin = user;
      next();
    })
    .catch(() => res.status(500).json({ success: false, message: 'Unable to verify admin access' }));
};

module.exports = adminAuth;
