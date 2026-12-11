const mongoose = require('mongoose');

// Lifecycle: upcoming -> active -> closed -> result_declared
//            upcoming | active | closed -> cancelled (pending bets refunded)
const GAME_STATUSES = ['upcoming', 'active', 'closed', 'result_declared', 'cancelled'];

const gameSchema = new mongoose.Schema({
  gameId: { type: String, unique: true, required: true },
  gameName: { type: String, required: true }, // e.g., "Morning", "Evening", "Night"
  description: String,

  // Game Timing
  startTime: { type: Date, required: true },
  closingTime: { type: Date, required: true },
  resultTime: { type: Date },

  // Result
  result: {
    openNumber: { type: String },
    closeNumber: { type: String },
    jodi: { type: String },
    openJodi: { type: String }, // legacy
    closeJodi: { type: String }, // legacy
    declaredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },

  // Game Status
  status: {
    type: String,
    enum: GAME_STATUSES,
    default: 'upcoming'
  },

  // Settings
  minBet: { type: Number, default: 10 },
  maxBet: { type: Number, default: 100000 },
  commissionPercentage: { type: Number, default: 10 }, // legacy, not used
  // Gross payout multipliers (stake included), fixed once the game is activated.
  payouts: {
    single: { type: Number, default: 9 },
    jodi: { type: Number, default: 90 },
  },

  // Metadata
  totalBets: { type: Number, default: 0 },
  totalAmount: { type: Number, default: 0 },
  totalWinnings: { type: Number, default: 0 },
  settlement: {
    settledAt: Date,
    wonBets: { type: Number, default: 0 },
    lostBets: { type: Number, default: 0 },
    refundedBets: { type: Number, default: 0 },
  },

  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

gameSchema.index({ status: 1, startTime: 1 });

module.exports = mongoose.model('Game', gameSchema);
module.exports.GAME_STATUSES = GAME_STATUSES;
