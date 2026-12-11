const mongoose = require('mongoose');

// Persistent image bytes for hosts with ephemeral filesystems (for example,
// free web-service instances). Images are bounded by the upload API to 2 MB.
const imageAssetSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  contentType: { type: String, enum: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'], required: true },
  data: { type: Buffer, required: true },
  createdAt: { type: Date, default: Date.now },
}, { versionKey: false });

module.exports = mongoose.model('ImageAsset', imageAssetSchema);
