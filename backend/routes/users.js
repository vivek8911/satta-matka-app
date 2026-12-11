const express = require('express');
const { body } = require('express-validator');
const User = require('../models/User');
const auth = require('../middleware/auth');
const validate = require('../middleware/validate');
const { AppError, asyncHandler } = require('../utils/errors');

const router = express.Router();

const PROFILE_FIELDS = '_id username name email phone role agentId wallet isActive createdAt updatedAt';

// Get user profile
router.get('/profile', auth, asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.userId).select(PROFILE_FIELDS).lean();
  if (!user) throw new AppError(404, 'User not found.');
  res.json({ success: true, user });
}));

// Update profile (only name and phone are user-editable)
router.put('/profile', auth, [
  body('name').optional().isString().trim().isLength({ min: 2, max: 80 }).withMessage('Name must be 2-80 characters.'),
  body('phone').optional().isString().trim().matches(/^\d{10,15}$/).withMessage('Phone must be 10-15 digits.'),
  validate,
], asyncHandler(async (req, res) => {
  const changes = { updatedAt: new Date() };
  if (req.body.name !== undefined) changes.name = req.body.name;
  if (req.body.phone !== undefined) changes.phone = req.body.phone;

  const user = await User.findByIdAndUpdate(req.user.userId, { $set: changes }, { new: true, runValidators: true })
    .select(PROFILE_FIELDS).lean();
  if (!user) throw new AppError(404, 'User not found.');
  res.json({ success: true, user });
}));

// Get wallet (kept for compatibility; /api/wallet has the full wallet API)
router.get('/wallet', auth, asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.userId).select('wallet').lean();
  if (!user) throw new AppError(404, 'User not found.');
  res.json({ success: true, wallet: user.wallet });
}));

module.exports = router;
