const Setting = require('../models/Setting');
const config = require('../config');

// Admin-editable platform settings. Every value has a default (from .env via
// config.js); admins override them through /api/admin/settings.
const KEY = 'platform';
const CACHE_MS = 5000;

function defaults() {
  return {
    general: { platformName: 'Matka Points' },
    // Android app download shown on the login page and the player home page.
    app: { downloadEnabled: false, apkUrl: '', version: '' },
    registration: { open: true, agentSignupOpen: true },
    points: {
      // Points are only ever credited by these explicit mechanisms; logging in never credits.
      signupBonusEnabled: config.points.signupBonusEnabled,
      signupBonus: config.points.signupBonus,
      dailyBonusEnabled: true,
      dailyBonus: config.points.dailyBonus,
      dailyBonusIntervalHours: config.points.dailyBonusIntervalHours,
      promotionsEnabled: true,
      maxPromotionPerUser: 100000,
      minAdjustment: 1,
      maxAdjustment: Math.min(config.points.maxAdminAdjustment, 1000000),
      allowDeductions: true,
    },
    games: {
      defaultMinBet: 10,
      defaultMaxBet: 10000,
      payoutSingle: config.payouts.single,
      payoutJodi: config.payouts.jodi,
    },
    notifications: { broadcasts: true, gameOpen: true, results: true },
    maintenance: { enabled: false, message: 'We are doing some maintenance. Please check back soon.' },
    alerts: { largeWinPoints: 50000, rapidBetsPerHour: 60, highWinRate: 0.6, highWinRateMinBets: 10, largeAdjustmentPoints: 50000 },
  };
}

// Validation rules for each editable value: [type, min, max].
const RULES = {
  'general.platformName': ['string', 2, 40],
  'app.downloadEnabled': ['boolean'],
  'app.apkUrl': ['url', 0, 500],
  'app.version': ['string', 0, 20],
  'registration.open': ['boolean'],
  'registration.agentSignupOpen': ['boolean'],
  'points.signupBonusEnabled': ['boolean'],
  'points.signupBonus': ['int', 0, 1000000],
  'points.dailyBonusEnabled': ['boolean'],
  'points.promotionsEnabled': ['boolean'],
  'points.minAdjustment': ['int', 1, 1000000],
  'points.maxAdjustment': ['int', 1, 1000000],
  'points.allowDeductions': ['boolean'],
  'points.dailyBonus': ['int', 0, 1000000],
  'points.dailyBonusIntervalHours': ['int', 1, 168],
  'points.maxPromotionPerUser': ['int', 1, 1000000],
  'games.defaultMinBet': ['int', 1, 1000000],
  'games.defaultMaxBet': ['int', 1, 10000000],
  'games.payoutSingle': ['number', 1, 1000],
  'games.payoutJodi': ['number', 1, 10000],
  'notifications.broadcasts': ['boolean'],
  'notifications.gameOpen': ['boolean'],
  'notifications.results': ['boolean'],
  'maintenance.enabled': ['boolean'],
  'maintenance.message': ['string', 0, 300],
  'alerts.largeWinPoints': ['int', 1, 100000000],
  'alerts.rapidBetsPerHour': ['int', 1, 10000],
  'alerts.highWinRate': ['number', 0.05, 1],
  'alerts.highWinRateMinBets': ['int', 1, 10000],
  'alerts.largeAdjustmentPoints': ['int', 1, 100000000],
};

function merge(base, over) {
  const out = { ...base };
  Object.entries(over || {}).forEach(([k, v]) => {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' ? merge(base[k], v) : v;
  });
  return out;
}

