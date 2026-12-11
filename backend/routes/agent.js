const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const Bet = require('../models/Bet');
const auth = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');
const { AppError, asyncHandler } = require('../utils/errors');

const router = express.Router();

router.use(auth, requireRole('agent'));

// What an agent may see about their own players: no email, phone, KYC or password.
const PLAYER_FIELDS = '_id name username wallet.balance isActive isBlocked isBanned createdAt';

// Get agent dashboard
router.get('/dashboard', asyncHandler(async (req, res) => {
  const agentId = new mongoose.Types.ObjectId(req.user.userId);

  const [agent, players, betStats, recentBets] = await Promise.all([
    User.findById(agentId).select('name email wallet').lean(),
    User.find({ agentId }).select(PLAYER_FIELDS).sort({ createdAt: -1 }).lean(),
    Bet.aggregate([
      { $match: { agentId } },
      {
        $group: {
          _id: null,
          totalBets: { $sum: 1 },
          totalAmount: { $sum: '$amount' },
          totalWinnings: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, '$winnings', 0] } },
        },
      },
    ]),
    Bet.find({ agentId })
      .populate('playerId', 'name username')
      .populate('gameId', 'gameName status')
      .sort({ createdAt: -1 })
      .limit(10)
      .lean(),
  ]);
  if (!agent) throw new AppError(404, 'Agent not found.');

  res.json({
    success: true,
    agent: {
      id: agent._id,
      name: agent.name,
      email: agent.email,
      wallet: agent.wallet,
    },
    stats: {
      totalPlayers: players.length,
      totalBets: betStats[0]?.totalBets || 0,
      totalAmount: betStats[0]?.totalAmount || 0,
      totalWinnings: betStats[0]?.totalWinnings || 0,
    },
    players,
    recentBets,
  });
}));

// Get agent's players
router.get('/players', asyncHandler(async (req, res) => {
  const players = await User.find({ agentId: req.user.userId }).select(PLAYER_FIELDS).sort({ createdAt: -1 }).lean();
  res.json({ success: true, players });
}));

module.exports = router;
