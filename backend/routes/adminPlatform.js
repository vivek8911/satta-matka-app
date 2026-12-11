const crypto = require('crypto');
const express = require('express');
const mongoose = require('mongoose');
const { body, param, query } = require('express-validator');
const User = require('../models/User');
const Game = require('../models/Game');
const Bet = require('../models/Bet');
const WalletTransaction = require('../models/WalletTransaction');
const WalletRequest = require('../models/WalletRequest');
const AuditLog = require('../models/AuditLog');
const Notification = require('../models/Notification');
const Promotion = require('../models/Promotion');
const auth = require('../middleware/auth');
const adminAuth = require('../middleware/adminAuth');
const validate = require('../middleware/validate');
const { AppError, asyncHandler } = require('../utils/errors');
const { recordAudit } = require('../services/audit');
const { changeBalance } = require('../services/walletService');
const { isDuplicateKeyError } = require('../services/db');
const gameService = require('../services/gameService');
const settingsService = require('../services/settings');
const { getEngagement } = require('../services/analyticsService');
const pkg = require('../package.json');

// Admin features added for the management console. Everything here requires an active admin.
const router = express.Router();
router.use(auth, adminAuth);

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pageOf = (req, max = 100) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(max, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
};
const paginationOf = ({ page, limit }, total) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });

// ---------------------------------------------------------------- Settings
router.get('/settings', asyncHandler(async (req, res) => {
  res.json({ success: true, settings: await settingsService.getSettings({ fresh: true }), rules: settingsService.RULES });
}));

router.put('/settings', asyncHandler(async (req, res) => {
  const { changes, errors } = settingsService.validateChanges(req.body?.settings);
  if (errors.length) throw new AppError(400, errors[0].message, errors);
  if (!Object.keys(changes).length) throw new AppError(400, 'Nothing to change.');
  const { after, changed } = await settingsService.updateSettings(changes, req.user.userId);
  if (Object.keys(changed).length) {
    const maintenance = changed['maintenance.enabled'];
    await recordAudit({
      req,
      action: maintenance ? `settings.maintenance_${maintenance.to ? 'on' : 'off'}` : 'settings.update',
      targetType: 'system',
      details: { changed },
    });
  }
  res.json({ success: true, message: Object.keys(changed).length ? 'Settings saved.' : 'No changes.', settings: after, changed });
}));

// ---------------------------------------------------------------- Users: role
router.put('/users/:userId/role', [
  param('userId').isMongoId().withMessage('User ID is invalid.'),
  body('role').isIn(['player', 'agent']).withMessage('Role must be player or agent.'),
  validate,
], asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.userId).select('role name agentId').lean();
  if (!user || !['player', 'agent'].includes(user.role)) throw new AppError(404, 'Player or agent account not found.');
  const { role } = req.body;
  if (user.role === role) throw new AppError(409, `This account is already a ${role}.`);
  if (user.role === 'agent') {
    const players = await User.countDocuments({ agentId: user._id });
    if (players) throw new AppError(409, `This agent has ${players} player(s). Reassign them before changing the role.`);
  }
  const updated = await User.findOneAndUpdate(
    { _id: user._id, role: user.role },
    { $set: { role, updatedAt: new Date(), ...(role === 'agent' ? { agentId: null } : {}) } },
    { new: true, projection: 'name role' },
  );
  if (!updated) throw new AppError(409, 'The account changed while saving. Reload and try again.');
  await recordAudit({ req, action: 'user.role_change', targetType: 'user', targetId: user._id, details: { from: user.role, to: role } });
  res.json({ success: true, message: `${updated.name} is now a${role === 'agent' ? 'n' : ''} ${role}.`, user: updated });
}));

