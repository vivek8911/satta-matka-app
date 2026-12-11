const mongoose = require('mongoose');

// Append-only ledger: one entry for every change to a user's points balance.
const CREDIT_TYPES = ['signup_bonus', 'daily_bonus', 'admin_credit', 'promo_bonus', 'bet_win', 'bet_refund', 'withdrawal_refund'];
const DEBIT_TYPES = ['admin_debit', 'bet_stake', 'player_withdrawal', 'withdrawal_hold'];
const TRANSACTION_TYPES = [...CREDIT_TYPES, ...DEBIT_TYPES];

const walletTransactionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, enum: TRANSACTION_TYPES, required: true },
  direction: { type: String, enum: ['credit', 'debit'], required: true },
  amount: { type: Number, required: true, min: 1 }, // always positive; see direction
  balanceBefore: { type: Number, required: true },
  balanceAfter: { type: Number, required: true },

  betId: { type: mongoose.Schema.Types.ObjectId, ref: 'Bet' },
  gameId: { type: mongoose.Schema.Types.ObjectId, ref: 'Game' },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, // who caused it (admin, the user, system=null)
  reason: { type: String, maxlength: 300 },
  promotionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Promotion' },

  // Human-readable unique reference, e.g. TXN-20261206-7F3A9C21E4 (older entries may not have one).
  transactionId: { type: String },

  // Prevents the same logical operation (e.g. paying one winning bet) being applied twice.
  idempotencyKey: { type: String },

  createdAt: { type: Date, default: Date.now },
});

walletTransactionSchema.index({ idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });
walletTransactionSchema.index({ transactionId: 1 }, { unique: true, partialFilterExpression: { transactionId: { $type: 'string' } } });
walletTransactionSchema.index({ userId: 1, createdAt: -1 });
walletTransactionSchema.index({ type: 1, createdAt: -1 });
walletTransactionSchema.index({ createdAt: -1 });

module.exports = mongoose.model('WalletTransaction', walletTransactionSchema);
module.exports.CREDIT_TYPES = CREDIT_TYPES;
module.exports.DEBIT_TYPES = DEBIT_TYPES;
module.exports.TRANSACTION_TYPES = TRANSACTION_TYPES;
