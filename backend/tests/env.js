// Loaded by Jest before every test file (see "jest.setupFiles" in package.json).
// Tests never read backend/.env and never use real credentials.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-secret-not-used-anywhere-else-0123456789';
process.env.JWT_EXPIRE = '1h';
process.env.SIGNUP_BONUS_POINTS = '1000';
process.env.DAILY_BONUS_POINTS = '100';
process.env.DAILY_BONUS_INTERVAL_HOURS = '24';
process.env.PAYOUT_SINGLE = '9';
process.env.PAYOUT_JODI = '90';
process.env.RATE_LIMIT_MAX = '100000';
process.env.RATE_LIMIT_AUTH_MAX = '100000';
process.env.CORS_ORIGINS = 'http://localhost:5173';
process.env.ANALYTICS_TIMEZONE = 'UTC';
process.env.UPLOAD_DIR = require('path').join(require('os').tmpdir(), `matka-test-uploads-${process.pid}`);
