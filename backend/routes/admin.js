const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const Game = require('../models/Game');
const Bet = require('../models/Bet');
const WalletTransaction = require('../models/WalletTransaction');
const AuditLog = require('../models/AuditLog');
const auth = require('../middleware/auth');
const adminAuth = require('../middleware/adminAuth');
const validate = require('../middleware/validate');
const config = require('../config');
const jwt = require('jsonwebtoken');
const { body, query, param, validationResult } = require('express-validator');
const { AppError, asyncHandler } = require('../utils/errors');
const { runInTransaction, isDuplicateKeyError } = require('../services/db');
const { changeBalance } = require('../services/walletService');
const { recordAudit } = require('../services/audit');
const { getAnalytics } = require('../services/analyticsService');
const { touchActivity } = require('../services/activity');
const { getSettings } = require('../services/settings');

const router = express.Router();

router.post('/login', [
  body('username').isString().trim().notEmpty(),
  body('password').isString().notEmpty(),
], async (req, res) => {
  try {
    const errors = validationResult(req);

    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Username aur password required hain.'
      });
    }

    const username = req.body.username.trim().toLowerCase();
    const { password } = req.body;

    const user = await User.findOne({ username }).select('+password');

    if (!user || user.role !== 'admin') {
      return res.status(401).json({
        success: false,
        message: 'Invalid username or password.'
      });
    }

    if (user.isBlocked || user.isBanned || !user.isActive) {
      return res.status(403).json({
        success: false,
        message: 'Admin account inactive hai.'
      });
    }

    const isMatch = await user.comparePassword(password);

    if (!isMatch) {
      await recordAudit({
        req, action: 'admin.login_failed', targetType: 'user', targetId: user._id, actor: { userId: user._id, role: 'admin' },
      }).catch(() => {});
      return res.status(401).json({
        success: false,
        message: 'Invalid username or password.'
      });
    }

    if (!process.env.JWT_SECRET) {
      return res.status(500).json({
        success: false,
        message: 'Server authentication is not configured.'
      });
    }

    const token = jwt.sign(
      { userId: user._id, role: 'admin' },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRE || '1h' }
    );

    await recordAudit({
      req, action: 'admin.login', targetType: 'user', targetId: user._id, actor: { userId: user._id, role: 'admin' },
      details: { userAgent: String(req.get('user-agent') || '').slice(0, 200) },
    });
    await touchActivity(user, { force: true, login: true }).catch(() => {});

    return res.json({
      success: true,
      message: 'Admin login successful.',
      token,
      user: {
        id: user._id,
        username: user.username,
        name: user.name,
        role: user.role
      }
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: 'Server error during admin login.'
    });
  }
});

// Verify the current database-backed admin session and return only safe identity fields.
router.get('/session', auth, adminAuth, (req, res) => {
  res.json({
    success: true,
    user: {
      id: req.admin._id,
      username: req.admin.username,
      name: req.admin.name,
      role: req.admin.role
    }
  });
});

// Small admin-only overview. This intentionally does not query payment or wallet data.
router.get('/overview', auth, adminAuth, async (req, res) => {
  try {
    const [totalUsers, totalPlayers, totalAgents, blockedAccounts, recentUsers] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ role: 'player' }),
      User.countDocuments({ role: 'agent' }),
      User.countDocuments({ $or: [{ isActive: false }, { isBlocked: true }, { isBanned: true }] }),
      User.find({ role: { $in: ['player', 'agent'] } })
        .select('_id name username email role isActive isBlocked isBanned createdAt')
        .sort({ createdAt: -1 })
        .limit(8)
        .lean()
    ]);

    return res.json({
      success: true,
      stats: { totalUsers, totalPlayers, totalAgents, blockedAccounts },
      recentUsers
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Unable to load admin overview.' });
  }
});

