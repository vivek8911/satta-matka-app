const crypto = require('crypto');
const express = require('express');
const mongoose = require('mongoose');
const { body, param, query } = require('express-validator');
const WalletBanner = require('../models/WalletBanner');
const auth = require('../middleware/auth');
const adminAuth = require('../middleware/adminAuth');
const validate = require('../middleware/validate');
const { AppError, asyncHandler } = require('../utils/errors');
const { recordAudit } = require('../services/audit');
const { imageInfo } = require('../services/imageInfo');
const imageStore = require('../services/imageStore');

const MAX_BYTES = 2 * 1024 * 1024;
const WALLET_IMAGE_KEY = 'wallet-main-image';
const MAX_BANNERS = 20;
const MAX_SHOWN = 10;
// Desktop images are wide strips; mobile images may be taller. Max 4096px a side.
const DIMENSIONS = {
  desktop: { minWidth: 600, minHeight: 100, maxSide: 4096, landscape: true, recommended: '1200 × 300 px (4:1)' },
  mobile: { minWidth: 300, minHeight: 100, maxSide: 4096, landscape: false, recommended: '750 × 420 px (16:9)' },
  requestPoints: { minWidth: 200, minHeight: 100, maxSide: 4096, landscape: false, recommended: 'JPG, at least 200 × 100 px' },
};
const LINK_RE = /^\/(play|agent)(\/[\w\-/?=&]*)?$/;
const ROLE_AUDIENCES = { player: ['all', 'players'], agent: ['all', 'agents'], admin: ['all', 'players', 'agents'] };

const visibleNow = (now = new Date()) => ({
  active: true,
  desktopImage: { $ne: null },
  $and: [
    { $or: [{ startsAt: null }, { startsAt: { $lte: now } }] },
    { $or: [{ endsAt: null }, { endsAt: { $gt: now } }] },
  ],
});

function statusOf(b, now = new Date()) {
  if (!b.active) return 'draft';
  if (!b.desktopImage) return 'draft';
  if (b.startsAt && b.startsAt > now) return 'scheduled';
  if (b.endsAt && b.endsAt <= now) return 'expired';
  return 'live';
}

const imageMeta = (img, url) => (img ? {
  url: `${url}?v=${img.version || new Date(img.uploadedAt).getTime()}`,
  contentType: img.contentType,
  size: img.size,
  width: img.width ?? null,
  height: img.height ?? null,
} : null);

// What players see: no storage keys, no admin ids.
function present(b, base, { admin = false } = {}) {
  const out = {
    id: b._id,
    title: b.title,
    description: b.description,
    buttonText: b.buttonText,
    buttonLink: b.buttonLink,
    altText: b.altText,
    imageOnly: b.systemKey === WALLET_IMAGE_KEY,
    desktopImage: imageMeta(b.desktopImage, `${base}/${b._id}/image/desktop`),
    mobileImage: imageMeta(b.mobileImage, `${base}/${b._id}/image/mobile`),
  };
  if (!admin) return out;
  return {
    ...out,
    active: b.active,
    status: statusOf(b),
    placements: b.placements,
    audience: b.audience,
    startsAt: b.startsAt,
    endsAt: b.endsAt,
    order: b.order,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
    updatedBy: b.updatedBy,
  };
}

async function sendImage(res, banner, variant, cacheControl) {
  const ref = banner?.[`${variant}Image`];
  if (!ref) throw new AppError(404, 'No image.');
  const buf = await imageStore.get(ref.key);
  if (!buf) throw new AppError(404, 'Image file is missing.');
  res.set({
    'Content-Type': ref.contentType,
    'Content-Length': buf.length,
    'Cache-Control': cacheControl,
    'Content-Disposition': 'inline',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'",
    'Cross-Origin-Resource-Policy': 'same-origin',
  });
  res.send(buf);
}

const idParam = param('id').isMongoId().withMessage('Banner ID is invalid.');
const variantParam = param('variant').isIn(WalletBanner.VARIANTS).withMessage('Image must be desktop or mobile.');

