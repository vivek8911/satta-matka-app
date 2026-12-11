const Banner = require('../models/Banner');
const WalletBanner = require('../models/WalletBanner');
const imageStore = require('./imageStore');
const { imageInfo } = require('./imageInfo');

// One-time, idempotent: copies the old single wallet banner (image stored in
// MongoDB) into the new banner list (image in the image store). The old
// document is left untouched so nothing is lost.
async function migrateLegacyBanner() {
  const legacy = await Banner.findOne({ placement: 'wallet' }).select('+image.data').lean();
  if (!legacy?.image?.data) return null;
  if (await WalletBanner.exists({ legacyId: legacy._id })) return null;
  const data = legacy.image.data;
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data.buffer || data);
  const info = imageInfo(buf);
  if (!info) return null;
  const key = await imageStore.put(buf, info.contentType);
  try {
    const last = await WalletBanner.findOne().sort({ order: -1 }).select('order').lean();
    return await WalletBanner.create({
      legacyId: legacy._id,
      description: legacy.caption || '',
      altText: legacy.altText || '',
      active: Boolean(legacy.active),
      placements: ['wallet', 'bonus'], // the old banner showed on both pages
      audience: 'all',
      order: (last?.order ?? -1) + 1,
      desktopImage: {
        key, contentType: info.contentType, size: buf.length, width: info.width, height: info.height, uploadedAt: legacy.updatedAt || new Date(),
      },
      updatedBy: legacy.updatedBy,
    });
  } catch (err) {
    await imageStore.remove(key);
    if (err.code === 11000) return null; // another process migrated it first
    throw err;
  }
}

module.exports = { migrateLegacyBanner };