const validateUsersQuery = [
  query('page').optional().isInt({ min: 1 }).withMessage('Page must be a positive number.'),
  query('limit').optional().isInt({ min: 1, max: 50 }).withMessage('Limit must be between 1 and 50.'),
  query('search').optional().isString().trim().isLength({ max: 100 }).withMessage('Search is too long.'),
  query('role').optional().isIn(['all', 'player', 'agent']).withMessage('Role filter is invalid.'),
  query('status').optional().isIn(['all', 'active', 'blocked']).withMessage('Status filter is invalid.'),
  query('sort').optional().isIn(['newest', 'oldest', 'lastActive', 'balance', 'name']).withMessage('Sort is invalid.')
];

const USER_SORTS = {
  newest: { createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  lastActive: { lastActiveAt: -1, _id: -1 },
  balance: { 'wallet.balance': -1, _id: -1 },
  name: { name: 1, _id: 1 },
};

const validateUserId = param('userId').isMongoId().withMessage('User ID is invalid.');
const safeUserFields = '_id name username email role isActive isBlocked isBanned createdAt lastActiveAt lastLoginAt wallet.balance agentId';

// Paginated admin directory. Phone can match a search but is never returned.
router.get('/users', auth, adminAuth, validateUsersQuery, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: 'Invalid user filters.', errors: errors.array() });
    }

    const page = Number.parseInt(req.query.page, 10) || 1;
    const limit = Number.parseInt(req.query.limit, 10) || 20;
    const role = req.query.role || 'all';
    const status = req.query.status || 'all';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const filters = [{ role: role === 'all' ? { $in: ['player', 'agent'] } : role }];

    if (status === 'active') {
      filters.push({ isActive: true, isBlocked: false, isBanned: false });
    } else if (status === 'blocked') {
      filters.push({ $or: [{ isActive: false }, { isBlocked: true }, { isBanned: true }] });
    }

    if (search) {
      const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const searchPattern = new RegExp(escapedSearch, 'i');
      filters.push({ $or: [
        { name: searchPattern },
        { username: searchPattern },
        { email: searchPattern },
        { phone: searchPattern }
      ] });
    }

    const userFilter = { $and: filters };
    const [total, users] = await Promise.all([
      User.countDocuments(userFilter),
      User.find(userFilter)
        .select(safeUserFields)
        .sort(USER_SORTS[req.query.sort] || USER_SORTS.newest)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean()
    ]);

    return res.json({
      success: true,
      users,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Unable to load users.' });
  }
});

// Block user
router.put('/users/:userId/block', auth, adminAuth, validateUserId, async (req, res) => {
  try {
    if (!validationResult(req).isEmpty()) {
      return res.status(400).json({ success: false, message: 'User ID is invalid.' });
    }
    if (String(req.admin._id) === req.params.userId) {
      return res.status(400).json({ success: false, message: 'You cannot block your own account.' });
    }

    const user = await User.findOneAndUpdate(
      { _id: req.params.userId, role: { $in: ['player', 'agent'] } },
      { $set: { isBlocked: true, updatedAt: new Date() } },
      { new: true, runValidators: true }
    ).select(safeUserFields).lean();
    if (!user) {
      return res.status(404).json({ success: false, message: 'Player or agent account not found.' });
    }
    await recordAudit({ req, action: 'user.block', targetType: 'user', targetId: user._id, details: { reason: req.body?.reason } });
    return res.json({ success: true, message: 'User blocked.', user });
  } catch {
    return res.status(500).json({ success: false, message: 'Unable to block user.' });
  }
});

// Unblock user
router.put('/users/:userId/unblock', auth, adminAuth, validateUserId, async (req, res) => {
  try {
    if (!validationResult(req).isEmpty()) {
      return res.status(400).json({ success: false, message: 'User ID is invalid.' });
    }
    if (String(req.admin._id) === req.params.userId) {
      return res.status(400).json({ success: false, message: 'You cannot change your own account status.' });
    }

    const user = await User.findOneAndUpdate(
      { _id: req.params.userId, role: { $in: ['player', 'agent'] } },
      { $set: { isBlocked: false, updatedAt: new Date() } },
      { new: true, runValidators: true }
    ).select(safeUserFields).lean();
    if (!user) {
      return res.status(404).json({ success: false, message: 'Player or agent account not found.' });
    }
    await recordAudit({ req, action: 'user.unblock', targetType: 'user', targetId: user._id });
    return res.json({ success: true, message: 'User unblocked.', user });
  } catch {
    return res.status(500).json({ success: false, message: 'Unable to unblock user.' });
  }
});

