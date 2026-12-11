const mongoose = require('mongoose');

// Promotional / announcement banners shown on the player and agent Wallet pages
// (and optionally the Daily Bonus page). Images live in the image store; only
// their references are stored here.
const PLACEMENTS = ['wallet', 'bonus', 'request_points'];
const AUDIENCES = ['all', 'players', 'agents'];
const VARIANTS = ['desktop', 'mobile'];

const imageRef = new mongoose.Schema({
  key: { type: String, required: true },
  contentType: { type: String, enum: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'], required: true },
  size: { type: Number, required: true },
  width: Number,
  height: Number,
  version: String,
  uploadedAt: { type: Date, default: Date.now },
}, { _id: false });

const walletBannerSchema = new mongoose.Schema({
  systemKey: { type: String, enum: ['wallet-main-image'], unique: true, sparse: true },
  title: { type: String, default: '', maxlength: 80, trim: true },
  description: { type: String, default: '', maxlength: 300, trim: true },
  buttonText: { type: String, default: '', maxlength: 30, trim: true },
  buttonLink: { type: String, default: '', maxlength: 120, trim: true },
  altText: { type: String, default: '', maxlength: 150, trim: true },
  desktopImage: { type: imageRef, default: null },
  mobileImage: { type: imageRef, default: null },
  active: { type: Boolean, default: false },
  placements: { type: [{ type: String, enum: PLACEMENTS }], default: ['wallet'] },
  audience: { type: String, enum: AUDIENCES, default: 'all' },
  startsAt: { type: Date, default: null },
  endsAt: { type: Date, default: null },
  order: { type: Number, default: 0 },
  legacyId: { type: mongoose.Schema.Types.ObjectId }, // set when migrated from the old single banner
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

walletBannerSchema.index({ active: 1, order: 1 });
walletBannerSchema.index({ legacyId: 1 }, { unique: true, partialFilterExpression: { legacyId: { $type: 'objectId' } } });

module.exports = mongoose.model('WalletBanner', walletBannerSchema);
module.exports.PLACEMENTS = PLACEMENTS;
module.exports.AUDIENCES = AUDIENCES;
module.exports.VARIANTS = VARIANTS;