// ------------------------------------------------------------ Players, agents
const publicRouter = express.Router();

// GET /api/banners?placement=wallet - banners visible to the signed-in user, in display order.
publicRouter.get('/', auth, [
  query('placement').optional().isIn(WalletBanner.PLACEMENTS).withMessage('Placement is invalid.'),
  validate,
], asyncHandler(async (req, res) => {
  const placement = req.query.placement || 'wallet';
  res.set('Cache-Control', 'no-store');
  const banners = await WalletBanner.find({
    ...visibleNow(),
    placements: placement,
    audience: { $in: ROLE_AUDIENCES[req.user.role] || ['all'] },
  }).sort({ order: 1, _id: 1 }).limit(MAX_SHOWN).lean();
  res.json({ success: true, banners: banners.map((b) => present(b, '/api/banners')) });
}));

// GET /api/banners/:id/image/:variant - only while the banner is live.
// Not behind auth because <img> cannot send the bearer token.
publicRouter.get('/:id/image/:variant', [idParam, variantParam, validate], asyncHandler(async (req, res) => {
  const banner = await WalletBanner.findOne({ _id: req.params.id, ...visibleNow() }).lean();
  if (!banner) throw new AppError(404, 'No image.');
  await sendImage(res, banner, req.params.variant, 'public, max-age=300');
}));

// ------------------------------------------------------------ Admins
const adminRouter = express.Router();
adminRouter.use(auth, adminAuth);
const ADMIN_BASE = '/api/admin/banners';

const fieldRules = [
  body('title').optional().isString().trim().isLength({ max: 80 }).withMessage('Title can be at most 80 characters.'),
  body('description').optional().isString().trim().isLength({ max: 300 }).withMessage('Description can be at most 300 characters.'),
  body('buttonText').optional().isString().trim().isLength({ max: 30 }).withMessage('Button text can be at most 30 characters.'),
  body('buttonLink').optional().isString().trim().custom((v) => v === '' || LINK_RE.test(v))
    .withMessage('Button link must be an in-app path such as /play/games.'),
  body('altText').optional().isString().trim().isLength({ max: 150 }).withMessage('Image description can be at most 150 characters.'),
  body('placements').optional().isArray({ min: 1, max: 3 }).withMessage('Choose at least one page.'),
  body('placements.*').optional().isIn(WalletBanner.PLACEMENTS).withMessage('Page is invalid.'),
  body('audience').optional().isIn(WalletBanner.AUDIENCES).withMessage('Audience is invalid.'),
  body('startsAt').optional({ values: 'null' }).isISO8601().withMessage('Start must be a date.').toDate(),
  body('endsAt').optional({ values: 'null' }).isISO8601().withMessage('End must be a date.').toDate(),
  body('active').optional().isBoolean().withMessage('Active must be true or false.').toBoolean(),
];
const FIELDS = ['title', 'description', 'buttonText', 'buttonLink', 'altText', 'placements', 'audience', 'startsAt', 'endsAt', 'active'];

function checkConsistency(b) {
  if (Boolean(b.buttonText) !== Boolean(b.buttonLink)) throw new AppError(400, 'Give both button text and a button link, or neither.');
  if (b.startsAt && b.endsAt && b.endsAt <= b.startsAt) throw new AppError(400, 'The end time must be after the start time.');
  if (b.active && !b.desktopImage) throw new AppError(409, 'Upload a desktop image before publishing.');
}

adminRouter.get('/', asyncHandler(async (req, res) => {
  const banners = await WalletBanner.find().sort({ order: 1, _id: 1 }).populate('updatedBy', 'name').lean();
  res.json({
    success: true,
    banners: banners.map((b) => present(b, ADMIN_BASE, { admin: true })),
    limits: { maxBytes: MAX_BYTES, maxBanners: MAX_BANNERS, dimensions: DIMENSIONS },
  });
}));