// Get dashboard stats (all-time). Real-money deposit/withdrawal totals were
// replaced by points totals when the app moved to play-money points.
router.get('/dashboard', auth, adminAuth, asyncHandler(async (req, res) => {
  const [totalUsers, totalPlayers, totalAgents, pointTotals, circulation] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ role: 'player' }),
    User.countDocuments({ role: 'agent' }),
    WalletTransaction.aggregate([{ $group: { _id: '$type', amount: { $sum: '$amount' } } }]),
    User.aggregate([{ $match: { role: { $in: ['player', 'agent'] } } }, { $group: { _id: null, total: { $sum: '$wallet.balance' } } }]),
  ]);
  const byType = Object.fromEntries(pointTotals.map((t) => [t._id, t.amount]));
  const sum = (types) => types.reduce((s, t) => s + (byType[t] || 0), 0);

  res.json({
    success: true,
    stats: {
      totalUsers,
      totalPlayers,
      totalAgents,
      pointsIssued: sum(['signup_bonus', 'daily_bonus', 'admin_credit', 'promo_bonus', 'withdrawal_refund']),
      pointsRemoved: sum(['admin_debit', 'player_withdrawal', 'withdrawal_hold']),
      pointsStaked: sum(['bet_stake']),
      pointsPaidOut: sum(['bet_win']),
      pointsInCirculation: circulation[0]?.total || 0,
    },
  });
}));

const pageParams = [
  query('page').optional().isInt({ min: 1 }).withMessage('Page must be a positive number.').toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limit must be between 1 and 100.').toInt(),
];
const dateRangeParams = [
  query('from').optional().isISO8601().withMessage('From must be a date.').toDate(),
  query('to').optional().isISO8601().withMessage('To must be a date.').toDate(),
];
const paginate = (req) => {
  const page = req.query.page || 1;
  const limit = req.query.limit || 20;
  return { page, limit, skip: (page - 1) * limit };
};
const pagination = ({ page, limit }, total) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });
const dateFilter = (req) => {
  if (!req.query.from && !req.query.to) return undefined;
  const range = {};
  if (req.query.from) range.$gte = req.query.from;
  if (req.query.to) range.$lt = req.query.to;
  return range;
};

// Analytics for a date range. ?days=30 (default) or ?from=...&to=...
router.get('/analytics', auth, adminAuth, [
  query('days').optional().isInt({ min: 1, max: 366 }).withMessage('Days must be between 1 and 366.').toInt(),
  ...dateRangeParams,
  validate,
], asyncHandler(async (req, res) => {
  const to = req.query.to || new Date();
  const from = req.query.from || new Date(to.getTime() - (req.query.days || 30) * 24 * 60 * 60 * 1000);
  if (from >= to) throw new AppError(400, '"from" must be before "to".');
  if (to - from > 366 * 24 * 60 * 60 * 1000) throw new AppError(400, 'Date range cannot exceed 366 days.');
  res.json({ success: true, analytics: await getAnalytics({ from, to }) });
}));

