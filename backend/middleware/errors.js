const config = require('../config');

const notFound = (req, res) => {
  res.status(404).json({ success: false, message: 'Route not found.' });
};

// Only errors explicitly marked safe (AppError, body-parser 4xx) reach the client verbatim.
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'Request body is not valid JSON.' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ success: false, message: 'Request body is too large.' });
  }

  const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;

  if (status < 500 && err.expose) {
    const body = { success: false, message: err.message };
    if (err.details) body.errors = err.details;
    return res.status(status).json(body);
  }

  if (!config.isTest) {
    console.error(err);
  }
  return res.status(500).json({ success: false, message: 'Internal server error.' });
};

module.exports = { notFound, errorHandler };