adminRouter.get('/wallet-image', asyncHandler(async (_req, res) => {
  const banner = await WalletBanner.findOne({ systemKey: WALLET_IMAGE_KEY }).lean();
  const image = banner?.desktopImage ? {
    url: `${ADMIN_BASE}/wallet-image/file?v=${banner.desktopImage.version || new Date(banner.desktopImage.uploadedAt).getTime()}`,
    contentType: banner.desktopImage.contentType,
    size: banner.desktopImage.size,
    width: banner.desktopImage.width ?? null,
    height: banner.desktopImage.height ?? null,
  } : null;
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, image });
}));

adminRouter.get('/wallet-image/file', asyncHandler(async (_req, res) => {
  const banner = await WalletBanner.findOne({ systemKey: WALLET_IMAGE_KEY }).lean();
  if (!banner?.desktopImage) throw new AppError(404, 'No wallet image has been uploaded.');
  await sendImage(res, banner, 'desktop', 'private, no-store');
}));

adminRouter.put('/wallet-image', express.raw({ type: () => true, limit: MAX_BYTES }), asyncHandler(async (req, res) => {
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || buf.length === 0) throw new AppError(400, 'Choose a JPG or PNG image to upload.');
  const info = imageInfo(buf);
  if (!info || !['image/jpeg', 'image/png'].includes(info.contentType)) {
    throw new AppError(415, 'Only JPG/JPEG and PNG images are allowed.');
  }
  if (!info.width || !info.height || info.width < 300 || info.height < 100 || info.width > 4096 || info.height > 4096) {
    throw new AppError(400, 'Image dimensions must be at least 300 × 100 px and no larger than 4096 × 4096 px.');
  }

  const key = await imageStore.put(buf, info.contentType);
  let banner = await WalletBanner.findOne({ systemKey: WALLET_IMAGE_KEY });
  const oldKey = banner?.desktopImage?.key;
  try {
    if (!banner) banner = new WalletBanner({ systemKey: WALLET_IMAGE_KEY, title: 'Wallet image' });
    banner.set({
      title: 'Wallet image',
      altText: 'Wallet announcement',
      desktopImage: { key, contentType: info.contentType, size: buf.length, width: info.width, height: info.height, version: crypto.randomBytes(8).toString('hex'), uploadedAt: new Date() },
      mobileImage: null,
      active: true,
      placements: ['wallet'],
      audience: 'all',
      startsAt: null,
      endsAt: null,
      order: -1,
      updatedBy: req.user.userId,
    });
    if (!banner.createdBy) banner.createdBy = req.user.userId;
    await banner.save();
  } catch (err) {
    await imageStore.remove(key).catch(() => {});
    throw err;
  }
  if (oldKey) await imageStore.remove(oldKey).catch(() => {});
  await recordAudit({
    req, action: 'wallet.image_upload', targetType: 'system', targetId: banner._id,
    details: { contentType: info.contentType, size: buf.length, width: info.width, height: info.height, replaced: Boolean(oldKey) },
  });
  res.status(201).json({ success: true, message: oldKey ? 'Wallet image replaced and published.' : 'Wallet image uploaded and published.' });
}));

adminRouter.delete('/wallet-image', asyncHandler(async (req, res) => {
  const banner = await WalletBanner.findOneAndDelete({ systemKey: WALLET_IMAGE_KEY }).lean();
  if (!banner?.desktopImage) throw new AppError(404, 'No wallet image has been uploaded.');
  await imageStore.remove(banner.desktopImage.key).catch(() => {});
  await recordAudit({ req, action: 'wallet.image_remove', targetType: 'system', targetId: banner._id });
  res.json({ success: true, message: 'Wallet image removed.' });
}));

