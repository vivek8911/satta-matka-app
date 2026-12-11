const { validationResult } = require('express-validator');

// Runs after express-validator chains; returns 400 with field-level messages (never the raw value).
const validate = (req, res, next) => {
  const result = validationResult(req);
  if (result.isEmpty()) return next();
  return res.status(400).json({
    success: false,
    message: 'Validation failed.',
    errors: result.array().map((e) => ({ field: e.path, message: e.msg })),
  });
};

module.exports = validate;
