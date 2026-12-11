const express = require('express');
const crypto = require('crypto');
const { body, query } = require('express-validator');
const User = require('../models/User');
const WalletTransaction = require('../models/WalletTransaction');
const WalletRequest = require('../models/WalletRequest');
const auth = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');
const validate = require('../middleware/validate');
const { AppError, asyncHandler } = require('../utils/errors');
const { changeBalance } = require('../services/walletService');
const { runInTransaction, isDuplicateKeyError } = require('../services/db');
const { getSettings, bonusOn } = require('../services/settings');

// Play-money wallet. Points cannot be bought and have no cash value.
const router = express.Router();

router.use(auth, requireRole('player', 'agent'));

const nextBonusAt = (lastDailyBonusAt, intervalHours) => (lastDailyBonusAt
  ? new Date(new Date(lastDailyBonusAt).getTime() + intervalHours * 3600 * 1000)
  : null);

// GET /api/wallet - balance, bonus availability and the latest ledger entries.
router.get('/', asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.userId).select('wallet lastDailyBonusAt').lean();
  if (!user) throw new AppError(404, 'User not found.');
  const recentTransactions = await WalletTransaction.find({ userId: req.user.userId })
    .sort({ createdAt: -1, _id: -1 })
    .limit(10)
    .select('-idempotencyKey -actorId')
    .populate('gameId', 'gameName')
    .lean();

  const settings = await getSettings();
  const { points } = settings;
  const next = nextBonusAt(user.lastDailyBonusAt, points.dailyBonusIntervalHours);
  res.json({
    success: true,
    wallet: user.wallet,
    dailyBonus: {
      amount: points.dailyBonus,
      enabled: bonusOn(settings, 'daily'),
      intervalHours: points.dailyBonusIntervalHours,
      available: bonusOn(settings, 'daily') && (!next || next <= new Date()),
      nextAvailableAt: next && next > new Date() ? next : null,
    },
    recentTransactions,
  });
}));

