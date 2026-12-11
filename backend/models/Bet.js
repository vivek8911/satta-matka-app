const mongoose = require('mongoose');

const betSchema = new mongoose.Schema({
  betId: { type: String, unique: true },
  gameId: { type: mongoose.Schema.Types.ObjectId, ref: 'Game', required: true },
  playerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  agentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },

  // Bet Details
  // 'haruf' is kept so existing records still load; new haruf bets are rejected
  // until its rules are defined (see docs/API.md, "Open questions").
  betType: {
    type: String,
    enum: ['open', 'close', 'jodi', 'haruf'],
    required: true
  },
  number: { type: String, required: true },
  amount: { type: Number, required: true, min: 1 },

  // Win/Loss
  isWon: { type: Boolean, default: null },
  winnings: { type: Number, default: 0 },
  payout: { type: Number, default: 0 }, // multiplier applied when settled

  // Status
  status: {
    type: String,
    enum: ['pending', 'won', 'lost', 'cancelled'],
    default: 'pending'
  },

  createdAt: { type: Date, default: Date.now },
  resultAt: Date,
});

betSchema.index({ gameId: 1, status: 1 });
betSchema.index({ playerId: 1, createdAt: -1 });
betSchema.index({ agentId: 1, createdAt: -1 });
betSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Bet', betSchema);
