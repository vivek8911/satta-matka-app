// Use after `auth`. Role comes from the database (see middleware/auth.js), not from the token.
const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({ success: false, message: 'You do not have access to this resource.' });
  }
  return next();
};

module.exports = requireRole;