// GET /api/wallet/transactions - the caller's own ledger, paginated.
router.get('/transactions', [
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('type').optional().isIn(WalletTransaction.TRANSACTION_TYPES),
  validate,
], asyncHandler(async (req, res) => {
  const page = req.query.page || 1;
  const limit = req.query.limit || 20;
  const filter = { userId: req.user.userId };
  if (req.query.type) filter.type = req.query.type;

  const [total, transactions] = await Promise.all([
    WalletTransaction.countDocuments(filter),
    WalletTransaction.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .select('-idempotencyKey -actorId')
      .populate('gameId', 'gameName')
      .lean(),
  ]);

  res.json({ success: true, transactions, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}));

// GET /api/wallet/requests - only the signed-in user's own requests.
router.get('/requests', asyncHandler(async (req, res) => {
  const requests = await WalletRequest.find({ userId: req.user.userId })
    .sort({ createdAt: -1, _id: -1 })
    .limit(50)
    .select('-requestId -resolution')
    .populate('adminId', 'name username')
    .lean();
  res.json({ success: true, requests });
}));

// POST /api/wallet/requests - add-points requests wait for admin approval.
// Withdrawal requests reserve points immediately; a rejection returns them.
router.post('/requests', [
  body('type').isIn(['add_points', 'withdrawal']).withMessage('Request type is invalid.'),
  body('amount').isInt({ min: 1, max: 1000000 }).withMessage('Enter a whole number of points between 1 and 1,000,000.').toInt(),
  body('message').optional({ checkFalsy: true }).isString().trim().isLength({ min: 3, max: 500 }).withMessage('Message must be 3–500 characters.'),
  body('requestId').optional().isString().matches(/^[\w-]{8,64}$/).withMessage('Request ID is invalid.'),
  validate,
], asyncHandler(async (req, res) => {
  const { type, amount } = req.body;
  const message = String(req.body.message || '').trim();
  const requestId = req.body.requestId || crypto.randomUUID();
  if (type === 'withdrawal' && message.length < 3) {
    throw new AppError(400, 'Tell the admin why you are requesting this withdrawal (3–500 characters).');
  }

  const { points } = await getSettings();
  if (amount > points.maxAdjustment) {
    throw new AppError(400, `Requests can be for at most ${points.maxAdjustment.toLocaleString('en-IN')} points.`);
  }

  const existing = await WalletRequest.findOne({ userId: req.user.userId, requestId });
  if (existing) {
    // Recover a withdrawal interrupted after its request record was written.
    // The ledger idempotency key makes retrying the hold safe.
    if (existing.type === 'withdrawal' && existing.status === 'processing') {
      try {
        await runInTransaction(async (session) => {
          const hold = await changeBalance({
            userId: req.user.userId,
            type: 'withdrawal_hold',
            amount: existing.amount,
            session,
            actorId: req.user.userId,
            reason: 'Points held for a withdrawal request',
            idempotencyKey: `withdrawal-hold:${existing._id}`,
          });
          if (!hold) {
            const alreadyHeld = await WalletTransaction.exists({ idempotencyKey: `withdrawal-hold:${existing._id}` }).session(session);
            if (!alreadyHeld) throw new AppError(400, 'Your available balance is too low for this request.');
          }
          await WalletRequest.updateOne({ _id: existing._id, status: 'processing' }, { $set: { status: 'pending' } }, { session });
        });
      } catch (err) {
        await WalletRequest.deleteOne({ _id: existing._id, status: 'processing' }).catch(() => {});
        throw err;
      }
      existing.status = 'pending';
    }
    return res.status(200).json({ success: true, duplicate: true, request: existing.toObject() });
  }

  let created;
  try {
    created = await runInTransaction(async (session) => {
      const [request] = await WalletRequest.create([{
        userId: req.user.userId,
        type,
        amount,
        message,
        requestId,
        status: type === 'withdrawal' ? 'processing' : 'pending',
      }], { session });

      if (type === 'withdrawal') {
        const hold = await changeBalance({
          userId: req.user.userId,
          type: 'withdrawal_hold',
          amount,
          session,
          actorId: req.user.userId,
          reason: 'Points held for a withdrawal request',
          idempotencyKey: `withdrawal-hold:${request._id}`,
        });
        if (!hold) throw new AppError(400, 'Your available balance is too low for this request.');
        request.status = 'pending';
        await request.save({ session });
      }
      return request.toObject();
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      const duplicate = await WalletRequest.findOne({ userId: req.user.userId, requestId }).lean();
      if (duplicate) return res.status(200).json({ success: true, duplicate: true, request: duplicate });
    }
    // Transactions roll this back automatically; this also cleans up the
    // pending record if the database is running without transaction support.
    await WalletRequest.deleteOne({ userId: req.user.userId, requestId, status: 'processing' }).catch(() => {});
    throw err;
  }

  res.status(201).json({
    success: true,
    message: type === 'add_points'
      ? 'Your points request was sent to the admin.'
      : 'Your withdrawal request was sent. The requested points are held until it is reviewed.',
    wallet: type === 'withdrawal' ? await User.findById(req.user.userId).select('wallet').lean().then((u) => u?.wallet) : undefined,
    request: created,
  });
}));

// POST /api/wallet/daily-bonus - claim free points once per interval.
router.post('/daily-bonus', asyncHandler(async (req, res) => {
  const settings = await getSettings();
  const { points } = settings;
  if (!bonusOn(settings, 'daily')) throw new AppError(404, 'Daily bonus is disabled.');

  const now = new Date();
  const cutoff = new Date(now.getTime() - points.dailyBonusIntervalHours * 3600 * 1000);
  // Eligibility check and timestamp update happen in the same atomic update,
  // so simultaneous claims can only succeed once.
  const result = await changeBalance({
    userId: req.user.userId,
    type: 'daily_bonus',
    amount: points.dailyBonus,
    actorId: req.user.userId,
    reason: 'Daily bonus',
    userFilter: { $or: [{ lastDailyBonusAt: null }, { lastDailyBonusAt: { $lte: cutoff } }] },
    userSet: { lastDailyBonusAt: now },
  });

  if (!result) {
    const user = await User.findById(req.user.userId).select('lastDailyBonusAt').lean();
    return res.status(429).json({
      success: false,
      message: 'Daily bonus already claimed.',
      nextAvailableAt: nextBonusAt(user?.lastDailyBonusAt, points.dailyBonusIntervalHours),
    });
  }

  return res.json({
    success: true,
    message: `${points.dailyBonus} points added.`,
    wallet: result.user.wallet,
    transaction: result.transaction,
    nextAvailableAt: nextBonusAt(now, points.dailyBonusIntervalHours),
  });
}));

module.exports = router;
