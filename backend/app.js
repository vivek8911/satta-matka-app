const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');

const config = require('./config');
const { createLimiters } = require('./middleware/rateLimit');
const { notFound, errorHandler } = require('./middleware/errors');

// Builds the Express app without connecting to the database or listening,
// so tests can create isolated instances. `overrides.rateLimit` is for tests.
function createApp(overrides = {}) {
  const app = express();
  const rateLimitConfig = { ...config.rateLimit, ...(overrides.rateLimit || {}) };
  const { apiLimiter, authLimiter } = createLimiters(rateLimitConfig);

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  // Security middleware
  app.use(helmet());
  app.use(cors({
    // Requests without an Origin header (curl, server-to-server) are allowed;
    // browsers only get CORS headers for configured origins.
    origin: (origin, callback) => callback(null, !origin || config.corsOrigins.includes(origin)),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }));
  if (!config.isTest) {
    app.use(morgan(config.isProduction ? 'combined' : 'dev'));
  }

  // Body parser. Requests are small JSON payloads; no need for 10mb.
  app.use(express.json({ limit: '100kb' }));

  // Health check (not rate limited, used by Docker HEALTHCHECK).
  app.get('/api/health', (req, res) => {
    const dbConnected = mongoose.connection.readyState === 1;
    res.status(dbConnected ? 200 : 503).json({
      status: dbConnected ? 'Server is running' : 'Database unavailable',
      database: dbConnected ? 'connected' : 'disconnected',
    });
  });

  app.use('/api', apiLimiter);
  app.use(['/api/auth/login', '/api/auth/register', '/api/admin/login'], authLimiter);

  // Routes
  app.use('/api/auth', require('./routes/auth'));
  app.use('/api/users', require('./routes/users'));
  app.use('/api/wallet', require('./routes/wallet'));
  app.use('/api/games', require('./routes/games'));
  app.use('/api/bets', require('./routes/bets'));
  const banners = require('./routes/banners');
  app.use('/api/banners', banners.publicRouter);
  app.use('/api/admin/banners', banners.adminRouter);
  app.use('/api/admin', require('./routes/admin'));
  const platform = require('./routes/adminPlatform');
  app.use('/api/admin', platform.adminRouter);
  app.use('/api', platform.publicRouter);
  app.use('/api/agent', require('./routes/agent'));
  app.use('/api/results', require('./routes/results'));
  app.use('/api/leaderboard', require('./routes/leaderboard'));

  app.use('/api', notFound);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
