const express = require('express');
const { query } = require('express-validator');
const Bet = require('../models/Bet');
const User = require('../models/User');
const auth = require('../middleware/auth');
const validate = require('../middleware/validate');
const { asyncHandler } = require('../utils/errors');

const router = express.Router();

const PERIOD_DAYS = { week: 7, month: 30, all: null };

// "Asha Verma" -> "Asha V." Only a short display name is shared with other players;
// never email, username, phone or agent.
function displayName(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Player';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

// Players ranked by points won on settled bets in the period (ties: more wins, then fewer bets).
router.get('/', auth, [
  query('period').optional().isIn(Object.keys(PERIOD_DAYS)),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  validate,
], asyncHandler(async (req, res) => {
  const period = req.query.period || 'week';
  const limit = req.query.limit || 50;
  const days = PERIOD_DAYS[period];

  const match = { status: { $in: ['won', 'lost'] } };
  if (days) match.createdAt = { $gte: new Date(Date.now() - days * 24 * 60 * 60 * 1000) };

  const grouped = await Bet.aggregate([
    { $match: match },
    {
      $group: {
        _id: '$playerId',
        bets: { $sum: 1 },
        wins: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] } },
        staked: { $sum: '$amount' },
        pointsWon: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, '$winnings', 0] } },
      },
    },
    { $sort: { pointsWon: -1, wins: -1, bets: 1, _id: 1 } },
  ]);

  // Blocked, banned or deactivated players are left out of the ranking.
  const users = await User.find({ _id: { $in: grouped.map((g) => g._id) }, role: 'player' })
    .select('name isActive isBlocked isBanned').lean();
  const byId = new Map(users.filter((u) => u.isActive !== false && !u.isBlocked && !u.isBanned)
    .map((u) => [String(u._id), u]));

  const ranked = grouped
    .filter((g) => byId.has(String(g._id)))
    .map((g, i) => ({
      rank: i + 1,
      name: displayName(byId.get(String(g._id)).name),
      isYou: String(g._id) === String(req.user.userId),
      bets: g.bets,
      wins: g.wins,
      winRate: g.bets ? g.wins / g.bets : 0,
      pointsWon: g.pointsWon,
      net: g.pointsWon - g.staked,
    }));

  res.json({
    success: true,
    period,
    leaders: ranked.slice(0, limit),
    you: ranked.find((r) => r.isYou) || null,
    totalPlayers: ranked.length,
  });
}));

module.exports = router;
module.exports.displayName = displayName;