// ---------------------------------------------------------------- Games
router.get('/games', [
  query('status').optional().isIn(['all', ...Game.GAME_STATUSES]),
  query('search').optional().isString().isLength({ max: 60 }),
  validate,
], asyncHandler(async (req, res) => {
  await gameService.syncScheduledGames();
  const p = pageOf(req, 100);
  const filter = {};
  if (req.query.status && req.query.status !== 'all') filter.status = req.query.status;
  if (req.query.search?.trim()) filter.gameName = new RegExp(escapeRegex(req.query.search.trim()), 'i');
  const [total, games, counts] = await Promise.all([
    Game.countDocuments(filter),
    Game.find(filter).select('-result.declaredBy').sort({ startTime: -1, _id: -1 }).skip(p.skip).limit(p.limit).lean(),
    Game.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);
  const stats = await Bet.aggregate([
    { $match: { gameId: { $in: games.map((g) => g._id) } } },
    { $group: { _id: '$gameId', bets: { $sum: 1 }, staked: { $sum: '$amount' }, players: { $addToSet: '$playerId' } } },
    { $project: { bets: 1, staked: 1, players: { $size: '$players' } } },
  ]);
  const byId = new Map(stats.map((s) => [String(s._id), s]));
  res.json({
    success: true,
    games: games.map((g) => ({ ...g, stats: byId.get(String(g._id)) || { bets: 0, staked: 0, players: 0 } })),
    statusCounts: Object.fromEntries(counts.map((c) => [c._id, c.count])),
    pagination: paginationOf(p, total),
  });
}));

router.get('/games/:gameId/stats', [param('gameId').isMongoId().withMessage('Game ID is invalid.'), validate], asyncHandler(async (req, res) => {
  res.json({ success: true, ...(await gameService.gameStats(req.params.gameId)) });
}));

router.post('/games/:gameId/deactivate', [param('gameId').isMongoId().withMessage('Game ID is invalid.'), validate], asyncHandler(async (req, res) => {
  const game = await gameService.deactivateGame(req.params.gameId);
  await recordAudit({ req, action: 'game.deactivate', targetType: 'game', targetId: game._id, details: { gameName: game.gameName } });
  res.json({ success: true, message: 'Game moved back to upcoming. Betting is paused.', game });
}));

// ---------------------------------------------------------------- Points
// Manual adjustment history (admin_credit / admin_debit), newest first.
router.get('/adjustments', [
  query('userId').optional().isMongoId().withMessage('User ID is invalid.'),
  query('actorId').optional().isMongoId().withMessage('Admin ID is invalid.'),
  query('direction').optional().isIn(['credit', 'debit']).withMessage('Direction is invalid.'),
  query('q').optional().isString().trim().isLength({ max: 60 }),
  query('from').optional().isISO8601().toDate(),
  query('to').optional().isISO8601().toDate(),
  validate,
], asyncHandler(async (req, res) => {
  const p = pageOf(req, 100);
  const filter = { type: { $in: ['admin_credit', 'admin_debit'] } };
  if (req.query.userId) filter.userId = new mongoose.Types.ObjectId(req.query.userId);
  if (req.query.actorId) filter.actorId = new mongoose.Types.ObjectId(req.query.actorId);
  if (req.query.direction) filter.direction = req.query.direction;
  if (req.query.from || req.query.to) {
    filter.createdAt = {};
    if (req.query.from) filter.createdAt.$gte = req.query.from;
    if (req.query.to) filter.createdAt.$lt = req.query.to;
  }
  const q = req.query.q?.trim();
  if (q) {
    // Matches a transaction ID or the reason text.
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ transactionId: rx }, { reason: rx }];
  }
  const [total, adjustments, totals, adminIds] = await Promise.all([
    WalletTransaction.countDocuments(filter),
    WalletTransaction.find(filter).select('-idempotencyKey')
      .populate('userId', 'name username email role')
      .populate('actorId', 'name username')
      .sort({ createdAt: -1, _id: -1 }).skip(p.skip).limit(p.limit).lean(),
    WalletTransaction.aggregate([{ $match: filter }, { $group: { _id: '$direction', amount: { $sum: '$amount' }, count: { $sum: 1 } } }]),
    WalletTransaction.distinct('actorId', { type: { $in: ['admin_credit', 'admin_debit'] } }),
  ]);
  const admins = await User.find({ _id: { $in: adminIds.filter(Boolean) } }).select('name username').lean();
  res.json({
    success: true,
    adjustments,
    totals: Object.fromEntries(totals.map((t) => [t._id, { amount: t.amount, count: t.count }])),
    admins,
    pagination: paginationOf(p, total),
  });
}));

