const mongoose = require('mongoose');

// One row per user per active day (in the analytics timezone). Used for daily,
// weekly and monthly active users, retention and new-vs-returning reports.
const userActivitySchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  role: { type: String },
  day: { type: String, required: true }, // YYYY-MM-DD
  firstSeenAt: { type: Date, default: Date.now },
});

userActivitySchema.index({ userId: 1, day: 1 }, { unique: true });
userActivitySchema.index({ day: 1, role: 1 });

module.exports = mongoose.model('UserActivity', userActivitySchema);