adminRouter.post('/', [...fieldRules, validate], asyncHandler(async (req, res) => {
  if (await WalletBanner.countDocuments() >= MAX_BANNERS) throw new AppError(409, `You can have at most ${MAX_BANNERS} banners. Delete one first.`);
  const data = Object.fromEntries(FIELDS.filter((k) => req.body[k] !== undefined).map((k) => [k, req.body[k]]));
  data.active = false; // new banners start as drafts until an image is uploaded and previewed
  checkConsistency(data);
  const last = await WalletBanner.findOne().sort({ order: -1 }).select('order').lean();
  const banner = await WalletBanner.create({
    ...data, order: (last?.order ?? -1) + 1, createdBy: req.user.userId, updatedBy: req.user.userId,
  });
  await recordAudit({ req, action: 'banner.create', targetType: 'system', targetId: banner._id, details: { title: banner.title } });
  res.status(201).json({ success: true, message: 'Banner created as a draft. Upload an image, preview it, then publish.', banner: present(banner.toObject(), ADMIN_BASE, { admin: true }) });
}));

adminRouter.patch('/:id', [idParam, ...fieldRules, validate], asyncHandler(async (req, res) => {
  const banner = await WalletBanner.findById(req.params.id);
  if (!banner) throw new AppError(404, 'Banner not found.');
  const changes = Object.fromEntries(FIELDS.filter((k) => req.body[k] !== undefined).map((k) => [k, req.body[k]]));
  if (!Object.keys(changes).length) throw new AppError(400, 'Nothing to change.');
  const wasActive = banner.active;
  banner.set({ ...changes, updatedBy: req.user.userId });
  if (banner.active && banner.placements.includes('request_points')
    && [banner.desktopImage, banner.mobileImage].some((image) => image && image.contentType !== 'image/jpeg')) {
    throw new AppError(400, 'Images shown in the Request points section must be JPG/JPEG. Replace the image before publishing.');
  }
  checkConsistency(banner);
  await banner.save();
  const action = changes.active !== undefined && changes.active !== wasActive ? (changes.active ? 'banner.publish' : 'banner.unpublish') : 'banner.update';
  await recordAudit({ req, action, targetType: 'system', targetId: banner._id, details: { ...changes, title: banner.title } });
  res.json({
    success: true,
    message: action === 'banner.publish' ? 'Banner published.' : action === 'banner.unpublish' ? 'Banner hidden.' : 'Banner saved.',
    banner: present(banner.toObject(), ADMIN_BASE, { admin: true }),
  });
}));

// PUT /api/admin/banners/order { ids: [...] } - sets the display order.
adminRouter.put('/order', [
  body('ids').isArray({ min: 1, max: MAX_BANNERS }).withMessage('Send the banner IDs in order.'),
  body('ids.*').isMongoId().withMessage('A banner ID is invalid.'),
  validate,
], asyncHandler(async (req, res) => {
  const ids = [...new Set(req.body.ids.map(String))];
  const total = await WalletBanner.countDocuments();
  if (ids.length !== total || (await WalletBanner.countDocuments({ _id: { $in: ids } })) !== total) {
    throw new AppError(400, 'Send every banner exactly once.');
  }
  await WalletBanner.bulkWrite(ids.map((id, order) => ({ updateOne: { filter: { _id: new mongoose.Types.ObjectId(id) }, update: { $set: { order } } } })));
  await recordAudit({ req, action: 'banner.reorder', targetType: 'system', details: { ids } });
  res.json({ success: true, message: 'Order saved.' });
}));

