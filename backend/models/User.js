const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const userSchema = new mongoose.Schema({
  username: {
    type: String,
    unique: true,
    sparse: true,
    trim: true,
    lowercase: true
  },
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  phone: { type: String, required: true },
  password: { type: String, required: true, select: false },
  // User Type: admin, agent, player
  role: {
    type: String,
    enum: ['admin', 'agent', 'player'],
    default: 'player'
  },
  
  // Player/Agent Fields
  agentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  parentAgent: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  
  // Wallet (play-money points; no cash value).
  // Only change balance through services/walletService so every change is in the ledger.
  wallet: {
    balance: { type: Number, default: 0 },
    deposited: { type: Number, default: 0 }, // legacy field, no longer updated
    winnings: { type: Number, default: 0 },
  },
  lastDailyBonusAt: { type: Date, default: null },
  lastLoginAt: { type: Date, default: null },
  lastActiveAt: { type: Date, default: null },

  // Commission (legacy, not used: play-money points earn no commission)
  commission: {
    earned: { type: Number, default: 0 },
    withdrawn: { type: Number, default: 0 },
  },

  // KYC (legacy). Never selected by default and never returned by the API.
  kyc: {
    type: {
      verified: { type: Boolean, default: false },
      aadhar: String,
      pan: String,
      bankAccount: String,
      ifsc: String,
    },
    select: false,
  },
  
  // Status
  isActive: { type: Boolean, default: true },
  isBlocked: { type: Boolean, default: false },
  isBanned: { type: Boolean, default: false },
  
  // Timestamps
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// Hash password before saving
userSchema.pre('save', async function() {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, 10);
});

// Compare password method
userSchema.methods.comparePassword = async function(enteredPassword) {
  if (!this.password || typeof enteredPassword !== 'string') return false;
  return await bcrypt.compare(enteredPassword, this.password);
};

// Safety net: never serialise secrets even if a query selected them.
const stripSecrets = (doc, ret) => {
  delete ret.password;
  delete ret.kyc;
  return ret;
};
userSchema.set('toJSON', { transform: stripSecrets });
userSchema.set('toObject', { transform: stripSecrets });

userSchema.index({ role: 1, createdAt: -1 });
userSchema.index({ agentId: 1 });

module.exports = mongoose.model('User', userSchema);
