const rateLimit = require('express-rate-limit');

const limitMessage = { success: false, message: 'Too many requests. Please try again later.' };

const createLimiters = ({ windowMs, max, authMax }) => ({
  // General limit for every /api route.
  apiLimiter: rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: limitMessage,
  }),
  // Stricter limit for login/registration to slow down password guessing.
  authLimiter: rateLimit({
    windowMs,
    limit: authMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: limitMessage,
  }),
});

module.exports = { createLimiters };