// Full user detail for admins: profile, wallet, bet stats, recent activity.
// Never returns password, phone or KYC data.
router.get('/users/:userId', auth, adminAuth, validateUserId, validate, asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.userId)
    .select('_id name username email role agentId wallet lastDailyBonusAt lastLoginAt lastActiveAt isActive isBlocked isBanned createdAt updatedAt')
    .populate('agentId', 'name username')
    .lean();
  if (!user) throw new AppError(404, 'User not found.');

  const [betStats, recentBets, recentTransactions, playerCount] = await Promise.all([
    Bet.aggregate([
      { $match: { playerId: user._id } },
      {
        $group: {
          _id: null,
          bets: { $sum: 1 },
          staked: { $sum: '$amount' },
          won: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] } },
          lost: { $sum: { $cond: [{ $eq: ['$status', 'lost'] }, 1, 0] } },
          pending: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
          paidOut: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, '$winnings', 0] } },
        },
      },
    ]),
    Bet.find({ playerId: user._id }).populate('gameId', 'gameName status').sort({ createdAt: -1 }).limit(10).lean(),
    WalletTransaction.find({ userId: user._id }).select('-idempotencyKey').populate('actorId', 'name username role')
      .sort({ createdAt: -1, _id: -1 }).limit(20).lean(),
    user.role === 'agent' ? User.countDocuments({ agentId: user._id }) : Promise.resolve(undefined),
  ]);

  res.json({
    success: true,
    user,
    betStats: betStats[0] ? { ...betStats[0], _id: undefined } : { bets: 0, staked: 0, won: 0, lost: 0, pending: 0, paidOut: 0 },
    playerCount,
    recentBets,
    recentTransactions,
  });
}));

// Add or remove points from a player's/agent's wallet. Always logged.
router.post('/users/:userId/wallet/adjustments', auth, adminAuth, [
  validateUserId,
  body('direction').isIn(['credit', 'debit']).withMessage('Direction must be credit or debit.'),
  body('amount').isInt({ min: 1, max: config.points.maxAdminAdjustment })
    .withMessage(`Amount must be a whole number between 1 and ${config.points.maxAdminAdjustment}.`).toInt(),
  body('reason').isString().trim().isLength({ min: 3, max: 200 }).withMessage('A reason (3-200 characters) is required.'),
  body('requestId').optional().isString().matches(/^[\w-]{8,64}$/).withMessage('Request ID is invalid.'),
  validate,
], asyncHandler(async (req, res) => {
  const { direction, amount, reason, requestId } = req.body;
  const { points } = await getSettings();
  if (direction === 'debit' && !points.allowDeductions) {
    throw new AppError(403, 'Point deductions are turned off in Wallet Settings.');
  }
  if (amount < points.minAdjustment || amount > points.maxAdjustment) {
    throw new AppError(400, `Adjustments must be between ${points.minAdjustment.toLocaleString('en-IN')} and ${points.maxAdjustment.toLocaleString('en-IN')} points (Wallet Settings).`);
  }
  const target = await User.findById(req.params.userId).select('role').lean();
  if (!target || !['player', 'agent'].includes(target.role)) {
    throw new AppError(404, 'Player or agent account not found.');
  }
  // A requestId makes a retried or double-clicked adjustment apply only once.
  const idempotencyKey = requestId ? `adjust:${req.user.userId}:${requestId}` : undefined;

  let result;
  try {
    result = await runInTransaction(async (session) => {
      const change = await changeBalance({
        userId: req.params.userId,
        type: direction === 'credit' ? 'admin_credit' : 'admin_debit',
        amount,
        session,
        actorId: req.user.userId,
        reason,
        idempotencyKey,
      });
      if (!change) throw new AppError(400, 'Insufficient balance for this deduction.');
      await recordAudit({
        req,
        action: `wallet.${direction}`,
        targetType: 'user',
        targetId: target._id,
        details: {
          amount, reason, balanceBefore: change.transaction.balanceBefore, balanceAfter: change.user.wallet.balance, transactionId: change.transaction.transactionId,
        },
        session,
      });
      return change;
    });
  } catch (err) {
    if (!(idempotencyKey && isDuplicateKeyError(err))) throw err;
    const existing = await WalletTransaction.findOne({ idempotencyKey }).select('-idempotencyKey').lean();
    const wallet = (await User.findById(req.params.userId).select('wallet').lean()).wallet;
    return res.json({ success: true, duplicate: true, message: 'This adjustment was already applied.', wallet, transaction: existing });
  }

  res.status(201).json({
    success: true,
    message: `${amount.toLocaleString('en-IN')} points ${direction === 'credit' ? 'added' : 'removed'}.`,
    wallet: result.user.wallet,
    transaction: { ...result.transaction.toObject(), idempotencyKey: undefined },
  });
}));

