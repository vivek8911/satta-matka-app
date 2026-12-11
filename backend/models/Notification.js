const mongoose = require('mongoose');

// A message an admin sends to players and/or agents. Shown in their notification feed.
const AUDIENCES = ['all', 'players', 'agents'];

const notificationSchema = new mongoose.Schema({
  title: { type: String, required: true, maxlength: 80 },
  body: { type: String, required: true, maxlength: 500 },
  audience: { type: String, enum: AUDIENCES, default: 'all' },
  link: { type: String, maxlength: 100 }, // an in-app path such as /play/games
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date },
});

notificationSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Notification', notificationSchema);
module.exports.AUDIENCES = AUDIENCES;
