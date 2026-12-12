// Central configuration. Read once from process.env; call validateConfig() at startup.

const toInt = (value, fallback) => {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
};

const toNumber = (value, fallback) => {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : fallback;
};

const nodeEnv = process.env.NODE_ENV || 'development';

const config = {
  nodeEnv,
  isProduction: nodeEnv === 'production',
  isTest: nodeEnv === 'test',
  port: toInt(process.env.PORT, 5000),
  mongoUri: process.env.MONGO_URI || 'mongodb+srv://satta_app:7fpQfzFCvl8PTcli@cluster0.ajy5kzi.mongodb.net/',

  jwtSecret: process.env.JWT_SECRET,
  jwtExpire: process.env.JWT_EXPIRE || '1d',

  // Comma-separated list of browser origins allowed to call the API.
  corsOrigins: (process.env.CORS_ORIGINS || process.env.FRONTEND_URL || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),

  // Number of reverse proxies in front of the app (for correct client IPs in rate limiting).
  trustProxy: toInt(process.env.TRUST_PROXY, 0),

  rateLimit: {
    windowMs: toInt(process.env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
    max: toInt(process.env.RATE_LIMIT_MAX, 300),
    authMax: toInt(process.env.RATE_LIMIT_AUTH_MAX, 20),
  },

  // Private folder for uploaded images (banners). Not served directly.
  uploadDir: process.env.UPLOAD_DIR || require('path').join(__dirname, 'uploads'),
  // Use MongoDB for image bytes on hosts whose local filesystem is ephemeral.
  imageStorage: process.env.IMAGE_STORAGE || 'local',

  // Play-money points. Points have no cash value.
  points: {
    // The registration bonus is off unless explicitly enabled (here or in Admin > Wallet Settings).
    signupBonusEnabled: process.env.SIGNUP_BONUS_ENABLED === 'true',
    signupBonus: toInt(process.env.SIGNUP_BONUS_POINTS, 1000),
    dailyBonus: toInt(process.env.DAILY_BONUS_POINTS, 100),
    dailyBonusIntervalHours: toInt(process.env.DAILY_BONUS_INTERVAL_HOURS, 24),
    maxAdminAdjustment: toInt(process.env.MAX_ADMIN_ADJUSTMENT_POINTS, 1000000),
  },

  // Default payout multipliers for new games (gross return, stake included).
  payouts: {
    single: toNumber(process.env.PAYOUT_SINGLE, 9),
    jodi: toNumber(process.env.PAYOUT_JODI, 90),
  },

  analyticsTimezone: process.env.ANALYTICS_TIMEZONE || 'Asia/Kolkata',
};

const PLACEHOLDER_SECRETS = new Set([
  'your_super_secret_jwt_key_change_this',
  'secret',
  'changeme',
  'change_me',
]);

function validateConfig() {
  const problems = [];

  if (!['local', 'database'].includes(config.imageStorage)) {
    problems.push('IMAGE_STORAGE must be "local" or "database".');
  }

  if (!config.jwtSecret) {
    problems.push('JWT_SECRET is not set.');
  } else if (PLACEHOLDER_SECRETS.has(config.jwtSecret)) {
    problems.push('JWT_SECRET is still the placeholder value from .env.example.');
  } else if (config.jwtSecret.length < 32) {
    problems.push('JWT_SECRET must be at least 32 characters long.');
  }

  if (config.isProduction && config.corsOrigins.some((o) => o === '*')) {
    problems.push('CORS_ORIGINS must list explicit origins in production, not "*".');
  }

  if (problems.length) {
    const error = new Error(`Invalid configuration:\n - ${problems.join('\n - ')}`);
    error.problems = problems;
    throw error;
  }
}

module.exports = config;
module.exports.validateConfig = validateConfig;
