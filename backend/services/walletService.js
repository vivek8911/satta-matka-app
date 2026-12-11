const crypto = require('crypto');
const User = require('../models/User');
const WalletTransaction = require('../models/WalletTransaction');
const { AppError } = require('../utils/errors');

const { CREDIT_TYPES, DEBIT_TYPES } = WalletTransaction;

// 40 random bits per day: collisions are practically impossible and the unique index rejects any.
const newTransactionId = (now = new Date()) => `TXN-${now.toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

const isPositivePoints = (amount) => Number.isSafeInteger(amount) && amount > 0;

/**
 * The only way to change a points balance.
 *
 * Applies the change with a single atomic findOneAndUpdate (debits require
 * balance >= amount in the same query, so concurrent requests can never
 * overspend), then writes the matching ledger entry.
 *
 * Returns { user, transaction }, or null when the user filter did not match
 * (user missing, insufficient balance, or a caller-supplied condition failed).
 *
 * Pass `session` to run inside a MongoDB transaction. Without a session, a
 * failed ledger write reverses the balance change so the two stay consistent.
 */
async function changeBalance({
  userId,
  type,
  amount,
  session = null,
  userFilter = {},
  userSet = {},
  betId,
  gameId,
  actorId,
  reason,
  idempotencyKey,
  promotionId,
}) {
  if (!isPositivePoints(amount)) {
    throw new AppError(400, 'Amount must be a positive whole number of points.');
  }

  let direction;
  if (CREDIT_TYPES.includes(type)) direction = 'credit';
  else if (DEBIT_TYPES.includes(type)) direction = 'debit';
  else throw new Error(`Unknown wallet transaction type: ${type}`);

  const delta = direction === 'credit' ? amount : -amount;
  const filter = { _id: userId, ...userFilter };
  if (direction === 'debit') {
    filter['wallet.balance'] = { $gte: amount };
  }

  const inc = { 'wallet.balance': delta };
  if (type === 'bet_win') inc['wallet.winnings'] = amount;

  const user = await User.findOneAndUpdate(
    filter,
    { $inc: inc, $set: { updatedAt: new Date(), ...userSet } },
    { new: true, session, projection: { wallet: 1, role: 1, name: 1, username: 1 } },
  );
  if (!user) return null;

  const balanceAfter = user.wallet.balance;
  try {
    const [transaction] = await WalletTransaction.create([{
      userId,
      type,
      direction,
      amount,
      balanceBefore: balanceAfter - delta,
      balanceAfter,
      transactionId: newTransactionId(),
      betId,
      gameId,
      actorId,
      reason,
      idempotencyKey,
      promotionId,
    }], { session });
    return { user, transaction };
  } catch (err) {
    if (!session) {
      const undo = Object.fromEntries(Object.entries(inc).map(([key, value]) => [key, -value]));
      await User.updateOne({ _id: userId }, { $inc: undo });
    }
    throw err;
  }
}

async function getBalance(userId) {
  const user = await User.findById(userId).select('wallet lastDailyBonusAt').lean();
  return user ? user.wallet : null;
}

module.exports = {
  changeBalance, getBalance, isPositivePoints, newTransactionId,
};