// ---------------------------------------------------------------- Wallet requests
router.get('/wallet-requests', [
  query('status').optional().isIn(['all', 'processing', 'pending', 'approved', 'rejected']),
  query('type').optional().isIn(['all', 'add_points', 'withdrawal']),
  validate,
], asyncHandler(async (req, res) => {
  const p = pageOf(req, 100);
  const filter = {};
  if (req.query.status && req.query.status !== 'all') filter.status = req.query.status;
  if (req.query.type && req.query.type !== 'all') filter.type = req.query.type;
  const [total, requests, pendingCount] = await Promise.all([
    WalletRequest.countDocuments(filter),
    WalletRequest.find(filter).populate('userId', 'name username email role wallet.balance')
      .populate('adminId', 'name username').sort({ createdAt: -1, _id: -1 }).skip(p.skip).limit(p.limit).lean(),
    WalletRequest.countDocuments({ status: 'pending' }),
  ]);
  res.json({ success: true, requests, pendingCount, pagination: paginationOf(p, total) });
}));

async function applyRequestBalanceChange(options) {
  try {
    const result = await changeBalance(options);
    if (!result) throw new AppError(404, 'The player wallet for this request no longer exists.');
    return result;
  } catch (err) {
    if (!isDuplicateKeyError(err)) throw err;
    const transaction = await WalletTransaction.findOne({ idempotencyKey: options.idempotencyKey }).lean();
    if (!transaction) throw err;
    return { duplicate: true, transaction };
  }
}

async function resolveWalletRequest(req, decision) {
  const { requestId } = req.params;
  const adminMessage = String(req.body?.adminMessage || '').trim();
  let request = await WalletRequest.findById(requestId);
  if (!request) throw new AppError(404, 'Wallet request not found.');

  const finalStatus = decision === 'approve' ? 'approved' : 'rejected';
  if (request.status === 'approved' || request.status === 'rejected') {
    if (request.status !== finalStatus) throw new AppError(409, 'This request has already been resolved.');
    return { request: request.toObject(), duplicate: true };
  }

  if (request.status === 'pending') {
    request = await WalletRequest.findOneAndUpdate(
      { _id: request._id, status: 'pending' },
      { $set: { status: 'processing', resolution: decision, adminId: req.user.userId, adminMessage } },
      { new: true },
    );
    if (!request) request = await WalletRequest.findById(requestId);
  }
  if (!request || request.status !== 'processing' || request.resolution !== decision) {
    throw new AppError(409, 'This request is being resolved another way. Refresh the list and try again.');
  }

  const user = await User.findById(request.userId).select('_id role').lean();
  if (!user || !['player', 'agent'].includes(user.role)) throw new AppError(404, 'The player account for this request no longer exists.');

  if (request.type === 'add_points' && decision === 'approve') {
    await applyRequestBalanceChange({
      userId: request.userId,
      type: 'admin_credit',
      amount: request.amount,
      actorId: req.user.userId,
      reason: `Player points request approved${adminMessage ? `: ${adminMessage}` : ''}`,
      idempotencyKey: `wallet-request:${request._id}:approve`,
    });
  }
  if (request.type === 'withdrawal' && decision === 'reject') {
    await applyRequestBalanceChange({
      userId: request.userId,
      type: 'withdrawal_refund',
      amount: request.amount,
      actorId: req.user.userId,
      reason: `Withdrawal request rejected; points returned${adminMessage ? `: ${adminMessage}` : ''}`,
      idempotencyKey: `wallet-request:${request._id}:reject`,
    });
  }

  const resolved = await WalletRequest.findOneAndUpdate(
    { _id: request._id, status: 'processing', resolution: decision },
    { $set: { status: finalStatus, adminId: req.user.userId, adminMessage, resolvedAt: new Date() } },
    { new: true },
  );
  if (!resolved) throw new AppError(409, 'The request changed while it was being resolved. Refresh and check its status.');

  await recordAudit({
    req,
    action: `wallet_request.${decision}`,
    targetType: 'wallet',
    targetId: request.userId,
    details: {
      requestId: String(request._id), type: request.type, amount: request.amount,
      playerMessage: request.message, adminMessage,
    },
  });
  return { request: resolved.toObject(), duplicate: false };
}

router.post('/wallet-requests/:requestId/approve', [
  param('requestId').isMongoId().withMessage('Request ID is invalid.'),
  body('adminMessage').optional({ checkFalsy: true }).isString().trim().isLength({ max: 500 }),
  validate,
], asyncHandler(async (req, res) => {
  const result = await resolveWalletRequest(req, 'approve');
  res.json({ success: true, duplicate: result.duplicate, message: result.duplicate ? 'This request was already approved.' : 'Request approved.', request: result.request });
}));

