const mongoose = require('mongoose');

const walletRequestSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, enum: ['add_points', 'withdrawal'], required: true },
  amount: { type: Number, required: true, min: 1 },
  message: { type: String, trim: true, maxlength: 500, default: '' },
  status: { type: String, enum: ['processing', 'pending', 'approved', 'rejected'], default: 'pending', required: true },
  resolution: { type: String, enum: ['approve', 'reject'] },
  adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  adminMessage: { type: String, trim: true, maxlength: 500, default: '' },
  requestId: { type: String, required: true, maxlength: 64 },
  resolvedAt: { type: Date },
}, { timestamps: true });

walletRequestSchema.index({ userId: 1, requestId: 1 }, { unique: true });
walletRequestSchema.index({ status: 1, createdAt: -1 });
walletRequestSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model('WalletRequest', walletRequestSchema);
