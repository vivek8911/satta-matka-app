const crypto = require('crypto');
const mongoose = require('mongoose');
const Game = require('../models/Game');
const Bet = require('../models/Bet');
const WalletTransaction = require('../models/WalletTransaction');
const config = require('../config');
const { AppError } = require('../utils/errors');
const { runInTransaction, isDuplicateKeyError } = require('./db');
const { changeBalance } = require('./walletService');
const { getSettings } = require('./settings');

/*
 * Bet rules (play-money points):
 *   open  - one digit 0-9; wins if it equals the declared open digit.   Pays stake x payouts.single
 *   close - one digit 0-9; wins if it equals the declared close digit.  Pays stake x payouts.single
 *   jodi  - two digits 00-99; wins if it equals open digit + close digit. Pays stake x payouts.jodi
 *   haruf - not accepted until its rules are defined; any legacy pending haruf bet is refunded.
 * Payouts are gross (the stake is already deducted when the bet is placed) and rounded down.
 */
const ENABLED_BET_TYPES = ['open', 'close', 'jodi'];
const NUMBER_PATTERNS = { open: /^\d$/, close: /^\d$/, jodi: /^\d{2}$/ };

const newId = (prefix) => `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

const payoutsOf = (game) => ({
  single: game.payouts?.single ?? config.payouts.single,
  jodi: game.payouts?.jodi ?? config.payouts.jodi,
});

// Returns the payout multiplier (0 = lost) or null when there is no rule (refund).
function payoutMultiplier(bet, game) {
  if (game.status === 'cancelled') return null;
  const { openNumber, closeNumber } = game.result || {};
  const payouts = payoutsOf(game);
  switch (bet.betType) {
    case 'open': return bet.number === openNumber ? payouts.single : 0;
    case 'close': return bet.number === closeNumber ? payouts.single : 0;
    case 'jodi': return bet.number === `${openNumber}${closeNumber}` ? payouts.jodi : 0;
    default: return null;
  }
}

async function findGameOr404(gameId, session = null) {
  const game = await Game.findById(gameId).session(session);
  if (!game) throw new AppError(404, 'Game not found.');
  return game;
}

// Atomic status change: succeeds only if the game is currently in one of `from`.
async function transition(gameId, from, to, extraSet = {}) {
  const now = new Date();
  const game = await Game.findOneAndUpdate(
    { _id: gameId, status: { $in: from } },
    { $set: { status: to, updatedAt: now, ...extraSet } },
    { new: true },
  );
  if (game) return game;
  const existing = await findGameOr404(gameId);
  throw new AppError(409, `Game is ${existing.status.replace('_', ' ')}; cannot change it to ${to.replace('_', ' ')}.`);
}

async function createGame({ gameName, description, startTime, closingTime, minBet, maxBet, payouts }) {
  const { games: defaults } = await getSettings();
  const game = new Game({
    gameId: newId('GAME'),
    gameName,
    description,
    startTime,
    closingTime,
    minBet: minBet ?? defaults.defaultMinBet,
    maxBet: maxBet ?? defaults.defaultMaxBet,
    payouts: { single: payouts?.single ?? defaults.payoutSingle, jodi: payouts?.jodi ?? defaults.payoutJodi },
  });
  assertGameSettings(game);
  await game.save();
  return game;
}

function assertGameSettings(game) {
  if (new Date(game.closingTime) <= new Date(game.startTime)) {
    throw new AppError(400, 'Closing time must be after start time.');
  }
  if (game.minBet > game.maxBet) {
    throw new AppError(400, 'Minimum bet cannot be greater than maximum bet.');
  }
}

const EDITABLE_FIELDS = ['gameName', 'description', 'startTime', 'closingTime', 'minBet', 'maxBet'];

async function updateGame(gameId, changes) {
  const game = await findGameOr404(gameId);
  if (game.status !== 'upcoming') {
    throw new AppError(409, 'Only upcoming games can be edited.');
  }
  for (const field of EDITABLE_FIELDS) {
    if (changes[field] !== undefined) game[field] = changes[field];
  }
  if (changes.payouts?.single !== undefined) game.payouts.single = changes.payouts.single;
  if (changes.payouts?.jodi !== undefined) game.payouts.jodi = changes.payouts.jodi;
  assertGameSettings(game);
  game.updatedAt = new Date();
  // Conditional save guards against the game being activated in the meantime.
  const saved = await Game.findOneAndUpdate(
    { _id: gameId, status: 'upcoming' },
    { $set: { ...Object.fromEntries(EDITABLE_FIELDS.map((f) => [f, game[f]])), payouts: game.payouts, updatedAt: game.updatedAt } },
    { new: true },
  );
  if (!saved) throw new AppError(409, 'Only upcoming games can be edited.');
  return saved;
}

async function activateGame(gameId) {
  const game = await findGameOr404(gameId);
  if (game.closingTime <= new Date()) {
    throw new AppError(409, 'Closing time has already passed; edit the game times first.');
  }
  return transition(gameId, ['upcoming'], 'active');
}

// Apply scheduled lifecycle changes atomically. The periodic server job keeps
// stored status current, while API callers also invoke this to cover startup,
// deploys, and requests that land between scheduler ticks.
async function syncScheduledGames(now = new Date()) {
  const [opened, closed] = await Promise.all([
    Game.updateMany(
      { status: 'upcoming', startTime: { $lte: now }, closingTime: { $gt: now } },
      { $set: { status: 'active', updatedAt: now } },
    ),
    Game.updateMany(
      { status: { $in: ['upcoming', 'active'] }, closingTime: { $lte: now } },
      { $set: { status: 'closed', updatedAt: now } },
    ),
  ]);
  return { opened: opened.modifiedCount, closed: closed.modifiedCount };
}

const closeGame = (gameId) => transition(gameId, ['active'], 'closed');

// Takes an active game back to upcoming (betting paused, editable again).
// Only while no bets exist, so nobody's bet can be affected by later edits.
async function deactivateGame(gameId) {
  if (await Bet.exists({ gameId })) {
    throw new AppError(409, 'This game already has bets. Close it (or cancel it to refund everyone) instead.');
  }
  const game = await transition(gameId, ['active'], 'upcoming');
  if (await Bet.exists({ gameId })) {
    // A bet slipped in during the switch: put the game back.
    await Game.updateOne({ _id: gameId, status: 'upcoming' }, { $set: { status: 'active' } });
    throw new AppError(409, 'A bet was just placed on this game. Close it instead.');
  }
  return game;
}

// Participation, prediction distribution and settlement summary for one game.
async function gameStats(gameId) {
  const game = await findGameOr404(gameId);
  const id = game._id;
  const [totals, byType, byNumber] = await Promise.all([
    Bet.aggregate([
      { $match: { gameId: id } },
      {
        $group: {
          _id: null,
          bets: { $sum: 1 },
          players: { $addToSet: '$playerId' },
          staked: { $sum: '$amount' },
          pending: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
          won: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] } },
          lost: { $sum: { $cond: [{ $eq: ['$status', 'lost'] }, 1, 0] } },
          refunded: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
          paidOut: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, '$winnings', 0] } },
          refundedPoints: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, '$amount', 0] } },
        },
      },
      { $project: { _id: 0, bets: 1, players: { $size: '$players' }, staked: 1, pending: 1, won: 1, lost: 1, refunded: 1, paidOut: 1, refundedPoints: 1 } },
    ]),
    Bet.aggregate([
      { $match: { gameId: id } },
      { $group: { _id: '$betType', bets: { $sum: 1 }, staked: { $sum: '$amount' }, players: { $addToSet: '$playerId' } } },
      { $project: { _id: 0, betType: '$_id', bets: 1, staked: 1, players: { $size: '$players' } } },
      { $sort: { betType: 1 } },
    ]),
    Bet.aggregate([
      { $match: { gameId: id, status: { $ne: 'cancelled' } } },
      { $group: { _id: { t: '$betType', n: '$number' }, bets: { $sum: 1 }, staked: { $sum: '$amount' } } },
      { $project: { _id: 0, betType: '$_id.t', number: '$_id.n', bets: 1, staked: 1 } },
    ]),
  ]);

  const t = totals[0] || { bets: 0, players: 0, staked: 0, pending: 0, won: 0, lost: 0, refunded: 0, paidOut: 0, refundedPoints: 0 };
  const payouts = payoutsOf(game);
  const digits = (type) => [...Array(10).keys()].map(String).map((n) => {
    const row = byNumber.find((r) => r.betType === type && r.number === n);
    return {
      number: n, bets: row?.bets || 0, staked: row?.staked || 0, potentialPayout: Math.floor((row?.staked || 0) * payouts.single),
    };
  });
  const jodi = byNumber.filter((r) => r.betType === 'jodi')
    .map((r) => ({ ...r, potentialPayout: Math.floor(r.staked * payouts.jodi) }))
    .sort((a, b) => b.staked - a.staked || a.number.localeCompare(b.number));

  return {
    game,
    participation: t,
    byType,
    distribution: { open: digits('open'), close: digits('close'), jodiTop: jodi.slice(0, 20), jodiNumbers: jodi.length },
    settlement: {
      status: game.status,
      settledAt: game.settlement?.settledAt || null,
      won: t.won,
      lost: t.lost,
      refunded: t.refunded,
      pending: t.pending,
      paidOut: t.paidOut,
      refundedPoints: t.refundedPoints,
      net: t.staked - t.refundedPoints - t.paidOut,
    },
  };
}

function validateBet({ betType, number }) {
  if (!ENABLED_BET_TYPES.includes(betType)) {
    throw new AppError(400, `Bet type must be one of: ${ENABLED_BET_TYPES.join(', ')}.`);
  }
  if (typeof number !== 'string' || !NUMBER_PATTERNS[betType].test(number)) {
    throw new AppError(400, betType === 'jodi'
      ? 'A jodi number must be two digits (00-99).'
      : 'An open or close number must be a single digit (0-9).');
  }
}

async function placeBet({ playerId, agentId, gameId, betType, number, amount }) {
  validateBet({ betType, number });

  await syncScheduledGames();
  const game = await findGameOr404(gameId);
  const now = new Date();
  if (game.status !== 'active') throw new AppError(409, 'Betting is not open for this game.');
  if (now < game.startTime) throw new AppError(409, 'Betting has not started for this game yet.');
  if (now >= game.closingTime) throw new AppError(409, 'Betting has closed for this game.');
  if (amount < game.minBet || amount > game.maxBet) {
    throw new AppError(400, `Bet amount must be between ${game.minBet} and ${game.maxBet} points.`);
  }

  const betObjectId = new mongoose.Types.ObjectId();
  const betDoc = {
    _id: betObjectId,
    betId: newId('BET'),
    gameId: game._id,
    playerId,
    agentId: agentId || undefined,
    betType,
    number,
    amount,
  };

  return runInTransaction(async (session) => {
    const debit = await changeBalance({
      userId: playerId,
      type: 'bet_stake',
      amount,
      session,
      betId: betObjectId,
      gameId: game._id,
      actorId: playerId,
    });
    if (!debit) throw new AppError(400, 'Insufficient balance');

    let betCreated = false;
    try {
      const [bet] = await Bet.create([betDoc], { session });
      betCreated = true;
      // Re-check status atomically: the game may have closed since we read it.
      const updated = await Game.findOneAndUpdate(
        { _id: game._id, status: 'active', closingTime: { $gt: new Date() } },
        { $inc: { totalBets: 1, totalAmount: amount } },
        { session, new: true },
      );
      if (!updated) throw new AppError(409, 'Betting has closed for this game.');
      return { bet, balance: debit.user.wallet.balance };
    } catch (err) {
      if (!session) {
        // No transaction: undo manually. The refund is a real ledger entry.
        if (betCreated) await Bet.deleteOne({ _id: betObjectId });
        await changeBalance({
          userId: playerId,
          type: 'bet_refund',
          amount,
          betId: betObjectId,
          gameId: game._id,
          reason: 'Bet could not be placed',
          idempotencyKey: `bet_refund:${betObjectId}`,
        });
      }
      throw err;
    }
  });
}

// Settles one pending bet. Safe to call repeatedly: the bet status change is
// conditional on 'pending' and each credit has an idempotency key.
async function settleBet(bet, game) {
  const multiplier = payoutMultiplier(bet, game);
  const resultAt = new Date();

  return runInTransaction(async (session) => {
    if (multiplier === null) {
      const updated = await Bet.findOneAndUpdate(
        { _id: bet._id, status: 'pending' },
        { $set: { status: 'cancelled', isWon: false, winnings: 0, resultAt } },
        { session, new: true },
      );
      if (!updated) return 'skipped';
      await creditOnce({ bet, game, type: 'bet_refund', amount: bet.amount, session });
      return 'refunded';
    }

    if (multiplier > 0) {
      const winnings = Math.floor(bet.amount * multiplier);
      const updated = await Bet.findOneAndUpdate(
        { _id: bet._id, status: 'pending' },
        { $set: { status: 'won', isWon: true, winnings, payout: multiplier, resultAt } },
        { session, new: true },
      );
      if (!updated) return 'skipped';
      await creditOnce({ bet, game, type: 'bet_win', amount: winnings, session });
      return 'won';
    }

    const updated = await Bet.findOneAndUpdate(
      { _id: bet._id, status: 'pending' },
      { $set: { status: 'lost', isWon: false, winnings: 0, payout: 0, resultAt } },
      { session, new: true },
    );
    return updated ? 'lost' : 'skipped';
  });
}

async function creditOnce({ bet, game, type, amount, session = null }) {
  if (amount <= 0) return;
  try {
    await changeBalance({
      userId: bet.playerId,
      type,
      amount,
      session,
      betId: bet._id,
      gameId: game._id,
      reason: type === 'bet_refund' ? `Refund: ${game.gameName}` : `Win: ${game.gameName}`,
      idempotencyKey: `${type}:${bet._id}`,
    });
  } catch (err) {
    if (!isDuplicateKeyError(err)) throw err; // already credited
  }
}

// Pays any settled bet whose credit is missing (only possible after a crash
// mid-settlement on a deployment without transactions).
async function reconcileCredits(game) {
  const settled = await Bet.find({
    gameId: game._id,
    $or: [{ status: 'won', winnings: { $gt: 0 } }, { status: 'cancelled' }],
  }).lean();
  if (!settled.length) return 0;

  const keys = settled.map((b) => (b.status === 'won' ? `bet_win:${b._id}` : `bet_refund:${b._id}`));
  const existing = new Set((await WalletTransaction.find({ idempotencyKey: { $in: keys } })
    .select('idempotencyKey').lean()).map((t) => t.idempotencyKey));

  let repaired = 0;
  for (const bet of settled) {
    const type = bet.status === 'won' ? 'bet_win' : 'bet_refund';
    if (existing.has(`${type}:${bet._id}`)) continue;
    await creditOnce({ bet, game, type, amount: type === 'bet_win' ? bet.winnings : bet.amount });
    repaired += 1;
  }
  return repaired;
}

// Settles every pending bet of a declared or cancelled game, then recomputes totals.
async function settleGame(gameId) {
  const game = await findGameOr404(gameId);
  if (!['result_declared', 'cancelled'].includes(game.status)) {
    throw new AppError(409, 'Only games with a declared result or cancelled games can be settled.');
  }

  const counts = { won: 0, lost: 0, refunded: 0, skipped: 0 };
  const pending = await Bet.find({ gameId: game._id, status: 'pending' }).lean();
  for (const bet of pending) {
    counts[await settleBet(bet, game)] += 1;
  }
  const repaired = await reconcileCredits(game);

  const [totals] = await Bet.aggregate([
    { $match: { gameId: game._id } },
    {
      $group: {
        _id: null,
        won: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] } },
        lost: { $sum: { $cond: [{ $eq: ['$status', 'lost'] }, 1, 0] } },
        refunded: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
        totalWinnings: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, '$winnings', 0] } },
      },
    },
  ]);

  const updated = await Game.findByIdAndUpdate(game._id, {
    $set: {
      totalWinnings: totals?.totalWinnings || 0,
      'settlement.settledAt': new Date(),
      'settlement.wonBets': totals?.won || 0,
      'settlement.lostBets': totals?.lost || 0,
      'settlement.refundedBets': totals?.refunded || 0,
      updatedAt: new Date(),
    },
  }, { new: true });

  return { game: updated, settledNow: counts, repairedCredits: repaired };
}

async function declareResult({ gameId, openNumber, closeNumber, declaredBy }) {
  if (!/^\d$/.test(openNumber) || !/^\d$/.test(closeNumber)) {
    throw new AppError(400, 'Open and close numbers must each be a single digit (0-9).');
  }
  const now = new Date();
  // Atomic: only one declaration can ever succeed for a game.
  const game = await Game.findOneAndUpdate(
    { _id: gameId, status: { $in: ['active', 'closed'] } },
    {
      $set: {
        status: 'result_declared',
        'result.openNumber': openNumber,
        'result.closeNumber': closeNumber,
        'result.jodi': `${openNumber}${closeNumber}`,
        'result.declaredBy': declaredBy,
        resultTime: now,
        updatedAt: now,
      },
    },
    { new: true },
  );

  if (!game) {
    const existing = await findGameOr404(gameId);
    if (existing.status === 'result_declared') {
      throw new AppError(409, 'Result has already been declared for this game.');
    }
    throw new AppError(409, `Cannot declare a result for a game that is ${existing.status}.`);
  }

  return settleGame(game._id);
}

async function cancelGame(gameId) {
  await transition(gameId, ['upcoming', 'active', 'closed'], 'cancelled');
  return settleGame(gameId);
}

module.exports = {
  ENABLED_BET_TYPES,
  createGame,
  updateGame,
  activateGame,
  syncScheduledGames,
  closeGame,
  deactivateGame,
  gameStats,
  cancelGame,
  declareResult,
  settleGame,
  placeBet,
  payoutMultiplier,
};
