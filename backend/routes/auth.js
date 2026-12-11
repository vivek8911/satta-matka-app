const express = require('express');
const jwt = require('jsonwebtoken');
const { body } = require('express-validator');
const User = require('../models/User');
const config = require('../config');
const validate = require('../middleware/validate');
const { AppError, asyncHandler } = require('../utils/errors');
const { runInTransaction } = require('../services/db');
const { changeBalance } = require('../services/walletService');
const { getSettings, bonusOn } = require('../services/settings');
const { touchActivity } = require('../services/activity');

const router = express.Router();

// Case-insensitive email lookups so existing mixed-case records still match.
const EMAIL_COLLATION = { locale: 'en', strength: 2 };

const signToken = (user) => jwt.sign(
  { userId: user._id, role: user.role },
  process.env.JWT_SECRET,
  { expiresIn: config.jwtExpire, algorithm: 'HS256' },
);

// Register (players and agents only; admins are created with models/create-admin.js)
router.post('/register', [
  body('name').isString().trim().isLength({ min: 2, max: 80 }).withMessage('Name must be 2-80 characters.'),
  body('email').isString().trim().isEmail().withMessage('A valid email is required.').toLowerCase(),
  body('phone').isString().trim().matches(/^\d{10,15}$/).withMessage('Phone must be 10-15 digits.'),
  body('password').isString().isLength({ min: 8, max: 128 }).withMessage('Password must be 8-128 characters.'),
  body('role').isIn(['player', 'agent']).withMessage('Role must be player or agent.'),
  body('agentId').optional({ values: 'falsy' }).isMongoId().withMessage('Agent ID is invalid.'),
  validate,
], asyncHandler(async (req, res) => {
  const { name, email, phone, password, role } = req.body;
  const agentId = role === 'player' && req.body.agentId ? req.body.agentId : null;

  const settings = await getSettings();
  if (settings.maintenance.enabled) {
    return res.status(503).json({ success: false, code: 'maintenance', message: settings.maintenance.message });
  }
  if (!settings.registration.open) throw new AppError(403, 'Registration is closed right now.');
  if (role === 'agent' && !settings.registration.agentSignupOpen) throw new AppError(403, 'Agent registration is closed.');
  // Only an enabled registration bonus credits points. Login never does.
  const signupBonus = bonusOn(settings, 'signup') ? settings.points.signupBonus : 0;

  const existing = await User.findOne({ email }).collation(EMAIL_COLLATION).select('_id').lean();
  if (existing) {
    throw new AppError(409, 'User already exists');
  }

  if (agentId) {
    const agent = await User.findOne({ _id: agentId, role: 'agent', isActive: true, isBlocked: false, isBanned: false })
      .select('_id').lean();
    if (!agent) throw new AppError(400, 'Agent not found.');
  }

  // Create the account and its signup bonus together.
  const user = await runInTransaction(async (session) => {
    const [created] = await User.create([{ name, email, phone, password, role, agentId }], { session });
    if (signupBonus > 0) {
      const credit = await changeBalance({
        userId: created._id,
        type: 'signup_bonus',
        amount: signupBonus,
        session,
        reason: 'Welcome bonus',
        idempotencyKey: `signup_bonus:${created._id}`,
      });
      created.wallet = credit.user.wallet;
    }
    return created;
  }).catch((err) => {
    if (err.code === 11000) throw new AppError(409, 'User already exists');
    throw err;
  });

  try { await touchActivity(user, { force: true, login: true }); } catch { /* ignore */ }

  res.status(201).json({
    success: true,
    message: 'User registered successfully',
    token: signToken(user),
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      wallet: user.wallet,
    },
  });
}));

// Login
router.post('/login', [
  body('email').isString().trim().isEmail().withMessage('A valid email is required.'),
  body('password').isString().notEmpty().withMessage('Password is required.'),
  validate,
], asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  const user = await User.findOne({ email }).collation(EMAIL_COLLATION).select('+password');
  if (!user) {
    return res.status(401).json({ success: false, message: 'Invalid credentials' });
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    return res.status(401).json({ success: false, message: 'Invalid credentials' });
  }

  // Checked after the password so blocked status is not revealed to guessers.
  if (!user.isActive || user.isBlocked || user.isBanned) {
    return res.status(403).json({ success: false, message: 'Account is blocked' });
  }

  const settings = await getSettings();
  if (settings.maintenance.enabled && user.role !== 'admin') {
    return res.status(503).json({ success: false, code: 'maintenance', message: settings.maintenance.message });
  }
  try { await touchActivity(user, { force: true, login: true }); } catch { /* ignore */ }

  return res.json({
    success: true,
    message: 'Login successful',
    token: signToken(user),
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      wallet: user.wallet,
    },
  });
}));

module.exports = router;
