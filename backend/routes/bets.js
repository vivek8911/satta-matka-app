const express = require('express');
const mongoose = require('mongoose');
const { body, param, query } = require('express-validator');
const Bet = require('../models/Bet');
const User = require('../models/User');
const auth = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');
const validate = require('../middleware/validate');
const { AppError, asyncHandler } = require('../utils/errors');
const { placeBet } = require('../services/gameService');

const router = express.Router();

const validateBetBody = [
  body('gameId').isMongoId().withMessage('Game ID is invalid.'),
  body('betType').isString().withMessage('Bet type is required.'),
  body('number').isString().trim().withMessage('Number must be a string, e.g. "5" or "57".'),
  body('amount').isInt({ min: 1 }).withMessage('Amount must be a positive whole number of points.').toInt(),
  validate,
];

const placeBetHandler = asyncHandler(async (req, res) => {
  const { gameId, betType, number, amount } = req.body;
  const { bet, balance } = await placeBet({
    playerId: req.user.userId,
    agentId: req.user.agentId,
    gameId,
    betType,
    number,
    amount,
  });

  res.status(201).json({
    success: true,
    message: 'Bet placed successfully',
    bet,
    wallet: { balance },
  });
});

// Place bet (players only). POST /api/bets/place is kept for existing clients.
router.post('/', auth, requireRole('player'), validateBetBody, placeBetHandler);
router.post('/place', auth, requireRole('player'), validateBetBody, placeBetHandler);

const listQuery = [
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('status').optional().isIn(['pending', 'won', 'lost', 'cancelled']),
  query('gameId').optional().isMongoId().withMessage('Game ID is invalid.'),
  validate,
];

async function listBets(filter, req) {
  const page = req.query.page || 1;
  const limit = req.query.limit || 20;
  if (req.query.status) filter.status = req.query.status;
  if (req.query.gameId) filter.gameId = new mongoose.Types.ObjectId(req.query.gameId);
  const [total, bets] = await Promise.all([
    Bet.countDocuments(filter),
    Bet.find(filter)
      .populate('gameId', 'gameName status result closingTime')
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
  ]);
  return { bets, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

// The caller's own totals: counts by status, points staked and points won.
router.get('/me/stats', auth, asyncHandler(async (req, res) => {
  const rows = await Bet.aggregate([
    { $match: { playerId: new mongoose.Types.ObjectId(req.user.userId) } },
    { $group: { _id: '$status', count: { $sum: 1 }, staked: { $sum: '$amount' }, winnings: { $sum: '$winnings' } } },
  ]);
  const stats = {
    total: 0, pending: 0, won: 0, lost: 0, cancelled: 0, staked: 0, winnings: 0,
  };
  rows.forEach((r) => {
    stats[r._id] = r.count;
    stats.total += r.count;
    if (r._id !== 'cancelled') stats.staked += r.staked;
    if (r._id === 'won') stats.winnings += r.winnings;
  });
  const settled = stats.won + stats.lost;
  stats.winRate = settled ? stats.won / settled : 0;
  res.json({ success: true, stats });
}));

// The caller's own bets.
router.get('/me', auth, listQuery, asyncHandler(async (req, res) => {
  res.json({ success: true, ...(await listBets({ playerId: req.user.userId }, req)) });
}));

// A specific player's bets: the player themself, their agent, or an admin.
router.get('/player/:playerId', auth, [param('playerId').isMongoId().withMessage('Player ID is invalid.'), ...listQuery], asyncHandler(async (req, res) => {
  const { playerId } = req.params;
  const { role, userId } = req.user;

  if (role !== 'admin' && playerId !== userId) {
    const isAgentOfPlayer = role === 'agent'
      && await User.exists({ _id: playerId, agentId: userId });
    if (!isAgentOfPlayer) throw new AppError(403, 'You do not have access to this resource.');
  }

  res.json({ success: true, ...(await listBets({ playerId }, req)) });
}));

module.exports = router;