router.post('/wallet-requests/:requestId/reject', [
  param('requestId').isMongoId().withMessage('Request ID is invalid.'),
  body('adminMessage').optional({ checkFalsy: true }).isString().trim().isLength({ max: 500 }),
  validate,
], asyncHandler(async (req, res) => {
  const result = await resolveWalletRequest(req, 'reject');
  res.json({ success: true, duplicate: result.duplicate, message: result.duplicate ? 'This request was already rejected.' : 'Request rejected.', request: result.request });
}));

const BALANCE_BUCKETS = [0, 1, 1000, 5000, 10000, 50000, 100000, 1000000];

router.get('/points/overview', [
  query('days').optional().isInt({ min: 1, max: 366 }).toInt(),
  validate,
], asyncHandler(async (req, res) => {
  const days = req.query.days || 30;
  const since = new Date(Date.now() - days * DAY);
  const [allTime, inRange, circulation, buckets, topBalances] = await Promise.all([
    WalletTransaction.aggregate([{ $group: { _id: '$type', amount: { $sum: '$amount' }, count: { $sum: 1 } } }]),
    WalletTransaction.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: '$type', amount: { $sum: '$amount' }, count: { $sum: 1 } } }]),
    User.aggregate([
      { $match: { role: { $in: ['player', 'agent'] } } },
      {
        $group: {
          _id: null, total: { $sum: '$wallet.balance' }, users: { $sum: 1 }, holders: { $sum: { $cond: [{ $gt: ['$wallet.balance', 0] }, 1, 0] } }, max: { $max: '$wallet.balance' },
        },
      },
    ]),
    User.aggregate([
      { $match: { role: { $in: ['player', 'agent'] } } },
      { $bucket: { groupBy: '$wallet.balance', boundaries: BALANCE_BUCKETS, default: 'more', output: { users: { $sum: 1 }, points: { $sum: '$wallet.balance' } } } },
    ]),
    User.find({ role: { $in: ['player', 'agent'] } }).select('name username email role wallet.balance wallet.winnings isBlocked').sort({ 'wallet.balance': -1 }).limit(10).lean(),
  ]);
  const toMap = (rows) => Object.fromEntries(rows.map((r) => [r._id, { amount: r.amount, count: r.count }]));
  const summarize = (m) => {
    const sum = (types) => types.reduce((s, t) => s + (m[t]?.amount || 0), 0);
    return {
      issued: sum(['signup_bonus', 'daily_bonus', 'admin_credit', 'promo_bonus', 'withdrawal_refund']),
      won: sum(['bet_win']),
      refunded: sum(['bet_refund']),
      staked: sum(['bet_stake']),
      removed: sum(['admin_debit', 'player_withdrawal', 'withdrawal_hold']),
      byType: m,
    };
  };
  const label = (b, i) => {
    if (b === 'more') return `${BALANCE_BUCKETS[BALANCE_BUCKETS.length - 1].toLocaleString('en-IN')}+`;
    const next = BALANCE_BUCKETS[BALANCE_BUCKETS.indexOf(b) + 1];
    if (b === 0) return '0';
    return `${b.toLocaleString('en-IN')}–${(next - 1).toLocaleString('en-IN')}`;
  };
  res.json({
    success: true,
    days,
    allTime: summarize(toMap(allTime)),
    range: summarize(toMap(inRange)),
    circulation: circulation[0] ? { ...circulation[0], _id: undefined } : { total: 0, users: 0, holders: 0, max: 0 },
    balanceBuckets: buckets.map((b, i) => ({ label: label(b._id, i), users: b.users, points: b.points })),
    topBalances,
  });
}));