// Ledger across all users.
router.get('/transactions', auth, adminAuth, [
  ...pageParams,
  ...dateRangeParams,
  query('userId').optional().isMongoId().withMessage('User ID is invalid.'),
  query('type').optional().isIn(WalletTransaction.TRANSACTION_TYPES).withMessage('Type is invalid.'),
  query('direction').optional().isIn(['credit', 'debit']).withMessage('Direction is invalid.'),
  validate,
], asyncHandler(async (req, res) => {
  const page = paginate(req);
  const filter = {};
  if (req.query.userId) filter.userId = req.query.userId;
  if (req.query.type) filter.type = req.query.type;
  if (req.query.direction) filter.direction = req.query.direction;
  const createdAt = dateFilter(req);
  if (createdAt) filter.createdAt = createdAt;

  const [total, transactions, totals] = await Promise.all([
    WalletTransaction.countDocuments(filter),
    WalletTransaction.find(filter)
      .select('-idempotencyKey')
      .populate('userId', 'name username role')
      .populate('actorId', 'name username role')
      .populate('gameId', 'gameName')
      .sort({ createdAt: -1, _id: -1 })
      .skip(page.skip)
      .limit(page.limit)
      .lean(),
    WalletTransaction.aggregate([
      { $match: { ...filter, ...(filter.userId ? { userId: new mongoose.Types.ObjectId(filter.userId) } : {}) } },
      { $group: { _id: '$direction', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
  ]);

  res.json({
    success: true,
    transactions,
    totals: Object.fromEntries(totals.map((t) => [t._id, { amount: t.amount, count: t.count }])),
    pagination: pagination(page, total),
  });
}));

// All bets, filterable.
router.get('/bets', auth, adminAuth, [
  ...pageParams,
  ...dateRangeParams,
  query('gameId').optional().isMongoId().withMessage('Game ID is invalid.'),
  query('userId').optional().isMongoId().withMessage('User ID is invalid.'),
  query('status').optional().isIn(['pending', 'won', 'lost', 'cancelled']).withMessage('Status is invalid.'),
  query('betType').optional().isIn(['open', 'close', 'jodi', 'haruf']).withMessage('Bet type is invalid.'),
  validate,
], asyncHandler(async (req, res) => {
  const page = paginate(req);
  const filter = {};
  if (req.query.gameId) filter.gameId = req.query.gameId;
  if (req.query.userId) filter.playerId = req.query.userId;
  if (req.query.status) filter.status = req.query.status;
  if (req.query.betType) filter.betType = req.query.betType;
  const createdAt = dateFilter(req);
  if (createdAt) filter.createdAt = createdAt;

  const [total, bets] = await Promise.all([
    Bet.countDocuments(filter),
    Bet.find(filter)
      .populate('playerId', 'name username')
      .populate('agentId', 'name username')
      .populate('gameId', 'gameName status result')
      .sort({ createdAt: -1, _id: -1 })
      .skip(page.skip)
      .limit(page.limit)
      .lean(),
  ]);

  res.json({ success: true, bets, pagination: pagination(page, total) });
}));

// Audit log of admin actions.
router.get('/audit-logs', auth, adminAuth, [
  ...pageParams,
  ...dateRangeParams,
  query('action').optional().isString().trim().matches(/^[a-z_.]{1,50}$/).withMessage('Action is invalid.'),
  query('targetId').optional().isMongoId().withMessage('Target ID is invalid.'),
  validate,
], asyncHandler(async (req, res) => {
  const page = paginate(req);
  const filter = {};
  if (req.query.action) filter.action = req.query.action;
  if (req.query.targetId) filter.targetId = req.query.targetId;
  const createdAt = dateFilter(req);
  if (createdAt) filter.createdAt = createdAt;

  const [total, logs] = await Promise.all([
    AuditLog.countDocuments(filter),
    AuditLog.find(filter)
      .populate('actorId', 'name username')
      .sort({ createdAt: -1, _id: -1 })
      .skip(page.skip)
      .limit(page.limit)
      .lean(),
  ]);

  res.json({ success: true, logs, pagination: pagination(page, total) });
}));

module.exports = router;
