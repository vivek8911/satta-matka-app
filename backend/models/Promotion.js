const mongoose = require('mongoose');

// A promotional grant of free play-money points to a group of users.
const promotionSchema = new mongoose.Schema({
  amount: { type: Number, required: true, min: 1 },
  reason: { type: String, required: true, maxlength: 200 },
  audience: { type: String, enum: ['all_players', 'all_users', 'selected'], required: true },
  recipients: { type: Number, default: 0 },
  credited: { type: Number, default: 0 },
  totalPoints: { type: Number, default: 0 },
  status: { type: String, enum: ['running', 'completed', 'failed'], default: 'running' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  requestId: { type: String },
  createdAt: { type: Date, default: Date.now },
  completedAt: { type: Date },
});

promotionSchema.index({ createdAt: -1 });
promotionSchema.index({ requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } });

module.exports = mongoose.model('Promotion', promotionSchema);