// Rules that flag point activity worth a look. Thresholds live in Settings > Alerts.
router.get('/points/alerts', [query('days').optional().isInt({ min: 1, max: 90 }).toInt(), validate], asyncHandler(async (req, res) => {
  const days = req.query.days || 7;
  const since = new Date(Date.now() - days * DAY);
  const { alerts: t } = await settingsService.getSettings();
  const [bigWins, rapid, winRates, bigAdjust] = await Promise.all([
    Bet.find({ status: 'won', winnings: { $gte: t.largeWinPoints }, resultAt: { $gte: since } })
      .populate('playerId', 'name username email').populate('gameId', 'gameName').sort({ winnings: -1 }).limit(25).lean(),
    Bet.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: { p: '$playerId', h: { $dateToString: { format: '%Y-%m-%dT%H', date: '$createdAt' } } }, bets: { $sum: 1 }, staked: { $sum: '$amount' } } },
      { $match: { bets: { $gte: t.rapidBetsPerHour } } },
      { $sort: { bets: -1 } },
      { $limit: 25 },
    ]),
    Bet.aggregate([
      { $match: { createdAt: { $gte: since }, status: { $in: ['won', 'lost'] } } },
      { $group: { _id: '$playerId', settled: { $sum: 1 }, won: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] } }, winnings: { $sum: '$winnings' } } },
      { $match: { settled: { $gte: t.highWinRateMinBets } } },
      { $project: { settled: 1, won: 1, winnings: 1, rate: { $divide: ['$won', '$settled'] } } },
      { $match: { rate: { $gte: t.highWinRate } } },
      { $sort: { rate: -1 } },
      { $limit: 25 },
    ]),
    WalletTransaction.find({ type: { $in: ['admin_credit', 'admin_debit', 'promo_bonus'] }, amount: { $gte: t.largeAdjustmentPoints }, createdAt: { $gte: since } })
      .populate('userId', 'name username email').populate('actorId', 'name username').sort({ createdAt: -1 }).limit(25).lean(),
  ]);
  const userIds = [...rapid.map((r) => r._id.p), ...winRates.map((r) => r._id)];
  const users = new Map((await User.find({ _id: { $in: userIds } }).select('name username email').lean()).map((u) => [String(u._id), u]));
  const alerts = [
    ...bigWins.map((b) => ({
      kind: 'large_win', severity: 'medium', at: b.resultAt, user: b.playerId, points: b.winnings,
      message: `Won ${b.winnings.toLocaleString('en-IN')} points on ${b.gameId?.gameName || 'a game'} (${b.betType} ${b.number}, stake ${b.amount.toLocaleString('en-IN')}).`,
    })),
    ...rapid.map((r) => ({
      kind: 'rapid_betting', severity: 'medium', at: new Date(`${r._id.h}:00:00Z`), user: users.get(String(r._id.p)) || { _id: r._id.p }, points: r.staked,
      message: `${r.bets} bets within one hour (${r.staked.toLocaleString('en-IN')} points staked).`,
    })),
    ...winRates.map((r) => ({
      kind: 'high_win_rate', severity: r.rate >= 0.8 ? 'high' : 'medium', at: null, user: users.get(String(r._id)) || { _id: r._id }, points: r.winnings,
      message: `Won ${r.won} of ${r.settled} settled bets (${Math.round(r.rate * 100)}%) in the last ${days} days.`,
    })),
    ...bigAdjust.map((t2) => ({
      kind: 'large_adjustment', severity: 'low', at: t2.createdAt, user: t2.userId, points: t2.amount,
      message: `${t2.type === 'admin_debit' ? 'Removed' : 'Added'} ${t2.amount.toLocaleString('en-IN')} points${t2.actorId ? ` by ${t2.actorId.name}` : ''}${t2.reason ? `: ${t2.reason}` : ''}.`,
    })),
  ].sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
  res.json({ success: true, days, thresholds: t, alerts });
}));

// ---------------------------------------------------------------- Promotions
router.get('/promotions', asyncHandler(async (req, res) => {
  const p = pageOf(req, 50);
  const [total, promotions] = await Promise.all([
    Promotion.countDocuments(),
    Promotion.find().populate('createdBy', 'name username').sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).lean(),
  ]);
  res.json({ success: true, promotions, pagination: paginationOf(p, total) });
}));

const MAX_RECIPIENTS = 10000;