// PUT /api/admin/banners/:id/image/:variant - raw image bytes (max 2 MB).
adminRouter.put(
  '/:id/image/:variant',
  [idParam, variantParam, validate],
  express.raw({ type: () => true, limit: MAX_BYTES }),
  asyncHandler(async (req, res) => {
    const { variant } = req.params;
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || buf.length === 0) throw new AppError(400, 'Send the image file as the request body.');
    const info = imageInfo(buf);
    if (!info) throw new AppError(415, 'Only PNG, JPEG, WebP or GIF images are allowed.');
    const banner = await WalletBanner.findById(req.params.id);
    if (!banner) throw new AppError(404, 'Banner not found.');
    const requestPoints = banner.placements.includes('request_points');
    if (requestPoints && info.contentType !== 'image/jpeg') {
      throw new AppError(415, 'Images shown in the Request points section must be JPG/JPEG.');
    }
    const rule = requestPoints ? DIMENSIONS.requestPoints : DIMENSIONS[variant];
    if (!info.width || !info.height) throw new AppError(400, 'Could not read the image size. Try saving it again as PNG or JPEG.');
    if (info.width < rule.minWidth || info.height < rule.minHeight) {
      throw new AppError(400, `The ${variant} image is ${info.width} × ${info.height} px. It must be at least ${rule.minWidth} × ${rule.minHeight} px (recommended ${rule.recommended}).`);
    }
    if (info.width > rule.maxSide || info.height > rule.maxSide) throw new AppError(400, `Images can be at most ${rule.maxSide} px on each side.`);
    if (rule.landscape && info.width < info.height * 1.5) {
      throw new AppError(400, `The desktop image should be a wide strip (at least 3:2). This one is ${info.width} × ${info.height} px. Recommended ${rule.recommended}.`);
    }

    const key = await imageStore.put(buf, info.contentType);
    const field = `${variant}Image`;
    const oldKey = banner[field]?.key;
    banner.set({
      [field]: {
        key, contentType: info.contentType, size: buf.length, width: info.width, height: info.height, version: crypto.randomBytes(8).toString('hex'), uploadedAt: new Date(),
      },
      updatedBy: req.user.userId,
    });
    try {
      await banner.save();
    } catch (err) {
      await imageStore.remove(key);
      throw err;
    }
    if (oldKey) await imageStore.remove(oldKey).catch(() => {});
    await recordAudit({
      req, action: 'banner.image_upload', targetType: 'system', targetId: banner._id, details: { variant, contentType: info.contentType, size: buf.length, width: info.width, height: info.height, replaced: Boolean(oldKey) },
    });
    res.status(201).json({ success: true, message: `${variant === 'desktop' ? 'Desktop' : 'Mobile'} image ${oldKey ? 'replaced' : 'uploaded'}.`, banner: present(banner.toObject(), ADMIN_BASE, { admin: true }) });
  }),
);

// Admin preview of any banner image, live or not (fetched with the token).
adminRouter.get('/:id/image/:variant', [idParam, variantParam, validate], asyncHandler(async (req, res) => {
  const banner = await WalletBanner.findById(req.params.id).lean();
  if (!banner) throw new AppError(404, 'Banner not found.');
  await sendImage(res, banner, req.params.variant, 'private, no-store');
}));

adminRouter.delete('/:id/image/:variant', [idParam, variantParam, validate], asyncHandler(async (req, res) => {
  const banner = await WalletBanner.findById(req.params.id);
  if (!banner) throw new AppError(404, 'Banner not found.');
  const field = `${req.params.variant}Image`;
  if (!banner[field]) throw new AppError(404, 'There is no image to remove.');
  if (req.params.variant === 'desktop' && banner.active) throw new AppError(409, 'Hide the banner before removing its desktop image, or upload a replacement instead.');
  const oldKey = banner[field].key;
  banner.set({ [field]: null, updatedBy: req.user.userId });
  await banner.save();
  await imageStore.remove(oldKey).catch(() => {});
  await recordAudit({ req, action: 'banner.image_remove', targetType: 'system', targetId: banner._id, details: { variant: req.params.variant } });
  res.json({ success: true, message: 'Image removed.', banner: present(banner.toObject(), ADMIN_BASE, { admin: true }) });
}));

adminRouter.delete('/:id', [idParam, validate], asyncHandler(async (req, res) => {
  const banner = await WalletBanner.findByIdAndDelete(req.params.id).lean();
  if (!banner) throw new AppError(404, 'Banner not found.');
  await Promise.all([banner.desktopImage?.key, banner.mobileImage?.key].filter(Boolean).map((k) => imageStore.remove(k).catch(() => {})));
  await recordAudit({ req, action: 'banner.delete', targetType: 'system', targetId: banner._id, details: { title: banner.title } });
  res.json({ success: true, message: 'Banner deleted.' });
}));

module.exports = {
  publicRouter, adminRouter, MAX_BYTES, DIMENSIONS, statusOf,
};
