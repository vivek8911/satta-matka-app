const mongoose = require('mongoose');

// An admin-managed announcement image shown to players on the Wallet and
// Daily Bonus pages. There is one banner per placement. The image is stored
// in the database (small, size-limited) so no file storage is needed.
const PLACEMENTS = ['wallet'];

const bannerSchema = new mongoose.Schema({
  placement: { type: String, enum: PLACEMENTS, required: true, unique: true },
  image: {
    data: { type: Buffer, select: false },
    contentType: { type: String, enum: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] },
    size: { type: Number },
  },
  caption: { type: String, default: '', maxlength: 200 },
  altText: { type: String, default: '', maxlength: 150 },
  active: { type: Boolean, default: false },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  updatedAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('Banner', bannerSchema);
module.exports.PLACEMENTS = PLACEMENTS;