// Grants free points to a group. Each credit is idempotent per promotion and user,
// so a retry or a double click can never credit someone twice.
router.post('/promotions', [
  body('amount').isInt({ min: 1 }).withMessage('Amount must be a positive whole number.').toInt(),
  body('reason').isString().trim().isLength({ min: 3, max: 200 }).withMessage('A reason (3-200 characters) is required.'),
  body('audience').isIn(['all_players', 'all_users', 'selected']).withMessage('Choose who receives the points.'),
  body('userIds').optional().isArray({ max: 500 }).withMessage('Select at most 500 users.'),
  body('userIds.*').optional().isMongoId().withMessage('A selected user ID is invalid.'),
  body('requestId').optional().isString().isLength({ min: 8, max: 64 }),
  validate,
], asyncHandler(async (req, res) => {
  const { amount, reason, audience } = req.body;
  const { points } = await settingsService.getSettings();
  if (!points.promotionsEnabled) throw new AppError(403, 'Promotional campaigns are turned off in Wallet Settings.');
  if (amount > points.maxPromotionPerUser) {
    throw new AppError(400, `The most you can grant per user is ${points.maxPromotionPerUser.toLocaleString('en-IN')} points (Settings > Points).`);
  }
  const filter = { isActive: true, isBlocked: false, isBanned: false };
  if (audience === 'all_players') filter.role = 'player';
  else if (audience === 'all_users') filter.role = { $in: ['player', 'agent'] };
  else {
    if (!req.body.userIds?.length) throw new AppError(400, 'Select at least one user.');
    filter.role = { $in: ['player', 'agent'] };
    filter._id = { $in: req.body.userIds };
  }
  const recipients = await User.find(filter).select('_id').limit(MAX_RECIPIENTS + 1).lean();
  if (!recipients.length) throw new AppError(400, 'No eligible active users match.');
  if (recipients.length > MAX_RECIPIENTS) throw new AppError(400, `A promotion can reach at most ${MAX_RECIPIENTS} users at once.`);

  // A client-supplied requestId makes the whole request safe to retry.
  const requestId = req.body.requestId || crypto.randomUUID();
  const existing = await Promotion.findOne({ requestId }).lean();
  if (existing) return res.json({ success: true, message: 'This promotion was already sent.', promotion: existing });

  let promo;
  try {
    promo = await Promotion.create({
      amount, reason, audience, recipients: recipients.length, createdBy: req.user.userId, requestId,
    });
  } catch (err) {
    if (!isDuplicateKeyError(err)) throw err;
    return res.json({ success: true, message: 'This promotion was already sent.', promotion: await Promotion.findOne({ requestId }).lean() });
  }
  let credited = 0;
  for (const r of recipients) {
    try {
      const done = await changeBalance({
        userId: r._id, type: 'promo_bonus', amount, actorId: req.user.userId, reason, promotionId: promo._id, idempotencyKey: `promo:${promo._id}:${r._id}`,
      });
      if (done) credited += 1;
    } catch (err) {
      if (!isDuplicateKeyError(err)) throw err;
    }
  }
  const finished = await Promotion.findByIdAndUpdate(promo._id, {
    $set: { credited, totalPoints: credited * amount, status: 'completed', completedAt: new Date() },
  }, { new: true }).lean();
  await recordAudit({
    req, action: 'points.promotion', targetType: 'wallet', targetId: promo._id, details: { amount, reason, audience, recipients: recipients.length, credited },
  });
  res.status(201).json({ success: true, message: `${amount.toLocaleString('en-IN')} points sent to ${credited} user(s).`, promotion: finished });
}));

// ---------------------------------------------------------------- Notifications
router.get('/notifications', asyncHandler(async (req, res) => {
  const p = pageOf(req, 50);
  const [total, notifications] = await Promise.all([
    Notification.countDocuments(),
    Notification.find().populate('createdBy', 'name username').sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).lean(),
  ]);
  res.json({ success: true, notifications, pagination: paginationOf(p, total) });
}));

