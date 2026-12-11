const mongoose = require('mongoose');

// Platform settings editable by admins. A single document (key: 'platform').
// Missing values fall back to the defaults in services/settings.js.
const settingSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  values: { type: mongoose.Schema.Types.Mixed, default: {} },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  updatedAt: { type: Date, default: Date.now },
}, { minimize: false });

module.exports = mongoose.model('Setting', settingSchema);
