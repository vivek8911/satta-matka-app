const AuditLog = require('../models/AuditLog');

// Records an administrative action. Pass `session` so the log entry commits
// (or rolls back) together with the change it describes.
// `actor` overrides req.user (used for login events, before req.user exists).
async function recordAudit({ req, action, targetType, targetId, details, session = null, actor = null }) {
  await AuditLog.create([{
    actorId: actor?.userId || req.user.userId,
    actorRole: actor?.role || req.user.role,
    action,
    targetType,
    targetId,
    details,
    ip: req.ip,
  }], { session });
}

module.exports = { recordAudit };