router.post('/notifications', [
  body('title').isString().trim().isLength({ min: 3, max: 80 }).withMessage('Title must be 3-80 characters.'),
  body('body').isString().trim().isLength({ min: 3, max: 500 }).withMessage('Message must be 3-500 characters.'),
  body('audience').optional().isIn(Notification.AUDIENCES).withMessage('Audience is invalid.'),
  body('link').optional({ values: 'falsy' }).isString().trim().matches(/^\/(play|agent|profile)(\/[\w\-/?=&]*)?$/)
    .withMessage('Link must be an in-app path such as /play/games.'),
  body('expiresInDays').optional({ values: 'falsy' }).isInt({ min: 1, max: 90 }).withMessage('Expiry must be 1-90 days.').toInt(),
  validate,
], asyncHandler(async (req, res) => {
  const { title, audience = 'all', link, expiresInDays } = req.body;
  const notification = await Notification.create({
    title, body: req.body.body, audience, link: link || undefined, createdBy: req.user.userId,
    expiresAt: expiresInDays ? new Date(Date.now() + expiresInDays * DAY) : undefined,
  });
  await recordAudit({ req, action: 'notification.send', targetType: 'system', targetId: notification._id, details: { title, audience } });
  res.status(201).json({ success: true, message: 'Notification sent.', notification });
}));

router.delete('/notifications/:id', [param('id').isMongoId().withMessage('Notification ID is invalid.'), validate], asyncHandler(async (req, res) => {
  const n = await Notification.findByIdAndDelete(req.params.id).lean();
  if (!n) throw new AppError(404, 'Notification not found.');
  await recordAudit({ req, action: 'notification.delete', targetType: 'system', targetId: n._id, details: { title: n.title } });
  res.json({ success: true, message: 'Notification deleted.' });
}));

// ---------------------------------------------------------------- Engagement
router.get('/engagement', [
  query('days').optional().isInt({ min: 1, max: 366 }).toInt(),
  query('from').optional().isISO8601().toDate(),
  query('to').optional().isISO8601().toDate(),
  validate,
], asyncHandler(async (req, res) => {
  const to = req.query.to || new Date();
  const from = req.query.from || new Date(to.getTime() - (req.query.days || 30) * DAY);
  if (from >= to) throw new AppError(400, '"from" must be before "to".');
  if (to - from > 366 * DAY) throw new AppError(400, 'Date range cannot exceed 366 days.');
  res.json({ success: true, engagement: await getEngagement({ from, to }) });
}));

// ---------------------------------------------------------------- Activity feed
router.get('/activity', [query('limit').optional().isInt({ min: 1, max: 50 }).toInt(), validate], asyncHandler(async (req, res) => {
  const limit = req.query.limit || 15;
  const [signups, results, audits, wins] = await Promise.all([
    User.find({ role: { $in: ['player', 'agent'] } }).select('name username role createdAt').sort({ createdAt: -1 }).limit(limit).lean(),
    Game.find({ status: 'result_declared' }).select('gameName result resultTime').sort({ resultTime: -1 }).limit(limit).lean(),
    AuditLog.find({ action: { $nin: ['game.declare_result', 'admin.login_failed'] } }).populate('actorId', 'name username').sort({ createdAt: -1 }).limit(limit).lean(),
    Bet.find({ status: 'won' }).populate('playerId', 'name username').populate('gameId', 'gameName').sort({ resultAt: -1 }).limit(limit).lean(),
  ]);
  const items = [
    ...signups.map((u) => ({ kind: 'signup', at: u.createdAt, text: `New ${u.role} registered: ${u.name}`, userId: u._id })),
    ...results.map((g) => ({ kind: 'result', at: g.resultTime, text: `Result declared: ${g.gameName} (Open ${g.result?.openNumber}, Close ${g.result?.closeNumber}, Jodi ${g.result?.jodi})`, gameId: g._id })),
    ...audits.map((a) => ({ kind: 'admin', action: a.action, at: a.createdAt, text: `${a.actorId?.name || 'Admin'}: ${a.action.replace(/[._]/g, ' ')}${a.details?.amount ? ` (${Number(a.details.amount).toLocaleString('en-IN')} pts)` : ''}${a.details?.gameName ? ` · ${a.details.gameName}` : ''}${a.details?.title ? ` · ${a.details.title}` : ''}` })),
    ...wins.map((b) => ({ kind: 'win', at: b.resultAt || b.createdAt, text: `${b.playerId?.name || 'A player'} won ${b.winnings.toLocaleString('en-IN')} pts on ${b.gameId?.gameName || 'a game'}`, userId: b.playerId?._id })),
  ].filter((i) => i.at).sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, limit);
  res.json({ success: true, items });
}));

