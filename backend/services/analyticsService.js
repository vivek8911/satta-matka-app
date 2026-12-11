const User = require('../models/User');
const Bet = require('../models/Bet');
const Game = require('../models/Game');
const WalletTransaction = require('../models/WalletTransaction');
const UserActivity = require('../models/UserActivity');
const config = require('../config');

const ISSUE_TYPES = ['signup_bonus', 'daily_bonus', 'admin_credit', 'promo_bonus', 'withdrawal_refund'];
const REMOVE_TYPES = ['admin_debit', 'player_withdrawal', 'withdrawal_hold'];
const NON_ADMIN = { $in: ['player', 'agent'] };

// Calendar days (YYYY-MM-DD in `timezone`) covering [from, to).
function dayKeys(from, to, timezone) {
  const format = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const keys = new Set();
  for (let t = from.getTime(); t < to.getTime(); t += 6 * 60 * 60 * 1000) {
    keys.add(format.format(new Date(t)));
  }
  keys.add(format.format(new Date(to.getTime() - 1)));
  return [...keys].sort();
}

const sumWhere = (field, condition) => ({ $sum: { $cond: [condition, field, 0] } });

async function getAnalytics({ from, to }) {
  const timezone = config.analyticsTimezone;
  const inRange = { $gte: from, $lt: to };
  const day = (field) => ({ $dateToString: { format: '%Y-%m-%d', date: field, timezone } });
  const isWon = { $eq: ['$status', 'won'] };

  const [
    usersByRole,
    blockedUsers,
    newUsersByDay,
    betsByDay,
    betTypes,
    ledgerByDay,
    ledgerByType,
    activePlayers,
    topGames,
    topPlayers,
    gamesByStatus,
    circulation,
  ] = await Promise.all([
    User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
    User.countDocuments({ role: NON_ADMIN, $or: [{ isActive: false }, { isBlocked: true }, { isBanned: true }] }),
    User.aggregate([
      { $match: { role: NON_ADMIN, createdAt: inRange } },
      { $group: { _id: day('$createdAt'), count: { $sum: 1 } } },
    ]),
    Bet.aggregate([
      { $match: { createdAt: inRange } },
      {
        $group: {
          _id: day('$createdAt'),
          bets: { $sum: 1 },
          staked: { $sum: '$amount' },
          paidOut: sumWhere('$winnings', isWon),
          bettors: { $addToSet: '$playerId' },
        },
      },
      { $project: { bets: 1, staked: 1, paidOut: 1, bettors: { $size: '$bettors' } } },
    ]),
    Bet.aggregate([
      { $match: { createdAt: inRange } },
      {
        $group: {
          _id: '$betType',
          bets: { $sum: 1 },
          staked: { $sum: '$amount' },
          paidOut: sumWhere('$winnings', isWon),
          won: sumWhere(1, isWon),
          settled: sumWhere(1, { $in: ['$status', ['won', 'lost']] }),
        },
      },
      { $sort: { staked: -1 } },
    ]),
    WalletTransaction.aggregate([
      { $match: { createdAt: inRange, type: { $in: [...ISSUE_TYPES, ...REMOVE_TYPES] } } },
      {
        $group: {
          _id: day('$createdAt'),
          issued: sumWhere('$amount', { $in: ['$type', ISSUE_TYPES] }),
          removed: sumWhere('$amount', { $in: ['$type', REMOVE_TYPES] }),
        },
      },
    ]),
    WalletTransaction.aggregate([
      { $match: { createdAt: inRange } },
      { $group: { _id: '$type', count: { $sum: 1 }, amount: { $sum: '$amount' } } },
      { $sort: { amount: -1 } },
    ]),
    Bet.aggregate([
      { $match: { createdAt: inRange } },
      { $group: { _id: '$playerId' } },
      { $count: 'count' },
    ]),
    Bet.aggregate([
      { $match: { createdAt: inRange } },
      { $group: { _id: '$gameId', bets: { $sum: 1 }, staked: { $sum: '$amount' }, paidOut: sumWhere('$winnings', isWon) } },
      { $sort: { staked: -1 } },
      { $limit: 10 },
      { $lookup: { from: 'games', localField: '_id', foreignField: '_id', as: 'game' } },
      { $unwind: { path: '$game', preserveNullAndEmptyArrays: true } },
      { $project: { _id: 0, gameId: '$_id', gameName: '$game.gameName', status: '$game.status', bets: 1, staked: 1, paidOut: 1 } },
    ]),
    Bet.aggregate([
      { $match: { createdAt: inRange } },
      { $group: { _id: '$playerId', bets: { $sum: 1 }, staked: { $sum: '$amount' }, paidOut: sumWhere('$winnings', isWon) } },
      { $sort: { staked: -1 } },
      { $limit: 10 },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
      { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 0, userId: '$_id', name: '$user.name', username: '$user.username', balance: '$user.wallet.balance', bets: 1, staked: 1, paidOut: 1,
        },
      },
    ]),
    Game.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    User.aggregate([
      { $match: { role: NON_ADMIN } },
      { $group: { _id: null, total: { $sum: '$wallet.balance' }, holders: { $sum: { $cond: [{ $gt: ['$wallet.balance', 0] }, 1, 0] } } } },
    ]),
  ]);

  const byKey = (rows) => Object.fromEntries(rows.map((r) => [r._id, r]));
  const newUsersMap = byKey(newUsersByDay);
  const betsMap = byKey(betsByDay);
  const ledgerMap = byKey(ledgerByDay);

  const daily = dayKeys(from, to, timezone).map((date) => {
    const staked = betsMap[date]?.staked || 0;
    const paidOut = betsMap[date]?.paidOut || 0;
    return {
      date,
      newUsers: newUsersMap[date]?.count || 0,
      bets: betsMap[date]?.bets || 0,
      bettors: betsMap[date]?.bettors || 0,
      staked,
      paidOut,
      net: staked - paidOut,
      issued: ledgerMap[date]?.issued || 0,
      removed: ledgerMap[date]?.removed || 0,
    };
  });

  const roleCounts = Object.fromEntries(usersByRole.map((r) => [r._id, r.count]));
  const totalsOf = (key) => daily.reduce((sum, d) => sum + d[key], 0);
  const staked = totalsOf('staked');
  const paidOut = totalsOf('paidOut');
  const settledBets = betTypes.reduce((s, t) => s + t.settled, 0);
  const wonBets = betTypes.reduce((s, t) => s + t.won, 0);

  return {
    range: { from, to, timezone },
    summary: {
      users: {
        total: usersByRole.reduce((s, r) => s + r.count, 0),
        players: roleCounts.player || 0,
        agents: roleCounts.agent || 0,
        admins: roleCounts.admin || 0,
        blocked: blockedUsers,
        newInRange: totalsOf('newUsers'),
        activePlayersInRange: activePlayers[0]?.count || 0,
      },
      bets: {
        count: totalsOf('bets'),
        staked,
        paidOut,
        net: staked - paidOut,
        settled: settledBets,
        won: wonBets,
        winRate: settledBets ? wonBets / settledBets : 0,
      },
      points: {
        issued: totalsOf('issued'),
        removed: totalsOf('removed'),
        inCirculation: circulation[0]?.total || 0,
        holders: circulation[0]?.holders || 0,
      },
      games: Object.fromEntries(gamesByStatus.map((g) => [g._id, g.count])),
    },
    daily,
    betTypes: betTypes.map(({ _id, ...rest }) => ({ betType: _id, ...rest })),
    ledger: ledgerByType.map(({ _id, ...rest }) => ({ type: _id, ...rest })),
    topGames,
    topPlayers,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const addDays = (key, n) => {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// Engagement from per-day activity rows (players and agents only):
// daily active users split into new vs returning, DAU/WAU/MAU, stickiness,
// weekly rollups and D1/D7/D30 retention of users who registered in the range.
async function getEngagement({ from, to }) {
  const timezone = config.analyticsTimezone;
  const days = dayKeys(from, to, timezone);
  const firstDay = days[0];
  const lastDay = days[days.length - 1];
  const windowStart = addDays(lastDay, -29) < firstDay ? addDays(lastDay, -29) : firstDay;
  const day = (field) => ({ $dateToString: { format: '%Y-%m-%d', date: field, timezone } });

  const [activityRows, cohortUsers] = await Promise.all([
    UserActivity.aggregate([
      { $match: { day: { $gte: windowStart, $lte: lastDay }, role: NON_ADMIN } },
      { $lookup: { from: 'users', localField: 'userId', foreignField: '_id', as: 'u', pipeline: [{ $project: { createdAt: 1 } }] } },
      { $unwind: '$u' },
      { $project: { _id: 0, userId: 1, day: 1, joinedDay: day('$u.createdAt') } },
    ]),
    User.find({ role: NON_ADMIN, createdAt: { $gte: from, $lt: to } }).select('_id createdAt').limit(20000).lean(),
  ]);

  const byDay = new Map();
  activityRows.forEach((r) => {
    if (!byDay.has(r.day)) byDay.set(r.day, []);
    byDay.get(r.day).push(r);
  });
  const distinctIn = (start, end) => new Set(activityRows.filter((r) => r.day >= start && r.day <= end).map((r) => String(r.userId))).size;

  const daily = days.map((date) => {
    const rows = byDay.get(date) || [];
    const fresh = rows.filter((r) => r.joinedDay === date).length;
    return { date, active: rows.length, new: fresh, returning: rows.length - fresh };
  });

  const weekly = [];
  for (let i = 0; i < days.length; i += 7) {
    const chunk = days.slice(i, i + 7);
    weekly.push({ weekStart: chunk[0], weekEnd: chunk[chunk.length - 1], active: distinctIn(chunk[0], chunk[chunk.length - 1]) });
  }

  const dau = (byDay.get(lastDay) || []).length;
  const wau = distinctIn(addDays(lastDay, -6), lastDay);
  const mau = distinctIn(addDays(lastDay, -29), lastDay);
  const avgDau = daily.length ? daily.reduce((s, d) => s + d.active, 0) / daily.length : 0;

  // Retention: share of the cohort active N days after joining (only users old enough).
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const today = fmt.format(new Date());
  const cohortIds = cohortUsers.map((u) => u._id);
  const cohortActivity = cohortIds.length
    ? await UserActivity.find({ userId: { $in: cohortIds } }).select('userId day').lean()
    : [];
  const activeSet = new Set(cohortActivity.map((a) => `${a.userId}|${a.day}`));
  const retention = [1, 7, 30].map((n) => {
    let eligible = 0;
    let retained = 0;
    cohortUsers.forEach((u) => {
      const target = addDays(fmt.format(u.createdAt), n);
      if (target > today) return;
      eligible += 1;
      if (activeSet.has(`${u._id}|${target}`)) retained += 1;
    });
    return { day: n, eligible, retained, rate: eligible ? retained / eligible : null };
  });

  return {
    daily,
    weekly,
    dau,
    wau,
    mau,
    avgDau,
    stickiness: mau ? avgDau / mau : 0,
    totalActiveInRange: distinctIn(firstDay, lastDay),
    newActiveInRange: daily.reduce((s, d) => s + d.new, 0),
    cohortSize: cohortUsers.length,
    retention,
  };
}

module.exports = { getAnalytics, getEngagement, dayKeys, DAY_MS };