// Only https links or same-site paths ("/downloads/app.apk"). Blocks javascript:, data:,
// plain http and protocol-relative ("//evil.example") links.
function isSafeDownloadUrl(v) {
  if (/[\s<>"'`\\]/.test(v)) return false;
  if (v.startsWith('/')) return !v.startsWith('//');
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && !u.username && !u.password;
  } catch {
    return false;
  }
}

let cache = null;

async function getSettings({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const doc = await Setting.findOne({ key: KEY }).lean();
  const value = merge(defaults(), doc?.values || {});
  cache = { at: Date.now(), value };
  return value;
}

function clearCache() { cache = null; }

const flatten = (obj, prefix = '') => Object.entries(obj).flatMap(([k, v]) => (
  v && typeof v === 'object' && !Array.isArray(v) ? flatten(v, `${prefix}${k}.`) : [[`${prefix}${k}`, v]]
));

// Validates a partial update; returns { changes: {path: value}, errors: [{field, message}] }.
function validateChanges(input) {
  const errors = [];
  const changes = {};
  flatten(input || {}).forEach(([path, raw]) => {
    const rule = RULES[path];
    if (!rule) { errors.push({ field: path, message: 'Unknown setting.' }); return; }
    const [type, min, max] = rule;
    let v = raw;
    if (type === 'boolean') {
      if (typeof v !== 'boolean') { errors.push({ field: path, message: 'Must be true or false.' }); return; }
    } else if (type === 'string') {
      if (typeof v !== 'string') { errors.push({ field: path, message: 'Must be text.' }); return; }
      v = v.trim();
      if (v.length < min || v.length > max) { errors.push({ field: path, message: `Must be ${min}-${max} characters.` }); return; }
    } else if (type === 'url') {
      if (typeof v !== 'string') { errors.push({ field: path, message: 'Must be text.' }); return; }
      v = v.trim();
      if (v.length > max) { errors.push({ field: path, message: `Must be at most ${max} characters.` }); return; }
      if (v && !isSafeDownloadUrl(v)) {
        errors.push({ field: path, message: 'Must be an https:// link or a path on this site such as /downloads/app.apk.' }); return;
      }
    } else {
      v = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
      if (typeof v !== 'number' || !Number.isFinite(v) || (type === 'int' && !Number.isInteger(v))) {
        errors.push({ field: path, message: type === 'int' ? 'Must be a whole number.' : 'Must be a number.' }); return;
      }
      if (v < min || v > max) { errors.push({ field: path, message: `Must be between ${min} and ${max}.` }); return; }
    }
    changes[path] = v;
  });
  return { changes, errors };
}

// Saves validated changes; returns { before, after, changed: {path: {from, to}} }.
async function updateSettings(changes, actorId) {
  const before = await getSettings({ fresh: true });
  const set = { updatedBy: actorId, updatedAt: new Date() };
  const changed = {};
  Object.entries(changes).forEach(([path, value]) => {
    const old = path.split('.').reduce((o, k) => o?.[k], before);
    if (old !== value) {
      set[`values.${path}`] = value;
      changed[path] = { from: old, to: value };
    }
  });
  if (Object.keys(changed).length) {
    await Setting.updateOne({ key: KEY }, { $set: set, $setOnInsert: { key: KEY } }, { upsert: true });
  }
  clearCache();
  const after = await getSettings({ fresh: true });
  const pairError = after.games.defaultMinBet > after.games.defaultMaxBet
    ? 'Default minimum bet cannot be greater than default maximum bet.'
    : after.points.minAdjustment > after.points.maxAdjustment
      ? 'Minimum adjustment cannot be greater than maximum adjustment.' : null;
  if (pairError) {
    // Roll back an inconsistent pair.
    const undo = {};
    Object.entries(changed).forEach(([p, c]) => { undo[`values.${p}`] = c.from; });
    await Setting.updateOne({ key: KEY }, { $set: undo });
    clearCache();
    const err = new Error(pairError);
    err.status = 400; err.expose = true;
    throw err;
  }
  return { before, after, changed };
}

// A bonus pays only when its switch is on and its amount is above zero.
const bonusOn = (s, kind) => (kind === 'signup'
  ? s.points.signupBonusEnabled && s.points.signupBonus > 0
  : s.points.dailyBonusEnabled && s.points.dailyBonus > 0);

// Values anyone may see (login and registration screens, player app).
function publicView(s) {
  return {
    platformName: s.general.platformName,
    registrationOpen: s.registration.open,
    agentSignupOpen: s.registration.open && s.registration.agentSignupOpen,
    signupBonus: bonusOn(s, 'signup') ? s.points.signupBonus : 0,
    dailyBonus: bonusOn(s, 'daily') ? s.points.dailyBonus : 0,
    dailyBonusIntervalHours: s.points.dailyBonusIntervalHours,
    notifications: s.notifications,
    maintenance: { enabled: s.maintenance.enabled, message: s.maintenance.message },
    appDownload: s.app.downloadEnabled && s.app.apkUrl
      ? { url: s.app.apkUrl, version: s.app.version || null }
      : null,
  };
}

module.exports = {
  getSettings, updateSettings, validateChanges, publicView, clearCache, defaults, RULES, bonusOn, isSafeDownloadUrl,
};