// ---------------------------------------------------------------- System status
router.get('/system', asyncHandler(async (req, res) => {
  const started = Date.now();
  let dbOk = true;
  try { await mongoose.connection.db.admin().ping(); } catch { dbOk = false; }
  const dbLatencyMs = Date.now() - started;
  const settings = await settingsService.getSettings();
  const now = new Date();
  const [unsettled, overdue, activeGames, openForBets] = await Promise.all([
    Bet.aggregate([
      { $match: { status: 'pending' } },
      { $lookup: { from: 'games', localField: 'gameId', foreignField: '_id', as: 'g', pipeline: [{ $project: { status: 1 } }] } },
      { $match: { 'g.status': { $in: ['result_declared', 'cancelled'] } } },
      { $count: 'n' },
    ]),
    Game.countDocuments({ status: { $in: ['active', 'closed'] }, closingTime: { $lt: new Date(now - HOUR) } }),
    Game.countDocuments({ status: 'active' }),
    Game.countDocuments({ status: 'active', startTime: { $lte: now }, closingTime: { $gt: now } }),
  ]);
  const checks = [
    { key: 'database', label: 'Database', ok: dbOk, detail: dbOk ? `${dbLatencyMs} ms` : 'Not reachable' },
    { key: 'api', label: 'API server', ok: true, detail: `up ${Math.floor(process.uptime() / 3600)}h ${Math.floor((process.uptime() % 3600) / 60)}m` },
    { key: 'settlement', label: 'Settlement', ok: (unsettled[0]?.n || 0) === 0, detail: unsettled[0]?.n ? `${unsettled[0].n} bet(s) need re-settling` : 'All bets settled' },
    { key: 'results', label: 'Results', ok: overdue === 0, detail: overdue ? `${overdue} game(s) past closing time without a result` : 'Nothing overdue' },
    { key: 'maintenance', label: 'Player access', ok: !settings.maintenance.enabled, detail: settings.maintenance.enabled ? 'Maintenance mode is on' : 'Open' },
  ];
  res.json({
    success: true,
    version: pkg.version,
    node: process.version,
    serverTime: now,
    games: { active: activeGames, openForBets },
    checks,
  });
}));

// ---------------------------------------------------------------- Search
router.get('/search', [query('q').isString().trim().isLength({ min: 2, max: 60 }).withMessage('Type at least 2 characters.'), validate], asyncHandler(async (req, res) => {
  const q = req.query.q.trim();
  const rx = new RegExp(escapeRegex(q), 'i');
  const isId = /^[a-f\d]{24}$/i.test(q);
  const [users, games, bets] = await Promise.all([
    User.find({ $or: [{ name: rx }, { username: rx }, { email: rx }, ...(isId ? [{ _id: q }] : [])], role: { $in: ['player', 'agent'] } })
      .select('name username email role isBlocked').limit(6).lean(),
    Game.find({ $or: [{ gameName: rx }, { gameId: rx }, ...(isId ? [{ _id: q }] : [])] }).select('gameName status startTime').sort({ startTime: -1 }).limit(6).lean(),
    Bet.find({ $or: [{ betId: rx }, ...(isId ? [{ _id: q }] : [])] }).select('betId betType number amount status gameId playerId').limit(4).lean(),
  ]);
  res.json({ success: true, users, games, bets });
}));

// ---------------------------------------------------------------- Public (non-admin) helpers
const publicRouter = express.Router();

// GET /api/settings/public - safe settings for login/registration screens and the player app.
publicRouter.get('/settings/public', asyncHandler(async (req, res) => {
  res.json({ success: true, settings: settingsService.publicView(await settingsService.getSettings()) });
}));

// GET /api/notifications - admin messages for the signed-in user's role.
publicRouter.get('/notifications', auth, asyncHandler(async (req, res) => {
  const { notifications: n } = await settingsService.getSettings();
  if (!n.broadcasts) return res.json({ success: true, notifications: [] });
  const audience = req.user.role === 'agent' ? ['all', 'agents'] : req.user.role === 'player' ? ['all', 'players'] : Notification.AUDIENCES;
  const now = new Date();
  const notifications = await Notification.find({
    audience: { $in: audience },
    createdAt: { $gte: new Date(now - 30 * DAY) },
    $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
  }).select('title body link audience createdAt').sort({ createdAt: -1 }).limit(20).lean();
  res.json({ success: true, notifications });
}));

module.exports = { adminRouter: router, publicRouter };
